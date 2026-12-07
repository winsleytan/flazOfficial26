'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   study/connections.js — account linking
   Google + Microsoft use OAuth2 with refresh tokens, so the student does the
   MMU/Microsoft login (and MFA) ONCE. After that the server renews access
   tokens silently. If MMU ever revokes the grant, the UI shows "Reconnect".
   NO passwords are ever collected or stored.
═══════════════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const { HttpError, col, encrypt, decrypt, getTZ, validTZ, DEFAULT_TZ, str, wrap, http, hub } = require('./core');

const GOOGLE_SCOPES = {
    base:     ['openid', 'email'],
    calendar: 'https://www.googleapis.com/auth/calendar.events',
    tasks:    'https://www.googleapis.com/auth/tasks',
};
const MS_SCOPES = { base: ['offline_access', 'User.Read'], mail: 'Mail.Read', todo: 'Tasks.ReadWrite' };

const tenant = () => process.env.MS_TENANT || 'organizations';
const PROVIDERS = {
    google: {
        authUrl:  () => 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: () => 'https://oauth2.googleapis.com/token',
        id:       () => process.env.GOOGLE_CLIENT_ID,
        secret:   () => process.env.GOOGLE_CLIENT_SECRET,
    },
    microsoft: {
        authUrl:  () => `https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/authorize`,
        tokenUrl: () => `https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/token`,
        id:       () => process.env.MS_CLIENT_ID,
        secret:   () => process.env.MS_CLIENT_SECRET,
    },
};
const isConfigured = p => !!(PROVIDERS[p] && PROVIDERS[p].id() && PROVIDERS[p].secret());

