'use strict';
/* study/academics.js — CGPA data + timetable data + "push timetable to Google Calendar" */
const crypto = require('crypto');
const { HttpError, col, str, clampNum, getTZ, wrap, http, hub } = require('./core');
const { getAccessToken, getConnection, hasFeature } = require('./connections');
const P = require('../public/js/study-parsers');

const GCAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

/* ═══ CGPA ═══ */
function cleanScale(sc) {
    if (!sc || typeof sc !== 'object') return { ...P.DEFAULT_SCALE };
    const out = {};
    for (const [k, v] of Object.entries(sc).slice(0, 24)) {
        const g = P.normGrade(k).slice(0, 4), n = Number(v);
        if (g && isFinite(n) && n >= 0 && n <= 4.5) out[g] = n;
    }
    return Object.keys(out).length ? out : { ...P.DEFAULT_SCALE };
}
function cleanSemesters(arr) {
    if (!Array.isArray(arr) || arr.length > 24) throw new HttpError(400, 'Up to 24 semesters are supported.');
    return arr.map((s, i) => ({
        name: str(s.name, 60) || `Semester ${i + 1}`,
        courses: (Array.isArray(s.courses) ? s.courses : []).slice(0, 20).map(c => ({
            code: str(c.code, 20).toUpperCase(), name: str(c.name, 100), credits: clampNum(c.credits, 0, 12, 0), grade: P.normGrade(c.grade).slice(0, 4), exclude: !!c.exclude,
        })),
    }));
}

/* ═══ Timetable ═══ */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanClasses(arr) {
    if (!Array.isArray(arr) || arr.length > 60) throw new HttpError(400, 'Up to 60 classes are supported.');
    return arr.map(c => {
        const day = Math.round(Number(c.day));
        if (!(day >= 1 && day <= 7) || !HHMM.test(c.start) || !HHMM.test(c.end) || c.end <= c.start) throw new HttpError(400, `Invalid day/time on "${str(c.code || c.name, 20) || 'a class'}".`);
        return { id: str(c.id, 20) || crypto.randomBytes(5).toString('hex'), day, start: c.start, end: c.end, code: str(c.code, 12).toUpperCase(), name: str(c.name, 100), type: str(c.type, 20), venue: str(c.venue, 60), lecturer: str(c.lecturer, 60), group: str(c.group, 20) };
    });
}
const dateOK = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s));

function register(router, { requireLogin }) {

    router.get('/api/study/cgpa', requireLogin, wrap(async (req, res) => {
        const d = await col.cgpa().findOne({ userId: req.session.userId });
        res.json({ semesters: d?.semesters || [], scale: d?.scale || P.DEFAULT_SCALE, target: d?.target || null });
    }));

    router.put('/api/study/cgpa', requireLogin, wrap(async (req, res) => {
        const semesters = cleanSemesters(req.body.semesters), scale = cleanScale(req.body.scale);
        const target = req.body.target ? clampNum(req.body.target, 0, 4, 0) : null;
        await col.cgpa().updateOne({ userId: req.session.userId }, { $set: { semesters, scale, target, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
        res.json({ summary: P.calcCGPA(semesters, scale) });
    }));

    router.get('/api/study/timetable', requireLogin, wrap(async (req, res) => {
        const d = await col.timetable().findOne({ userId: req.session.userId });
        res.json({ classes: d?.classes || [], semester: d?.semester || { name: '', start: '', end: '' }, tz: await getTZ(req.session.userId) });
    }));

    router.put('/api/study/timetable', requireLogin, wrap(async (req, res) => {
        const classes = cleanClasses(req.body.classes);
        const s = req.body.semester || {};
        const semester = { name: str(s.name, 60), start: dateOK(s.start) ? s.start : '', end: dateOK(s.end) ? s.end : '' };
        await col.timetable().updateOne({ userId: req.session.userId }, { $set: { classes, semester, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
        res.json({ classes, semester });
    }));

    // Create weekly recurring Google Calendar events for the saved timetable (idempotent per class + semester start).
    router.post('/api/study/timetable/push-google', requireLogin, wrap(async (req, res) => {
        const userId = req.session.userId;
        const d = await col.timetable().findOne({ userId });
        if (!d?.classes?.length) throw new HttpError(400, 'Save a timetable first.');
        const { start, end } = d.semester || {};
        if (!dateOK(start) || !dateOK(end) || end < start) throw new HttpError(400, 'Set valid semester start and end dates first.');
        const c = await getConnection(userId, 'google');
        if (!c || !hasFeature(c, 'calendar')) throw new HttpError(400, 'Connect Google Calendar first.', 'no_google');
        const h = { Authorization: `Bearer ${await getAccessToken(userId, 'google')}`, 'Content-Type': 'application/json' };
        const tz = await getTZ(userId);
        const until = end.replace(/-/g, '') + 'T235959Z';
        let created = 0, skipped = 0, failed = 0;
        for (const k of d.classes.slice(0, 40)) {
            const flazKey = `tt|${userId}|${k.id}|${start}`;
            const ex = await http(`${GCAL}?privateExtendedProperty=${encodeURIComponent('flazKey=' + flazKey)}&maxResults=1`, { headers: h });
            if (ex.json?.items?.length) { skipped++; continue; }
            const date = P.firstDateOnOrAfter(start, k.day);
            const body = {
                summary: (`${k.code} ${k.type}`.trim()) || k.name, location: k.venue || undefined,
                description: [k.name, k.lecturer && 'Lecturer: ' + k.lecturer, k.group && 'Group: ' + k.group].filter(Boolean).join('\n') || undefined,
                start: { dateTime: `${date}T${k.start}:00`, timeZone: tz }, end: { dateTime: `${date}T${k.end}:00`, timeZone: tz },
                recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until}`], colorId: '9',
                reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
                extendedProperties: { private: { flazKey } },
            };
            const r = await http(GCAL, { method: 'POST', headers: h, body: JSON.stringify(body) });
            if (r.ok) created++; else failed++;
        }
        res.json({ created, skipped, failed });
    }));
}

module.exports = { register };
