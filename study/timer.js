'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   study/timer.js — server-authoritative Pomodoro timer.
   The server stores `endsAt`; every tab renders from it, so phone + laptop stay
   in sync and the timer survives refreshes/closing the tab.
═══════════════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const { HttpError, col, oid, clampNum, getTZ, wrap, hub } = require('./core');

const DEFAULTS = { focus: 25, short: 5, long: 15, longEvery: 4, autoStart: false };
const MODES = ['focus', 'short', 'long'];

async function getState(userId) {
    await col.state().updateOne({ userId }, {
        $setOnInsert: { userId, settings: { ...DEFAULTS }, timer: { status: 'idle', mode: 'focus', cycle: 0, sessionId: null, endsAt: null, remainingMs: null, taskId: null, startedAt: null, durationMin: null } },
    }, { upsert: true });
    return col.state().findOne({ userId });
}
const publicState = s => ({ ...s.timer, settings: s.settings, serverNow: Date.now() });

async function logFocus(userId, t) {
    await col.sessions().insertOne({ userId, taskId: t.taskId || null, mode: 'focus', minutes: t.durationMin, startedAt: t.startedAt, endedAt: new Date() });
    if (t.taskId) await col.tasks().updateOne({ _id: oid(String(t.taskId)), userId }, { $inc: { pomodoros: 1 } }).catch(() => {});
    hub.send(userId, 'tasks:changed', { reason: 'pomodoro' });
}

/** Finish (or skip) the current phase. Idempotent: guarded by sessionId, so two tabs can't double-log. */
async function completePhase(userId, { skip = false } = {}) {
    const s = await getState(userId);
    const t = s.timer;
    if (!skip && (t.status !== 'running' || t.endsAt > Date.now() + 1500)) return s;
    if (skip && t.status === 'idle') {                       // skipping from idle just flips to the next mode
        // fallthrough with same guard (sessionId null)
    }
    let cycle = t.cycle || 0, next;
    if (t.mode === 'focus') {
        if (!skip) cycle += 1;
        next = !skip && cycle % s.settings.longEvery === 0 ? 'long' : 'short';
    } else next = 'focus';

    const base = { status: 'idle', mode: next, cycle, sessionId: null, endsAt: null, remainingMs: null, taskId: t.taskId || null, startedAt: null, durationMin: null };
    if (s.settings.autoStart && !skip) {
        const dur = s.settings[next];
        Object.assign(base, { status: 'running', sessionId: crypto.randomUUID(), startedAt: new Date(), durationMin: dur, endsAt: Date.now() + dur * 60000 });
    }
    const r = await col.state().updateOne({ userId, 'timer.sessionId': t.sessionId }, { $set: { timer: base } });
    if (r.modifiedCount && t.mode === 'focus' && !skip && t.durationMin) await logFocus(userId, t);
    const fresh = await col.state().findOne({ userId });
    hub.send(userId, 'timer:state', { ...publicState(fresh), completed: !!r.modifiedCount && !skip, completedMode: t.mode });
    return fresh;
}

async function computeStats(userId) {
    const tz = await getTZ(userId);
    const dayKey = d => new Date(d).toLocaleDateString('en-CA', { timeZone: tz });
    const since = new Date(Date.now() - 35 * 864e5);
    const rows = await col.sessions().find({ userId, endedAt: { $gte: since } }).toArray();
    const byDay = {};
    for (const r of rows) { const k = dayKey(r.endedAt); (byDay[k] ||= { minutes: 0, sessions: 0 }); byDay[k].minutes += r.minutes || 0; byDay[k].sessions += 1; }
    const today = dayKey(Date.now());
    const week = [];
    for (let i = 6; i >= 0; i--) { const k = dayKey(Date.now() - i * 864e5); week.push({ day: k, minutes: byDay[k]?.minutes || 0 }); }
    let streak = 0;
    for (let i = byDay[today] ? 0 : 1; i < 35; i++) { if (byDay[dayKey(Date.now() - i * 864e5)]) streak++; else break; }
    return { todayMinutes: byDay[today]?.minutes || 0, todaySessions: byDay[today]?.sessions || 0, streak, week };
}

