/* study-parsers.js — pure helpers shared by browser + server (UMD). No DOM required except parseTimetableHTML. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.StudyParsers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /* ═══ GRADES / CGPA ═══ Default scale — editable in the UI, VERIFY against your faculty handbook. */
    const DEFAULT_SCALE = { 'A+': 4.0, 'A': 4.0, 'A-': 3.67, 'B+': 3.33, 'B': 3.0, 'B-': 2.67, 'C+': 2.33, 'C': 2.0, 'C-': 1.67, 'D': 1.0, 'F': 0 };
    const normGrade = g => String(g || '').trim().toUpperCase().replace(/\s+/g, '');

    function calcGPA(courses, scale) {
        scale = scale || DEFAULT_SCALE;
        let pts = 0, cr = 0;
        for (const c of courses || []) {
            if (c.exclude) continue;
            const g = normGrade(c.grade), credits = Number(c.credits);
            if (!Object.prototype.hasOwnProperty.call(scale, g) || !isFinite(credits) || credits <= 0) continue;
            pts += scale[g] * credits; cr += credits;
        }
        return { gpa: cr ? pts / cr : null, credits: cr, points: pts };
    }
    function calcCGPA(semesters, scale) {
        let pts = 0, cr = 0; const per = [];
        for (const s of semesters || []) {
            const r = calcGPA(s.courses, scale);
            pts += r.points; cr += r.credits;
            per.push({ name: s.name, gpa: r.gpa, credits: r.credits, cumulative: cr ? pts / cr : null });
        }
        return { cgpa: cr ? pts / cr : null, credits: cr, points: pts, semesters: per };
    }
    /** GPA you must average over `nextCredits` to land on `target` CGPA. */
    function requiredGPA(points, credits, nextCredits, target) {
        if (!(nextCredits > 0)) return null;
        return (target * (credits + nextCredits) - points) / nextCredits;
    }

    /* ═══ CSV ═══ */
    function parseCSV(text) {
        text = String(text || '').replace(/^\uFEFF/, '');
        const first = text.split(/\r?\n/, 1)[0] || '';
        const delim = [',', ';', '\t'].map(d => [d, first.split(d).length - 1]).sort((a, b) => b[1] - a[1])[0][0];
        const rows = []; let row = [], cur = '', q = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (q) {
                if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
            } else if (ch === '"') q = true;
            else if (ch === delim) { row.push(cur); cur = ''; }
            else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
            else cur += ch;
        }
        if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
        return rows.filter(r => r.some(c => String(c).trim() !== ''));
    }
    function toCSV(rows) {
        return rows.map(r => r.map(c => { const s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    }

    /** rows (array of arrays, first = header) → semesters[] */
    function rowsToSemesters(rows) {
        if (!rows.length) return [];
        const head = rows[0].map(h => String(h).trim().toLowerCase());
        const find = re => head.findIndex(h => re.test(h));
        let iSem = find(/^(sem|semester|trimester|term)/), iCode = find(/code/), iName = find(/(name|title|subject|course)(?!.*code)/),
            iCr = find(/credit|\bch\b|hours/), iGr = find(/grade|result/);
        let body = rows.slice(1);
        if (iGr < 0 || iCr < 0) { iSem = 0; iCode = 1; iName = 2; iCr = 3; iGr = 4; body = rows; }   // headerless: sem,code,name,credits,grade
        if (iName === iCode) iName = -1;
        const map = new Map();
        for (const r of body) {
            const sem = String((iSem >= 0 ? r[iSem] : '') || 'Semester 1').trim();
            const course = { code: String(r[iCode] || '').trim().toUpperCase(), name: iName >= 0 ? String(r[iName] || '').trim() : '', credits: Number(r[iCr]), grade: normGrade(r[iGr]), exclude: false };
            if (!isFinite(course.credits) || !course.grade) continue;
            if (!map.has(sem)) map.set(sem, []);
            map.get(sem).push(course);
        }
        return [...map].map(([name, courses]) => ({ name, courses }));
    }

    /* ═══ ICS ═══ */
    const unesc = s => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
    function parseICSDate(val) {
        const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(val).trim());
        if (!m) return null;
        return { y: +m[1], mo: +m[2], d: +m[3], h: m[4] != null ? +m[4] : 0, mi: m[5] != null ? +m[5] : 0, utc: !!m[7], allDay: m[4] == null };
    }
    function parseICS(text) {
        const lines = String(text || '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
        const events = []; let cur = null;
        for (const line of lines) {
            if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
            if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
            if (!cur) continue;
            const i = line.indexOf(':'); if (i < 0) continue;
            const name = line.slice(0, i).split(';')[0].toUpperCase();
            cur[name] = line.slice(i + 1);
        }
        return events.map(e => ({
            uid: e.UID || '', summary: unesc(e.SUMMARY), description: unesc(e.DESCRIPTION), location: unesc(e.LOCATION),
            start: parseICSDate(e.DTSTART), end: parseICSDate(e.DTEND), rrule: e.RRULE || '',
        })).filter(e => e.start);
    }
    /** Convert a parsed ICS date to 'YYYY-MM-DDTHH:mm' wall-clock in tz (UTC dates are shifted). */
    function icsLocal(dt, tz) {
        const p = n => String(n).padStart(2, '0');
        if (!dt) return null;
        if (dt.utc) {
            const s = new Date(Date.UTC(dt.y, dt.mo - 1, dt.d, dt.h, dt.mi)).toLocaleString('sv-SE', { timeZone: tz || 'UTC', hour12: false });
            return s.replace(' ', 'T').slice(0, 16);
        }
        return `${dt.y}-${p(dt.mo)}-${p(dt.d)}T${p(dt.h)}:${p(dt.mi)}`;
    }

    /* ═══ TIMETABLE ═══ */
    const DAY_MAP = { mon: 1, monday: 1, isnin: 1, tue: 2, tues: 2, tuesday: 2, selasa: 2, wed: 3, wednesday: 3, rabu: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, khamis: 4, fri: 5, friday: 5, jumaat: 5, sat: 6, saturday: 6, sabtu: 6, sun: 7, sunday: 7, ahad: 7 };
    const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const DAY_RE = /\b(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|isnin|selasa|rabu|khamis|jumaat|sabtu|ahad)\b/i;
    const CODE_RE = /\b[A-Z]{3,4}\d{4}\b/;
    const p2 = n => String(n).padStart(2, '0');

    function to24(h, m, mer) {
        h = +h; m = +m || 0;
        if (mer) { mer = mer.toLowerCase(); if (mer === 'pm' && h < 12) h += 12; if (mer === 'am' && h === 12) h = 0; }
        return (h < 24 && m < 60) ? `${p2(h)}:${p2(m)}` : null;
    }
    function parseTimeRange(text) {
        let m = /(\d{1,2})[:.](\d{2})\s*(am|pm)?\s*(?:-|–|—|to|until)\s*(\d{1,2})[:.](\d{2})\s*(am|pm)?/i.exec(text);
        if (m) {
            const mer1 = m[3] || m[6]; const s = to24(m[1], m[2], m[3] || (m[6] && +m[1] > +m[4] ? (m[6].toLowerCase() === 'pm' ? 'am' : 'pm') : m[6])); const e = to24(m[4], m[5], mer1 && m[6] ? m[6] : m[3] || m[6]);
            if (s && e) return { start: s, end: e, match: m[0] };
        }
        m = /\b([01]\d|2[0-3])([0-5]\d)\s*(?:-|–|—|to)\s*([01]\d|2[0-3])([0-5]\d)\b/.exec(text.replace(CODE_RE, ' '));
        if (m) return { start: `${m[1]}:${m[2]}`, end: `${m[3]}:${m[4]}`, match: m[0] };
        return null;
    }
    function detectType(s) {
        const m = /\b(lec(?:ture)?|tut(?:orial)?|lab(?:oratory)?|prac(?:tical)?|workshop)\b/i.exec(s || '');
        if (!m) return '';
        const k = m[1].toLowerCase();
        return k.startsWith('lec') ? 'Lecture' : k.startsWith('tut') ? 'Tutorial' : k.startsWith('lab') || k.startsWith('prac') ? 'Lab' : 'Workshop';
    }
    const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,;|\-–:]+|[\s,;|\-–:]+$/g, '');

    /** Free-text / copied-page parser. Returns {classes, warnings}. */
    function parseTimetableText(text) {
        const classes = [], warnings = [];
        let day = null;
        for (const raw of String(text || '').split(/\r?\n/)) {
            let line = raw.trim(); if (!line) continue;
            const dm = DAY_RE.exec(line);
            const tr = parseTimeRange(line);
            if (dm && !tr && line.length <= 24) { day = DAY_MAP[dm[1].toLowerCase()]; continue; }   // a bare "Monday" heading
            if (!tr) continue;
            const thisDay = dm ? DAY_MAP[dm[1].toLowerCase()] : day;
            if (!thisDay) { warnings.push(`No day found for: "${line.slice(0, 60)}"`); continue; }
            const code = (CODE_RE.exec(line) || [''])[0];
            const type = detectType(line);
            let rest = line.replace(tr.match, ' ').replace(dm ? dm[0] : '', ' ').replace(code, ' ').replace(/\b(lec(?:ture)?|tut(?:orial)?|lab(?:oratory)?|prac(?:tical)?|workshop)\b/ig, ' ');
            classes.push({ day: thisDay, start: tr.start, end: tr.end, code, name: '', type, venue: clean(rest), lecturer: '', group: '' });
        }
        return { classes, warnings };
    }

    const HEAD = {
        day: /^(day|hari)/i, time: /^(time|masa|period|slot)/i, start: /^(start|from|begin)/i, end: /^(end|to|until)$/i,
        code: /(course|subject|module)?\s*code|^code$/i, name: /(subject|course|module)?\s*(name|title)|^subject$|^course$/i,
        type: /(class\s*)?type|mode|^kind/i, venue: /venue|room|location|place|hall/i, lecturer: /lecturer|instructor|staff|teacher|tutor/i, group: /group|section|class(?!\s*type)|^sec/i,
    };
    function matchHeaders(cells) {
        const idx = {}; let hits = 0;
        cells.forEach((c, i) => { const t = String(c).trim(); for (const [k, re] of Object.entries(HEAD)) if (idx[k] == null && re.test(t)) { idx[k] = i; hits++; break; } });
        return (idx.time != null || (idx.start != null && idx.end != null)) && (idx.code != null || idx.name != null) && (idx.day != null) ? idx : null;
    }
    /** rows: array of arrays of cell text (from an HTML table or a CSV). */
    function parseTimetableRows(rows) {
        const classes = [], warnings = [];
        let idx = null, startAt = 0;
        for (let i = 0; i < Math.min(rows.length, 6); i++) { const h = matchHeaders(rows[i]); if (h) { idx = h; startAt = i + 1; break; } }
        if (!idx) return null;
        for (const r of rows.slice(startAt)) {
            const g = k => (idx[k] != null ? String(r[idx[k]] || '').trim() : '');
            const dm = DAY_RE.exec(g('day')); if (!dm) continue;
            let s, e;
            if (idx.start != null && idx.end != null) { const a = parseTimeRange(`${g('start')}-${g('end')}`); s = a && a.start; e = a && a.end; }
            else { const a = parseTimeRange(g('time')); s = a && a.start; e = a && a.end; }
            if (!s || !e) { warnings.push(`Could not read the time in: ${r.join(' | ').slice(0, 70)}`); continue; }
            const codeCell = g('code'), nameCell = g('name');
            const code = (CODE_RE.exec(codeCell) || CODE_RE.exec(nameCell) || [''])[0] || clean(codeCell);
            classes.push({ day: DAY_MAP[dm[1].toLowerCase()], start: s, end: e, code, name: clean(nameCell.replace(code, '')), type: detectType(g('type') || nameCell) || clean(g('type')), venue: g('venue'), lecturer: g('lecturer'), group: g('group') });
        }
        return { classes, warnings };
    }
    /** Browser only: pasted HTML → classes. Falls back to text parsing. */
    function parseTimetableHTML(html) {
        if (typeof DOMParser === 'undefined') return parseTimetableText(String(html).replace(/<[^>]+>/g, '\n'));
        const doc = new DOMParser().parseFromString(html, 'text/html');
        for (const t of doc.querySelectorAll('table')) {
            const rows = [...t.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.replace(/\s+/g, ' ').trim()));
            const r = parseTimetableRows(rows);
            if (r && r.classes.length) return r;
        }
        const lines = [...doc.querySelectorAll('tr')].map(tr => [...tr.children].map(td => td.textContent.replace(/\s+/g, ' ').trim()).join('  '));
        return parseTimetableText(lines.length ? lines.join('\n') : (doc.body ? doc.body.innerText || doc.body.textContent : ''));
    }
    const isoDay = y_m_d => { const d = new Date(Date.UTC(y_m_d[0], y_m_d[1] - 1, y_m_d[2])); return ((d.getUTCDay() + 6) % 7) + 1; };
    function icsToClasses(events, tz) {
        const out = [], seen = new Set(), DAYS = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
        for (const e of events) {
            if (e.start.allDay) continue;
            const s = icsLocal(e.start, tz), en = icsLocal(e.end || e.start, tz);
            const [sd, st] = s.split('T'), [, et] = en.split('T');
            const by = /BYDAY=([A-Z,]+)/.exec(e.rrule);
            const days = by ? by[1].split(',').map(x => DAYS[x.slice(-2)]).filter(Boolean) : [isoDay(sd.split('-').map(Number))];
            const code = (CODE_RE.exec(e.summary) || CODE_RE.exec(e.description) || [''])[0];
            for (const day of days) {
                const k = [day, st, et, code || e.summary, e.location].join('|');
                if (seen.has(k)) continue; seen.add(k);
                const typ = detectType(e.summary + ' ' + e.description); const nm = clean(e.summary.replace(code, '').replace(/\b(lec(?:ture)?|tut(?:orial)?|lab(?:oratory)?)\b/ig, ''));
                out.push({ day, start: st, end: et, code, name: nm, type: typ, venue: e.location, lecturer: '', group: '' });
            }
        }
        return out;
    }

    /* ═══ ICS export (weekly recurring) ═══ */
    function tzOffsetMs(ts, tz) {
        const s = new Date(ts).toLocaleString('sv-SE', { timeZone: tz, hour12: false }).replace(' ', 'T') + 'Z';
        return Date.parse(s) - Math.floor(ts / 1000) * 1000;
    }
    function localToUTC(dateStr, timeStr, tz) {
        const guess = Date.parse(`${dateStr}T${timeStr}:00Z`);
        return new Date(guess - tzOffsetMs(guess, tz));
    }
    const fmtUTC = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    function firstDateOnOrAfter(dateStr, day) {
        const d = new Date(dateStr + 'T00:00:00Z');
        const wd = ((d.getUTCDay() + 6) % 7) + 1;
        d.setUTCDate(d.getUTCDate() + ((day - wd + 7) % 7));
        return d.toISOString().slice(0, 10);
    }
    const escICS = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    function fold(l) { const o = []; while (l.length > 73) { o.push(l.slice(0, 73)); l = ' ' + l.slice(73); } o.push(l); return o.join('\r\n'); }
    function classesToICS(classes, { semesterStart, semesterEnd, tz = 'Asia/Kuala_Lumpur', name = 'MMU Timetable' } = {}) {
        const start = semesterStart || new Date().toISOString().slice(0, 10);
        const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FlazOfficial26//Study//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escICS(name)}`];
        classes.forEach((c, i) => {
            const date = firstDateOnOrAfter(start, c.day);
            const s = localToUTC(date, c.start, tz), e = localToUTC(date, c.end, tz);
            const ev = ['BEGIN:VEVENT', `UID:flaz-${c.id || i}-${date}@flazofficial`, `DTSTAMP:${fmtUTC(new Date())}`, `DTSTART:${fmtUTC(s)}`, `DTEND:${fmtUTC(e)}`];
            if (semesterEnd) ev.push(`RRULE:FREQ=WEEKLY;UNTIL=${semesterEnd.replace(/-/g, '')}T235959Z`); else ev.push('RRULE:FREQ=WEEKLY;COUNT=14');
            ev.push(`SUMMARY:${escICS((c.code + ' ' + (c.type || '')).trim() || c.name)}`);
            if (c.venue) ev.push(`LOCATION:${escICS(c.venue)}`);
            const desc = [c.name, c.lecturer && 'Lecturer: ' + c.lecturer, c.group && 'Group: ' + c.group].filter(Boolean).join('\n');
            if (desc) ev.push(`DESCRIPTION:${escICS(desc)}`);
            ev.push('END:VEVENT'); out.push(...ev);
        });
        out.push('END:VCALENDAR');
        return out.map(fold).join('\r\n');
    }

    return {
        DEFAULT_SCALE, normGrade, calcGPA, calcCGPA, requiredGPA, parseCSV, toCSV, rowsToSemesters,
        parseICS, icsLocal, icsToClasses, parseTimetableText, parseTimetableRows, parseTimetableHTML,
        DAY_NAMES, DAY_MAP, classesToICS, firstDateOnOrAfter, parseTimeRange,
    };
});
