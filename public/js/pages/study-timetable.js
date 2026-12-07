/* study-timetable.js — import (ICS / CSV / pasted CLiC page), editable preview, weekly grid, export */
(function () {
    'use strict';
    const S = window.Study, P = window.StudyParsers, $ = id => document.getElementById(id);
    let classes = [], semester = { name: '', start: '', end: '' }, tz = 'Asia/Kuala_Lumpur', draft = [], lastHTML = null, lastHTMLText = '';
    const PX = 52;

    const hue = key => { let h = 0; for (const c of String(key || 'x')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
    const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

    /* ── Weekly grid ── */
    function renderGrid() {
        const el = $('ttGrid');
        if (!classes.length) { el.innerHTML = '<div class="st-empty"><i class="fa-regular fa-calendar"></i>No timetable yet — import one on the left.</div>'; return; }
        const lo = Math.min(8, Math.floor(Math.min(...classes.map(c => mins(c.start))) / 60)), hi = Math.max(18, Math.ceil(Math.max(...classes.map(c => mins(c.end))) / 60));
        const H = (hi - lo) * PX;
        const todayWd = P.DAY_MAP[new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: tz }).toLowerCase()];
        let h = '<div class="tt-grid"><div class="tt-head"></div>' + [1, 2, 3, 4, 5, 6, 7].map(d => `<div class="tt-head ${d === todayWd ? 'today' : ''}">${P.DAY_NAMES[d]}</div>`).join('');
        h += `<div class="tt-times" style="height:${H}px">${Array.from({ length: hi - lo }, (_, i) => `<span style="top:${i * PX}px">${String(lo + i).padStart(2, '0')}:00</span>`).join('')}</div>`;
        for (let d = 1; d <= 7; d++) {
            h += `<div class="tt-col ${d === todayWd ? 'today' : ''}" style="height:${H}px;background-size:100% ${PX}px">`;
            for (const c of classes.filter(x => x.day === d)) {
                const top = (mins(c.start) - lo * 60) / 60 * PX, ht = Math.max(26, (mins(c.end) - mins(c.start)) / 60 * PX - 2), hu = hue(c.code || c.name);
                h += `<div class="tt-block" style="top:${top}px;height:${ht}px;background:hsl(${hu} 70% 55% / .18);border-color:hsl(${hu} 70% 60% / .55)" title="${S.esc([c.code, c.name, c.type, c.venue, c.lecturer].filter(Boolean).join(' · '))}">
                    <b>${S.esc(c.code || c.name || 'Class')}</b>${S.esc(c.type)}${c.venue ? '<br>' + S.esc(c.venue) : ''}<br><span class="st-faint">${c.start}–${c.end}</span></div>`;
            }
            h += '</div>';
        }
        el.innerHTML = h + '</div>';
    }

    /* ── Draft / preview editor ── */
    function rowHtml(c, i) {
        return `<tr data-i="${i}">
            <td><select class="st-select" data-f="day">${[1, 2, 3, 4, 5, 6, 7].map(d => `<option value="${d}" ${c.day == d ? 'selected' : ''}>${P.DAY_NAMES[d]}</option>`).join('')}</select></td>
            <td><input class="st-input" data-f="start" type="time" value="${c.start || ''}"></td><td><input class="st-input" data-f="end" type="time" value="${c.end || ''}"></td>
            <td><input class="st-input" data-f="code" value="${S.esc(c.code)}" maxlength="12" style="width:92px"></td><td><input class="st-input" data-f="name" value="${S.esc(c.name)}" maxlength="100"></td>
            <td><input class="st-input" data-f="type" value="${S.esc(c.type)}" maxlength="20" style="width:84px"></td><td><input class="st-input" data-f="venue" value="${S.esc(c.venue)}" maxlength="60" style="width:110px"></td>
            <td><input class="st-input" data-f="lecturer" value="${S.esc(c.lecturer)}" maxlength="60" style="width:110px"></td>
            <td><button class="st-btn sm icon" data-a="x" aria-label="Remove row"><i class="fa-solid fa-xmark"></i></button></td></tr>`;
    }
    function showDraft(list, note, kind = 'info') {
        draft = list; $('previewWrap').style.display = '';
        $('previewBody').innerHTML = draft.map(rowHtml).join('');
        const n = $('parseNote'); n.className = 'st-banner ' + kind; n.innerHTML = `<i class="fa-solid fa-circle-info"></i><div>${note}</div>`;
    }
    $('previewBody').addEventListener('input', e => { const f = e.target.dataset.f; if (f) draft[+e.target.closest('tr').dataset.i][f] = f === 'code' ? e.target.value.toUpperCase() : f === 'day' ? +e.target.value : e.target.value; });
    $('previewBody').addEventListener('click', e => { if (e.target.closest('[data-a=x]')) { draft.splice(+e.target.closest('tr').dataset.i, 1); showDraft(draft, `${draft.length} classes in the preview.`); } });
    const blank = () => ({ day: 1, start: '08:00', end: '10:00', code: '', name: '', type: '', venue: '', lecturer: '', group: '' });
    $('btnAddRow').onclick = () => showDraft([...draft, blank()], `${draft.length + 1} classes in the preview.`);
    $('btnManual').onclick = () => showDraft([...draft, blank()], 'Fill in your classes, then save.');
    $('btnCancel').onclick = () => { draft = []; $('previewWrap').style.display = 'none'; };
    $('btnEdit').onclick = () => { showDraft(classes.map(c => ({ ...c })), 'Editing your saved classes. Save when done.'); $('importCard').scrollIntoView({ behavior: 'smooth' }); };

    $('btnSave').onclick = async function () {
        if (!draft.length) { S.toast('Nothing to save.', 'error'); return; }
        if (classes.length && !confirm('Replace your current timetable with this one?')) return;
        this.disabled = true;
        try { const r = await S.api('/api/study/timetable', { method: 'PUT', body: { classes: draft, semester } }); classes = r.classes; draft = []; $('previewWrap').style.display = 'none'; renderGrid(); S.toast('Timetable saved', 'success'); }
        catch (e) { S.toast(e.message, 'error'); }
        this.disabled = false;
    };

    /* ── Import sources ── */
    document.querySelectorAll('#impTabs button').forEach(b => b.onclick = () => {
        document.querySelectorAll('#impTabs button').forEach(x => x.classList.toggle('active', x === b));
        $('impFile').style.display = b.dataset.t === 'file' ? '' : 'none'; $('impPaste').style.display = b.dataset.t === 'paste' ? '' : 'none'; $('impManual').style.display = b.dataset.t === 'manual' ? '' : 'none';
    });
    function report(res, from) {
        if (!res || !res.classes.length) { showDraft([], `Couldn't find any classes in ${from}. Try the CSV template instead, or add rows manually.`, 'warn'); return; }
        const w = res.warnings && res.warnings.length ? ` ${res.warnings.length} line(s) were skipped.` : '';
        showDraft(res.classes, `Found <b>${res.classes.length}</b> classes in ${from}.${w} <b>Please check them</b> — the reader makes educated guesses.`, w ? 'warn' : 'info');
    }
    async function handleFile(file) {
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) { S.toast('That file is too large.', 'error'); return; }
        try {
            const text = await S.readFile(file);
            if (/\.ics$/i.test(file.name) || /BEGIN:VCALENDAR/.test(text)) report({ classes: P.icsToClasses(P.parseICS(text), tz), warnings: [] }, 'your calendar file');
            else { const rows = P.parseCSV(text); report(P.parseTimetableRows(rows) || P.parseTimetableText(text), 'your file'); }
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('ttFile').onchange = e => { handleFile(e.target.files[0]); e.target.value = ''; };
    const dz = $('dropZone');
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', e => handleFile(e.dataTransfer.files[0]));
    $('lnkTemplate').onclick = e => { e.preventDefault(); S.download('timetable-template.csv', P.toCSV([['Day', 'Start', 'End', 'Code', 'Name', 'Type', 'Venue', 'Lecturer', 'Group'], ['Mon', '08:00', '10:00', 'TCP1101', 'Programming Fundamentals', 'Lecture', 'CQAR2001', 'Dr. Tan', 'TC1L'], ['Wed', '14:00', '16:00', 'TCP1101', 'Programming Fundamentals', 'Tutorial', 'CNMX1002', 'Dr. Tan', 'TT3L']]), 'text/csv'); };

    $('pasteBox').addEventListener('paste', e => { const h = e.clipboardData && e.clipboardData.getData('text/html'); lastHTML = h || null; setTimeout(() => { lastHTMLText = $('pasteBox').value; }, 0); });
    $('btnDetect').onclick = () => {
        const text = $('pasteBox').value.trim(); if (text.length < 10) { S.toast('Paste your timetable first.', 'error'); return; }
        const useHTML = lastHTML && $('pasteBox').value === lastHTMLText;
        let res = useHTML ? P.parseTimetableHTML(lastHTML) : null;
        if (!res || !res.classes.length) res = P.parseTimetableText(text);
        report(res, 'what you pasted');
    };

    /* ── Semester + export ── */
    $('btnSaveSem').onclick = async () => {
        semester = { name: $('semName').value.trim(), start: $('semStart').value, end: $('semEnd').value };
        if (!classes.length) { S.toast('Dates noted — save a timetable to store them.'); return; }
        try { await S.api('/api/study/timetable', { method: 'PUT', body: { classes, semester } }); S.toast('Semester saved', 'success'); } catch (e) { S.toast(e.message, 'error'); }
    };
    $('btnIcs').onclick = () => { if (!classes.length) { S.toast('Save a timetable first.', 'error'); return; } S.download('mmu-timetable.ics', P.classesToICS(classes, { semesterStart: $('semStart').value || undefined, semesterEnd: $('semEnd').value || undefined, tz, name: $('semName').value || 'MMU Timetable' }), 'text/calendar'); };
    $('btnPush').onclick = async function () {
        if (!classes.length) { S.toast('Save a timetable first.', 'error'); return; }
        if (!$('semStart').value || !$('semEnd').value) { S.toast('Set the first and last day of classes first.', 'error'); return; }
        this.disabled = true;
        try {
            await S.api('/api/study/timetable', { method: 'PUT', body: { classes, semester: { name: $('semName').value, start: $('semStart').value, end: $('semEnd').value } } });
            const r = await S.api('/api/study/timetable/push-google', { method: 'POST', body: {} });
            S.toast(`Google Calendar: ${r.created} added${r.skipped ? `, ${r.skipped} already there` : ''}${r.failed ? `, ${r.failed} failed` : ''}`, r.failed ? 'error' : 'success');
        } catch (e) { S.toast(e.message, 'error'); if (e.code === 'no_google') setTimeout(() => location.href = '/study/connections', 1600); }
        this.disabled = false;
    };

    (async function init() {
        try {
            const d = await S.api('/api/study/timetable');
            classes = d.classes; semester = d.semester; tz = d.tz;
            $('semName').value = semester.name || ''; $('semStart').value = semester.start || ''; $('semEnd').value = semester.end || '';
            renderGrid();
            if (classes.length) document.querySelector('#importCard').querySelector('h3').insertAdjacentHTML('afterend', '<p class="st-small st-dim" style="margin:-6px 0 12px">Replace your timetable any time — importing shows a preview first.</p>');
        } catch (e) { S.toast(e.message, 'error'); }
        if (window.matchMedia('(max-width:960px)').matches) $('ttMain').style.gridTemplateColumns = '1fr';
    })();
})();