function register(router, { requireLogin }) {

    router.get('/api/study/timer', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        let s = await getState(userId);
        if (s.timer.status === 'running' && s.timer.endsAt <= Date.now()) s = await completePhase(userId);   // finished while nobody was looking
        res.json({ timer: publicState(s), stats: await computeStats(userId) });
    }));

    router.post('/api/study/timer', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const { action } = req.body;
        const s = await getState(userId);
        const t = s.timer;
        let nt = { ...t };

        if (action === 'start') {
            const mode = MODES.includes(req.body.mode) ? req.body.mode : t.mode;
            let taskId = t.taskId;
            if (req.body.taskId !== undefined) {
                if (req.body.taskId) { if (!(await col.tasks().findOne({ _id: oid(req.body.taskId), userId }))) throw new HttpError(404, 'Task not found.'); taskId = req.body.taskId; } else taskId = null;
            }
            const dur = s.settings[mode];
            nt = { status: 'running', mode, cycle: t.cycle || 0, sessionId: crypto.randomUUID(), startedAt: new Date(), durationMin: dur, endsAt: Date.now() + dur * 60000, remainingMs: null, taskId };
        } else if (action === 'pause') {
            if (t.status !== 'running') throw new HttpError(400, 'Timer is not running.');
            nt = { ...t, status: 'paused', remainingMs: Math.max(0, t.endsAt - Date.now()), endsAt: null };
        } else if (action === 'resume') {
            if (t.status !== 'paused') throw new HttpError(400, 'Timer is not paused.');
            nt = { ...t, status: 'running', endsAt: Date.now() + (t.remainingMs || 0), remainingMs: null };
        } else if (action === 'reset') {
            nt = { ...t, status: 'idle', sessionId: null, endsAt: null, remainingMs: null, startedAt: null, durationMin: null };
        } else if (action === 'mode') {
            if (!MODES.includes(req.body.mode)) throw new HttpError(400, 'Unknown mode.');
            nt = { ...t, status: 'idle', mode: req.body.mode, sessionId: null, endsAt: null, remainingMs: null, startedAt: null, durationMin: null };
        } else if (action === 'task') {
            nt = { ...t, taskId: req.body.taskId || null };
            if (nt.taskId && !(await col.tasks().findOne({ _id: oid(nt.taskId), userId }))) throw new HttpError(404, 'Task not found.');
        } else if (action === 'skip') {
            const fresh = await completePhase(userId, { skip: true });
            return res.json({ timer: publicState(fresh) });
        } else throw new HttpError(400, 'Unknown action.');

        await col.state().updateOne({ userId }, { $set: { timer: nt } });
        const fresh = await getState(userId);
        hub.send(userId, 'timer:state', publicState(fresh));
        res.json({ timer: publicState(fresh) });
    }));

    router.post('/api/study/timer/complete', requireLogin, wrap(async (req, res) => {
        const fresh = await completePhase(req.session.userId);
        res.json({ timer: publicState(fresh), stats: await computeStats(req.session.userId) });
    }));

    router.post('/api/study/timer/settings', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const b = req.body || {};
        const settings = {
            focus: Math.round(clampNum(b.focus, 1, 180, 25)), short: Math.round(clampNum(b.short, 1, 60, 5)),
            long: Math.round(clampNum(b.long, 1, 120, 15)), longEvery: Math.round(clampNum(b.longEvery, 2, 10, 4)), autoStart: !!b.autoStart,
        };
        await getState(userId);
        await col.state().updateOne({ userId }, { $set: { settings } });
        hub.send(userId, 'timer:state', publicState(await col.state().findOne({ userId })));
        res.json({ settings });
    }));
}

module.exports = { register, computeStats, getState };