function scopesFor(provider, features) {
    if (provider === 'google') {
        return [...GOOGLE_SCOPES.base, ...features.filter(f => f === 'calendar' || f === 'tasks').map(f => GOOGLE_SCOPES[f])].join(' ');
    }
    return [...MS_SCOPES.base, ...features.map(f => MS_SCOPES[f]).filter(Boolean)].join(' ');
}
function featuresFromScope(provider, scope = '') {
    const s = scope.toLowerCase();
    if (provider === 'google') return [s.includes('calendar.events') && 'calendar', s.includes('auth/tasks') && 'tasks'].filter(Boolean);
    return [s.includes('mail.read') && 'mail', s.includes('tasks.readwrite') && 'todo'].filter(Boolean);
}
const baseUrl = req => (process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') : `${req.protocol}://${req.get('host')}`);
const redirectUri = (req, p) => `${baseUrl(req)}/api/study/oauth/${p}/callback`;

/* ── Token access (auto-refresh, race-safe) ────────────────────────────── */
const inflight = new Map();

async function markReauth(userId, provider, reason) {
    await col.connections().updateOne({ userId, provider }, { $set: { needsReauth: true, lastSyncError: reason || 'Reconnect required', updatedAt: new Date() } });
    hub.send(userId, 'connections:changed', { provider });
}

async function getConnection(userId, provider) { return col.connections().findOne({ userId, provider }); }
const hasFeature = (c, f) => !!(c && (c.features || []).includes(f));

async function getAccessToken(userId, provider) {
    const c = await getConnection(userId, provider);
    if (!c) throw new HttpError(404, `${provider} is not connected.`, 'not_connected');
    if (c.needsReauth) throw new HttpError(401, `Your ${provider} connection expired. Please reconnect.`, 'reauth');
    if (!c.expiresAt) return decrypt(c.accessToken);                  // non-expiring (ClickUp token, eBwise link)
    if (c.expiresAt.getTime() - Date.now() > 60000) return decrypt(c.accessToken);

    const lockKey = `${userId}:${provider}`;
    if (inflight.has(lockKey)) return inflight.get(lockKey);
    const p = (async () => {
        if (!c.refreshToken) { await markReauth(userId, provider, 'No refresh token'); throw new HttpError(401, 'Please reconnect.', 'reauth'); }
        const cfg = PROVIDERS[provider];
        const body = new URLSearchParams({
            client_id: cfg.id(), client_secret: cfg.secret(),
            grant_type: 'refresh_token', refresh_token: decrypt(c.refreshToken),
        });
        if (provider === 'microsoft') body.set('scope', c.scopes || scopesFor('microsoft', c.features || []));
        const r = await http(cfg.tokenUrl(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        if (!r.ok || !r.json || !r.json.access_token) {
            const err = r.json && r.json.error;
            if (['invalid_grant', 'interaction_required', 'invalid_client'].includes(err)) {
                await markReauth(userId, provider, 'Sign-in expired — please reconnect');
                throw new HttpError(401, `Your ${provider} sign-in expired. Please reconnect.`, 'reauth');
            }
            throw new HttpError(502, `Could not refresh the ${provider} session.`);
        }
        const j = r.json;
        const $set = { accessToken: encrypt(j.access_token), expiresAt: new Date(Date.now() + (j.expires_in || 3600) * 1000), updatedAt: new Date(), needsReauth: false };
        if (j.refresh_token) $set.refreshToken = encrypt(j.refresh_token);   // Microsoft rotates these
        await col.connections().updateOne({ userId, provider }, { $set });
        return j.access_token;
    })().finally(() => inflight.delete(lockKey));
    inflight.set(lockKey, p);
    return p;
}

/* ── SSRF guard for the eBwise calendar link ───────────────────────────── */
function validateEbwiseUrl(raw) {
    let u;
    try { u = new URL(String(raw).trim()); } catch { throw new HttpError(400, 'That is not a valid link.'); }
    const allowed = (process.env.EBWISE_ALLOWED_HOSTS || 'mmu.edu.my').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const host = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || (u.port && u.port !== '443')) throw new HttpError(400, 'The link must be https.');
    if (!allowed.some(a => host === a || host.endsWith('.' + a))) throw new HttpError(400, 'Only MMU calendar links (…mmu.edu.my) are accepted.');
    return u.toString();
}

const pub = c => ({
    provider: c.provider, accountLabel: c.accountLabel || '', features: c.features || [],
    needsReauth: !!c.needsReauth, connectedAt: c.createdAt, lastSyncAt: c.lastSyncAt || null, lastSyncError: c.lastSyncError || null,
});

/* ── Routes ────────────────────────────────────────────────────────────── */
function register(router, { requireLogin, afterConnect }) {

    router.get('/api/study/connections', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const [docs, profile] = await Promise.all([col.connections().find({ userId }).toArray(), col.profile().findOne({ userId })]);
        res.json({
            connections: docs.map(pub),
            profile: {
                studentId: profile?.studentId || '', faculty: profile?.faculty || '', campus: profile?.campus || '',
                intake: profile?.intake || '', timezone: profile?.timezone || DEFAULT_TZ,
                mmuVerified: !!profile?.mmuVerified, mmuEmail: profile?.mmuEmail || '',
            },
            configured: { google: isConfigured('google'), microsoft: isConfigured('microsoft') },
        });
    }));

    // Start OAuth: /api/study/oauth/google/start?features=calendar,tasks
    router.get('/api/study/oauth/:provider/start', requireLogin, wrap(async (req, res) => {
        const { provider } = req.params;
        if (!PROVIDERS[provider]) throw new HttpError(404, 'Unknown provider.');
        if (!isConfigured(provider)) return res.redirect('/study/connections?error=' + encodeURIComponent(`${provider} sign-in is not configured on this server yet.`));
        const existing = await getConnection(req.session.userId, provider);
        const asked = String(req.query.features || (provider === 'google' ? 'calendar,tasks' : 'mail')).split(',').map(s => s.trim()).filter(Boolean);
        const features = [...new Set([...(existing?.features || []), ...asked])];   // keep what was already granted
        const state = crypto.randomBytes(24).toString('hex');
        req.session.studyOAuth = { state, provider, features, ts: Date.now() };

        const p = new URLSearchParams({
            client_id: PROVIDERS[provider].id(), redirect_uri: redirectUri(req, provider),
            response_type: 'code', scope: scopesFor(provider, features), state,
        });
        if (provider === 'google') { p.set('access_type', 'offline'); p.set('prompt', 'consent'); p.set('include_granted_scopes', 'true'); }
        else { p.set('response_mode', 'query'); p.set('prompt', 'select_account'); }
        req.session.save(() => res.redirect(`${PROVIDERS[provider].authUrl()}?${p}`));
    }));

    router.get('/api/study/oauth/:provider/callback', requireLogin, wrap(async (req, res) => {
        const { provider } = req.params;
        const userId = req.session.userId;
        const sess = req.session.studyOAuth;
        delete req.session.studyOAuth;
        const fail = msg => res.redirect('/study/connections?error=' + encodeURIComponent(String(msg).slice(0, 200)));

        if (!PROVIDERS[provider]) return fail('Unknown provider.');
        if (req.query.error) return fail(req.query.error_description || req.query.error);
        if (!sess || sess.provider !== provider || sess.state !== req.query.state || Date.now() - sess.ts > 10 * 60 * 1000) return fail('Sign-in session expired. Please try again.');

        const cfg = PROVIDERS[provider];
        const r = await http(cfg.tokenUrl(), {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: cfg.id(), client_secret: cfg.secret(), code: String(req.query.code || ''),
                grant_type: 'authorization_code', redirect_uri: redirectUri(req, provider),
            }),
        });
        if (!r.ok || !r.json?.access_token) return fail(r.json?.error_description || 'Could not complete sign-in.');
        const j = r.json;

        // Who is this account?
        let label = '', email = '';
        if (provider === 'google') {
            const me = await http('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${j.access_token}` } });
            email = label = me.json?.email || '';
        } else {
            const me = await http('https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName', { headers: { Authorization: `Bearer ${j.access_token}` } });
            email = (me.json?.mail || me.json?.userPrincipalName || '').toLowerCase();
            label = email || me.json?.displayName || '';
        }

        const features = featuresFromScope(provider, j.scope || scopesFor(provider, sess.features));
        const now = new Date();
        const $set = {
            accountLabel: label, features, scopes: j.scope || scopesFor(provider, sess.features),
            accessToken: encrypt(j.access_token), expiresAt: new Date(Date.now() + (j.expires_in || 3600) * 1000),
            needsReauth: false, lastSyncError: null, updatedAt: now,
        };
        if (j.refresh_token) $set.refreshToken = encrypt(j.refresh_token);
        await col.connections().updateOne({ userId, provider }, { $set, $setOnInsert: { createdAt: now } }, { upsert: true });

        // Signing in with an @mmu.edu.my Microsoft account verifies "this is an MMU student" — no password involved.
        if (provider === 'microsoft' && /@(student\.)?mmu\.edu\.my$/.test(email)) {
            await col.profile().updateOne({ userId }, { $set: { mmuVerified: true, mmuEmail: email, updatedAt: now }, $setOnInsert: { createdAt: now } }, { upsert: true });
        }
        hub.send(userId, 'connections:changed', { provider });
        if (afterConnect) afterConnect(userId, provider, features);
        res.redirect(`/study/connections?connected=${provider}`);
    }));

    router.post('/api/study/connect/clickup', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const token = str(req.body.token, 200);
        if (!/^pk_[A-Za-z0-9_]+$/.test(token)) throw new HttpError(400, 'That does not look like a ClickUp personal token (it starts with pk_).');
        const me = await http('https://api.clickup.com/api/v2/user', { headers: { Authorization: token } });
        if (!me.ok || !me.json?.user) throw new HttpError(400, 'ClickUp rejected that token.');
        const now = new Date();
        await col.connections().updateOne({ userId, provider: 'clickup' }, {
            $set: { accountLabel: me.json.user.email || me.json.user.username || 'ClickUp', features: ['tasks'], accessToken: encrypt(token), expiresAt: null, refreshToken: null, needsReauth: false, lastSyncError: null, updatedAt: now },
            $setOnInsert: { createdAt: now },
        }, { upsert: true });
        hub.send(userId, 'connections:changed', { provider: 'clickup' });
        if (afterConnect) afterConnect(userId, 'clickup', ['tasks']);
        res.json({ success: true });
    }));

    router.post('/api/study/connect/ebwise', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const url = validateEbwiseUrl(req.body.icalUrl);
        const r = await http(url, { redirect: 'manual', headers: { Accept: 'text/calendar' } }, 15000);
        if (r.status >= 300 && r.status < 400) throw new HttpError(400, 'That link redirects to a login page. Use the "Export calendar" link from eBwise, which contains its own key.');
        if (!r.ok || !/BEGIN:VCALENDAR/.test(r.text)) throw new HttpError(400, 'That link did not return a calendar. Re-export it from eBwise › Calendar › Import or export calendars.');
        const now = new Date();
        await col.connections().updateOne({ userId, provider: 'ebwise' }, {
            $set: { accountLabel: new URL(url).hostname, features: ['calendar'], accessToken: encrypt(url), expiresAt: null, refreshToken: null, needsReauth: false, lastSyncError: null, updatedAt: now },
            $setOnInsert: { createdAt: now },
        }, { upsert: true });
        hub.send(userId, 'connections:changed', { provider: 'ebwise' });
        res.json({ success: true });
    }));

    router.post('/api/study/disconnect/:provider', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const { provider } = req.params;
        const c = await getConnection(userId, provider);
        if (!c) return res.json({ success: true });
        if (provider === 'google' && c.refreshToken) {                      // best-effort revoke at Google
            try { await http(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(decrypt(c.refreshToken))}`, { method: 'POST' }, 8000); } catch { /* ignore */ }
        }
        await col.connections().deleteOne({ userId, provider });
        if (req.body.purge) {
            const source = { google: 'google', microsoft: 'microsoft', clickup: 'clickup' }[provider];
            if (source) await col.tasks().deleteMany({ userId, source });
            hub.send(userId, 'tasks:changed', {});
        }
        if (provider === 'microsoft') await col.profile().updateOne({ userId }, { $set: { mmuVerified: false, mmuEmail: '' } });
        hub.send(userId, 'connections:changed', { provider });
        res.json({ success: true });
    }));

    router.post('/api/study/profile', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const tz = str(req.body.timezone, 60) || DEFAULT_TZ;
        if (!validTZ(tz)) throw new HttpError(400, 'Unknown timezone.');
        const studentId = str(req.body.studentId, 16);
        if (studentId && !/^[A-Za-z0-9]{6,16}$/.test(studentId)) throw new HttpError(400, 'Student ID should be letters/numbers only.');
        await col.profile().updateOne({ userId }, {
            $set: { studentId, faculty: str(req.body.faculty, 60), campus: str(req.body.campus, 40), intake: str(req.body.intake, 20), timezone: tz, updatedAt: new Date() },
            $setOnInsert: { createdAt: new Date() },
        }, { upsert: true });
        res.json({ success: true });
    }));

    // "Delete everything" — your privacy policy says users can request deletion.
    router.post('/api/study/delete-all', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        if (req.body.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm.');
        for (const c of Object.values(col)) await c().deleteMany({ userId });
        hub.send(userId, 'connections:changed', {});
        res.json({ success: true });
    }));
}

module.exports = { register, getAccessToken, getConnection, hasFeature, markReauth, isConfigured };
