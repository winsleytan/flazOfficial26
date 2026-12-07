'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   study/tasks.js — to-do list + two-way sync with ClickUp / Google Tasks /
   Microsoft To Do.  Changes are pushed to every open tab via SSE, and linked
   providers are re-polled every ~2 min while the user has a tab open.
═══════════════════════════════════════════════════════════════════════════ */
const { HttpError, col, oid, str, clampNum, wrap, http, hub } = require('./core');
const { getAccessToken, getConnection, hasFeature, markReauth } = require('./connections');

const CU = 'https://api.clickup.com/api/v2';
const GT = 'https://tasks.googleapis.com/tasks/v1';
const MG = 'https://graph.microsoft.com/v1.0';

/* ═══ Provider fetchers → [{externalId,title,notes,due,priority,externalListId,externalListName,externalUrl}] ═══ */
async function fetchClickUp(userId) {
    const token = await getAccessToken(userId, 'clickup');
    const h = { Authorization: token };
    const me = await http(`${CU}/user`, { headers: h });
    if (me.status === 401) { await markReauth(userId, 'clickup', 'Token rejected — please reconnect'); throw new HttpError(401, 'ClickUp token rejected.', 'reauth'); }
    if (!me.ok) throw new HttpError(502, 'ClickUp is unavailable right now.');
    const uid = me.json.user.id;
    const teams = await http(`${CU}/team`, { headers: h });
    if (!teams.ok) throw new HttpError(502, 'Could not list ClickUp workspaces.');
    const prio = { urgent: 'high', high: 'high', normal: 'med', low: 'low' };
    const out = [];
    for (const t of teams.json.teams || []) {
        for (let page = 0; page < 10; page++) {
            const r = await http(`${CU}/team/${t.id}/task?assignees%5B%5D=${uid}&include_closed=false&subtasks=true&page=${page}`, { headers: h });
            if (!r.ok) throw new HttpError(502, 'Could not read ClickUp tasks.');
            const list = r.json.tasks || [];
            for (const k of list) out.push({
                externalId: String(k.id), title: k.name, notes: (k.description || '').slice(0, 1000),
                due: k.due_date ? new Date(Number(k.due_date)) : null,
                priority: prio[k.priority?.priority] || 'med',
                externalListId: k.list?.id ? String(k.list.id) : '', externalListName: k.list?.name || '', externalUrl: k.url || '',
            });
            if (list.length < 100) break;
        }
    }
    return out;
}

async function fetchGoogle(userId) {
    const token = await getAccessToken(userId, 'google');
    const h = { Authorization: `Bearer ${token}` };
    const lists = await http(`${GT}/users/@me/lists?maxResults=50`, { headers: h });
    if (!lists.ok) throw new HttpError(502, 'Could not read Google Tasks lists.');
    const out = [];
    for (const l of lists.json.items || []) {
        let pageToken = '';
        for (let i = 0; i < 5; i++) {
            const r = await http(`${GT}/lists/${l.id}/tasks?showCompleted=false&showHidden=false&maxResults=100${pageToken ? '&pageToken=' + pageToken : ''}`, { headers: h });
            if (!r.ok) throw new HttpError(502, 'Could not read Google Tasks.');
            for (const k of r.json.items || []) {
                if (!k.title || !k.title.trim()) continue;
                out.push({
                    externalId: k.id, title: k.title, notes: (k.notes || '').slice(0, 1000), due: k.due ? new Date(k.due) : null, priority: 'med',
                    externalListId: l.id, externalListName: l.title || '', externalUrl: k.webViewLink || '',
                });
            }
            pageToken = r.json.nextPageToken || '';
            if (!pageToken) break;
        }
    }
    return out;
}

async function fetchMicrosoft(userId) {
    const token = await getAccessToken(userId, 'microsoft');
    const h = { Authorization: `Bearer ${token}` };
    const lists = await http(`${MG}/me/todo/lists`, { headers: h });
    if (!lists.ok) throw new HttpError(502, 'Could not read Microsoft To Do lists.');
    const imp = { high: 'high', normal: 'med', low: 'low' };
    const out = [];
    for (const l of lists.json.value || []) {
        let url = `${MG}/me/todo/lists/${l.id}/tasks?$filter=${encodeURIComponent("status ne 'completed'")}&$top=100`;
        for (let i = 0; i < 5 && url; i++) {
            const r = await http(url, { headers: h });
            if (!r.ok) throw new HttpError(502, 'Could not read Microsoft To Do tasks.');
            for (const k of r.json.value || []) {
                const dt = k.dueDateTime?.dateTime;
                out.push({
                    externalId: k.id, title: k.title, notes: (k.body?.content || '').slice(0, 1000),
                    due: dt ? new Date(dt.endsWith('Z') ? dt : dt + 'Z') : null, priority: imp[k.importance] || 'med',
                    externalListId: l.id, externalListName: l.displayName || '', externalUrl: '',
                });
            }
            url = r.json['@odata.nextLink'] || '';
        }
    }
    return out;
}

