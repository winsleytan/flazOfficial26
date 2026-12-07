'use strict';
/* study/index.js — mounts every Study route. Usage in server.js:
     const study = require('./study')({ requireLogin });
     app.use(study.router);            // before app.listen
     await study.init();               // after connectDB()
*/
const express = require('express');
const { col, ensureIndexes, getTZ, wrap, hub, DEFAULT_TZ } = require('./core');
const connections = require('./connections');
const tasks = require('./tasks');
const timer = require('./timer');
const calendar = require('./calendar');
const academics = require('./academics');
const P = require('../public/js/study-parsers');

module.exports = function createStudy({ requireLogin }) {
    const router = express.Router();
    const deps = { requireLogin };

    /* ── Pages ── */
    const pages = { '': ['study-dashboard', 'dashboard'], '/pomodoro': ['study-pomodoro', 'pomodoro'], '/calendar': ['study-calendar', 'calendar'],
        '/cgpa': ['study-cgpa', 'cgpa'], '/timetable': ['study-timetable', 'timetable'], '/connections': ['study-connections', 'connections'] };
    for (const [path, [view, active]] of Object.entries(pages)) {
        router.get('/study' + path, requireLogin, (req, res) => res.render(view, { user: req.session.userId, isLoggedIn: true, active }));
    }

    /* ── Real-time stream (Server-Sent Events) ── */
    router.get('/api/study/stream', requireLogin, (req, res) => {
        const userId = req.session.userId;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ serverNow: Date.now() })}\n\n`);
        hub.add(userId, res);
        req.on('close', () => hub.remove(userId, res));
    });

    /* ── Dashboard summary ── */
    router.get('/api/study/overview', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const tz = await getTZ(userId);
        const wd = new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: tz }).toLowerCase();
        const today = P.DAY_MAP[wd];
        const nowHM = new Date().toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });
        const [tt, cg, openTasks, pending, conns, profile, stats, upcoming] = await Promise.all([
            col.timetable().findOne({ userId }), col.cgpa().findOne({ userId }),
            col.tasks().find({ userId, done: false, hidden: { $ne: true } }).sort({ due: 1, order: 1 }).limit(200).toArray(),
            col.detected().countDocuments({ userId, status: 'pending' }),
            col.connections().find({ userId }).project({ provider: 1, needsReauth: 1 }).toArray(),
            col.profile().findOne({ userId }),
            timer.computeStats(userId),
            col.detected().find({ userId, status: 'approved', action: { $ne: 'cancel' }, start: { $gte: new Date().toISOString().slice(0, 10) } }).sort({ start: 1 }).limit(5).toArray(),
        ]);
        const sum = cg ? P.calcCGPA(cg.semesters, cg.scale) : null;
        const withDue = openTasks.filter(t => t.due).slice(0, 5);
        res.json({
            tz, now: nowHM,
            classesToday: (tt?.classes || []).filter(c => c.day === today).sort((a, b) => a.start.localeCompare(b.start)),
            tasks: { open: openTasks.length, nextDue: withDue.map(t => ({ _id: t._id, title: t.title, due: t.due, source: t.source })) },
            focus: stats, pendingEvents: pending, upcoming: upcoming.map(e => ({ _id: e._id, title: e.title, start: e.start, type: e.type })),
            cgpa: sum ? { cgpa: sum.cgpa, credits: sum.credits } : null,
            connections: conns.map(c => ({ provider: c.provider, needsReauth: !!c.needsReauth })),
            profile: { studentId: profile?.studentId || '', mmuVerified: !!profile?.mmuVerified },
            hasTimetable: !!tt?.classes?.length,
        });
    }));

    connections.register(router, { ...deps, afterConnect: (userId, provider) => { if (['google', 'microsoft', 'clickup'].includes(provider)) tasks.syncTasks(userId).catch(() => {}); } });
    tasks.register(router, deps);
    timer.register(router, deps);
    calendar.register(router, deps);
    academics.register(router, deps);

    async function init() {
        await ensureIndexes();
        setInterval(() => hub.ping(), 25000).unref();   // keeps SSE alive through Render's proxy
        tasks.startAutoSync();
        calendar.startScheduler();
    }
    return { router, init };
};
