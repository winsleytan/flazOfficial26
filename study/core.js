'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   study/core.js — shared plumbing for the Study module
   • collections • AES-256-GCM token encryption • SSE hub • http helper
═══════════════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { getCollection } = require('../db');

class HttpError extends Error {
    constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

const col = {
    connections: () => getCollection('study_connections'),
    tasks:       () => getCollection('study_tasks'),
    state:       () => getCollection('study_state'),      // timer + pomodoro settings
    cal:         () => getCollection('study_cal'),        // calendar-sync settings
    sessions:    () => getCollection('study_sessions'),
    detected:    () => getCollection('study_detected'),
    seen:        () => getCollection('study_seen'),
    cgpa:        () => getCollection('study_cgpa'),
    timetable:   () => getCollection('study_timetable'),
    profile:     () => getCollection('study_profile'),
};

async function ensureIndexes() {
    await col.connections().createIndex({ userId: 1, provider: 1 }, { unique: true });
    await col.tasks().createIndex({ userId: 1, done: 1 });
    await col.tasks().createIndex(
        { userId: 1, source: 1, externalId: 1 },
        { unique: true, partialFilterExpression: { externalId: { $type: 'string' } } }
    );
    await col.state().createIndex({ userId: 1 }, { unique: true });
    await col.cal().createIndex({ userId: 1 }, { unique: true });
    await col.sessions().createIndex({ userId: 1, endedAt: -1 });
    await col.detected().createIndex({ userId: 1, dedupeKey: 1 }, { unique: true });
    await col.detected().createIndex({ userId: 1, status: 1, start: 1 });
    await col.seen().createIndex({ userId: 1, key: 1 }, { unique: true });
    await col.seen().createIndex({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 60 }); // forget after 60 days
    await col.cgpa().createIndex({ userId: 1 }, { unique: true });
    await col.timetable().createIndex({ userId: 1 }, { unique: true });
    await col.profile().createIndex({ userId: 1 }, { unique: true });
}

/* ── Encryption for third-party tokens ─────────────────────────────────── */
function encKey() {
    const raw = process.env.STUDY_ENC_KEY;
    if (!raw) throw new Error('STUDY_ENC_KEY is not set (64 hex chars). See README.');
    const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (buf.length !== 32) throw new Error('STUDY_ENC_KEY must decode to exactly 32 bytes.');
    return buf;
}
function encrypt(plain) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
    const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function decrypt(blob) {
    const [iv, tag, enc] = String(blob).split('.').map(s => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/* ── Misc helpers ──────────────────────────────────────────────────────── */
const DEFAULT_TZ = 'Asia/Kuala_Lumpur';
function validTZ(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }
async function getTZ(userId) {
    const p = await col.profile().findOne({ userId }, { projection: { timezone: 1 } });
    return p && p.timezone && validTZ(p.timezone) ? p.timezone : DEFAULT_TZ;
}
function oid(id) {
    if (!ObjectId.isValid(id)) throw new HttpError(400, 'Invalid id.');
    return new ObjectId(id);
}
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const clampNum = (v, min, max, dflt = min) => { const n = Number(v); return isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };

/** Wrap an async route: errors become JSON, 5xx details are never leaked. */
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(e => {
    const status = e.status || 500;
    if (status >= 500) console.error('[study]', e);
    if (res.headersSent) return;
    res.status(status).json({
        error: status >= 500 ? 'Something went wrong. Please try again.' : e.message,
        code: e.code,
    });
});

/** fetch() with timeout; never throws on HTTP errors, returns parsed JSON when possible. */
async function http(url, opts = {}, timeout = 20000) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeout);
    try {
        const r = await fetch(url, { ...opts, signal: ac.signal });
        const text = await r.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON */ }
        return { ok: r.ok, status: r.status, json, text };
    } catch (e) {
        throw new HttpError(504, e.name === 'AbortError' ? 'The remote service timed out.' : 'Could not reach the remote service.');
    } finally { clearTimeout(t); }
}

/* ── Real-time hub (Server-Sent Events) ────────────────────────────────── */
const clients = new Map(); // userId → Set<res>
const hub = {
    add(userId, res) {
        if (!clients.has(userId)) clients.set(userId, new Set());
        const set = clients.get(userId);
        if (set.size >= 8) { const oldest = set.values().next().value; try { oldest.end(); } catch {} set.delete(oldest); }
        set.add(res);
    },
    remove(userId, res) {
        const s = clients.get(userId);
        if (!s) return;
        s.delete(res);
        if (!s.size) clients.delete(userId);
    },
    send(userId, event, data = {}) {
        const s = clients.get(userId);
        if (!s) return;
        const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        for (const r of s) { try { r.write(msg); } catch { /* socket gone */ } }
    },
    has: userId => clients.has(userId),
    users: () => [...clients.keys()],
    ping() { for (const s of clients.values()) for (const r of s) { try { r.write(': ping\n\n'); } catch {} } },
};

module.exports = { HttpError, col, ensureIndexes, encrypt, decrypt, DEFAULT_TZ, validTZ, getTZ, oid, str, clampNum, wrap, http, hub };