const SOURCES = {
    clickup:   { provider: 'clickup',   feature: 'tasks', fetch: fetchClickUp },
    google:    { provider: 'google',    feature: 'tasks', fetch: fetchGoogle },
    microsoft: { provider: 'microsoft', feature: 'todo',  fetch: fetchMicrosoft },
};

/* ═══ Upsert + reconcile ═══ */
async function upsertExternal(userId, source, items) {
    const now = new Date();
    const seen = [];
    for (const it of items) {
        seen.push(it.externalId);
        await col.tasks().updateOne({ userId, source, externalId: it.externalId }, {
            $set: {
                title: str(it.title, 200) || '(untitled)', notes: it.notes || '', due: it.due && !isNaN(it.due) ? it.due : null, priority: it.priority || 'med',
                externalListId: it.externalListId || '', externalListName: it.externalListName || '', externalUrl: it.externalUrl || '', updatedAt: now,
            },
            $setOnInsert: { userId, source, externalId: it.externalId, done: false, pomodoros: 0, estimate: 0, hidden: false, order: Date.now(), createdAt: now },
        }, { upsert: true });
    }
    // Missing from the remote "open" list ⇒ completed or deleted there.
    const r = await col.tasks().updateMany(
        { userId, source, externalId: { $type: 'string', $nin: seen }, done: false },
        { $set: { done: true, doneAt: now, remoteClosed: true, updatedAt: now } }
    );
    return { synced: items.length, closed: r.modifiedCount || 0 };
}

const syncing = new Set();
const lastSync = new Map();

async function syncTasks(userId, only) {
    if (syncing.has(userId)) return { skipped: true };
    syncing.add(userId);
    const result = {};
    try {
        const conns = await col.connections().find({ userId }).toArray();
        for (const [source, cfg] of Object.entries(SOURCES)) {
            if (only && only !== source) continue;
            const c = conns.find(x => x.provider === cfg.provider);
            if (!c || c.needsReauth || !hasFeature(c, cfg.feature)) continue;
            try {
                const items = await cfg.fetch(userId);
                result[source] = await upsertExternal(userId, source, items);
                await col.connections().updateOne({ userId, provider: cfg.provider }, { $set: { lastSyncAt: new Date(), lastSyncError: null } });
            } catch (e) {
                result[source] = { error: e.message };
                if (e.code !== 'reauth') await col.connections().updateOne({ userId, provider: cfg.provider }, { $set: { lastSyncError: e.message } });
            }
        }
        lastSync.set(userId, Date.now());
        hub.send(userId, 'tasks:changed', { reason: 'sync' });
        hub.send(userId, 'connections:changed', {});
    } finally { syncing.delete(userId); }
    return result;
}

/* ═══ Write completion back to the provider (best effort) ═══ */
async function pushCompletion(userId, t, done) {
    try {
        if (t.source === 'google') {
            const token = await getAccessToken(userId, 'google');
            const body = done ? { status: 'completed' } : { status: 'needsAction', completed: null };
            const r = await http(`${GT}/lists/${t.externalListId}/tasks/${t.externalId}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            return r.ok ? 'ok' : 'failed';
        }
        if (t.source === 'microsoft') {
            const token = await getAccessToken(userId, 'microsoft');
            const r = await http(`${MG}/me/todo/lists/${t.externalListId}/tasks/${t.externalId}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: done ? 'completed' : 'notStarted' }) });
            return r.ok ? 'ok' : 'failed';
        }
        if (t.source === 'clickup') {
            const token = await getAccessToken(userId, 'clickup');
            const h = { Authorization: token, 'Content-Type': 'application/json' };
            const l = await http(`${CU}/list/${t.externalListId}`, { headers: h });
            const sts = l.json?.statuses || [];
            const target = done ? (sts.find(s => s.type === 'closed') || sts.find(s => s.type === 'done')) : sts.find(s => s.type === 'open');
            if (!target) return 'failed';
            const r = await http(`${CU}/task/${t.externalId}`, { method: 'PUT', headers: h, body: JSON.stringify({ status: target.status }) });
            return r.ok ? 'ok' : 'failed';
        }
    } catch { return 'failed'; }
    return 'n/a';
}

/* ═══ Validation ═══ */
function cleanTask(b, partial = false) {
    const t = {};
    if (!partial || b.title !== undefined) { t.title = str(b.title, 200); if (!t.title) throw new HttpError(400, 'A task needs a title.'); }
    if (b.notes !== undefined) t.notes = str(b.notes, 2000);
    if (b.priority !== undefined) t.priority = ['low', 'med', 'high'].includes(b.priority) ? b.priority : 'med';
    if (b.due !== undefined) { const d = b.due ? new Date(b.due) : null; t.due = d && !isNaN(d) ? d : null; }
    if (b.estimate !== undefined) t.estimate = Math.round(clampNum(b.estimate, 0, 20, 0));
    return t;
}

/* ═══ Routes ═══ */
function register(router, { requireLogin }) {

    router.get('/api/study/tasks', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const weekAgo = new Date(Date.now() - 7 * 864e5);
        const [tasks, conns] = await Promise.all([
            col.tasks().find({ userId, hidden: { $ne: true }, $or: [{ done: false }, { doneAt: { $gte: weekAgo } }] }).sort({ order: 1 }).limit(500).toArray(),
            col.connections().find({ userId, provider: { $in: ['clickup', 'google', 'microsoft'] } }).toArray(),
        ]);
        const providers = {};
        for (const [source, cfg] of Object.entries(SOURCES)) {
            const c = conns.find(x => x.provider === cfg.provider);
            providers[source] = { connected: !!c && hasFeature(c, cfg.feature), needsReauth: !!c?.needsReauth, lastSyncAt: c?.lastSyncAt || null, error: c?.lastSyncError || null };
        }
        res.json({ tasks, providers });
    }));

    router.post('/api/study/tasks', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        if (await col.tasks().countDocuments({ userId, source: 'local', done: false }) >= 300) throw new HttpError(400, 'Too many open tasks — finish a few first.');
        const now = new Date();
        const doc = { userId, source: 'local', externalId: null, done: false, pomodoros: 0, estimate: 0, priority: 'med', notes: '', due: null, hidden: false, order: Date.now(), createdAt: now, updatedAt: now, ...cleanTask(req.body) };
        delete doc.externalId;                      // keep partial unique index clean
        const r = await col.tasks().insertOne(doc);
        hub.send(userId, 'tasks:changed', { reason: 'add' });
        res.json({ task: { ...doc, _id: r.insertedId } });
    }));

    router.patch('/api/study/tasks/:id', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const $set = { ...cleanTask(req.body, true), updatedAt: new Date() };
        const r = await col.tasks().updateOne({ _id: oid(req.params.id), userId }, { $set });
        if (!r.matchedCount) throw new HttpError(404, 'Task not found.');
        hub.send(userId, 'tasks:changed', { reason: 'edit' });
        res.json({ success: true });
    }));

    router.post('/api/study/tasks/:id/toggle', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const t = await col.tasks().findOne({ _id: oid(req.params.id), userId });
        if (!t) throw new HttpError(404, 'Task not found.');
        const done = !t.done;
        await col.tasks().updateOne({ _id: t._id }, { $set: { done, doneAt: done ? new Date() : null, remoteClosed: false, updatedAt: new Date() } });
        hub.send(userId, 'tasks:changed', { reason: 'toggle' });
        const writeBack = t.source === 'local' ? 'n/a' : await pushCompletion(userId, t, done);
        res.json({ done, writeBack });
    }));

    router.delete('/api/study/tasks/:id', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const t = await col.tasks().findOne({ _id: oid(req.params.id), userId });
        if (!t) throw new HttpError(404, 'Task not found.');
        if (t.source === 'local') await col.tasks().deleteOne({ _id: t._id });
        else await col.tasks().updateOne({ _id: t._id }, { $set: { hidden: true } });   // hide, so the next sync doesn't resurrect it
        hub.send(userId, 'tasks:changed', { reason: 'delete' });
        res.json({ success: true });
    }));

    router.post('/api/study/tasks/sync', requireLogin, wrap(async (req, res) => {
        const only = SOURCES[req.body?.source] ? req.body.source : undefined;
        res.json({ result: await syncTasks(req.session.userId, only) });
    }));
}

function startAutoSync() {
    setInterval(async () => {
        for (const userId of hub.users()) {
            if (Date.now() - (lastSync.get(userId) || 0) < 90000) continue;
            lastSync.set(userId, Date.now());
            try {
                const n = await col.connections().countDocuments({ userId, provider: { $in: ['clickup', 'google', 'microsoft'] }, needsReauth: { $ne: true } });
                if (n) await syncTasks(userId);
            } catch (e) { console.error('[study] auto-sync', e.message); }
        }
    }, 120000).unref();
}

module.exports = { register, syncTasks, startAutoSync };
