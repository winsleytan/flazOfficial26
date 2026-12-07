/* study-cgpa.js — semester/course editor, CSV/XLSX import, autosave, target planner */
(function () {
    'use strict';
    const S = window.Study, P = window.StudyParsers, $ = id => document.getElementById(id);
    let semesters = [], scale = { ...P.DEFAULT_SCALE }, target = null, chart = null, loaded = false;
    const EXTRA = ['P', 'W'];

    const f2 = n => (n == null ? '—' : n.toFixed(2));
    const gradeOptions = cur => [...new Set([...Object.keys(scale), ...EXTRA, ...(cur && !(cur in scale) && !EXTRA.includes(cur) ? [cur] : [])])]
        .map(g => `<option value="${S.esc(g)}" ${g === cur ? 'selected' : ''}>${S.esc(g)}</option>`).join('');

    function courseRow(c, si, ci) {
        return `<tr data-ci="${ci}">
            <td class="c-code"><input class="st-input" data-f="code" value="${S.esc(c.code)}" placeholder="TCP1101" maxlength="20" aria-label="Course code"></td>
            <td><input class="st-input" data-f="name" value="${S.esc(c.name)}" placeholder="Course name" maxlength="100" aria-label="Course name"></td>
            <td class="c-cr"><input class="st-input" data-f="credits" type="number" min="0" max="12" step="1" value="${c.credits ?? ''}" aria-label="Credit hours"></td>
            <td class="c-gr"><select class="st-select" data-f="grade" aria-label="Grade"><option value="">—</option>${gradeOptions(c.grade)}</select></td>
            <td class="c-x"><button class="st-btn sm icon" data-a="xcourse" title="Remove course" aria-label="Remove course"><i class="fa-solid fa-xmark"></i></button></td></tr>`;
    }
    function renderSems() {
        if (!semesters.length) { $('semList').innerHTML = '<div class="st-card"><div class="st-empty"><i class="fa-solid fa-graduation-cap"></i>No semesters yet. Add one, or import a CSV / Excel file.</div></div>'; return; }
        $('semList').innerHTML = semesters.map((s, si) => `<section class="st-card sem" data-si="${si}">
            <div class="sem-head"><input class="st-input" data-f="sname" value="${S.esc(s.name)}" maxlength="60" aria-label="Semester name">
                <span class="st-chip blue" data-role="gpa"></span><span class="st-chip" data-role="cr"></span><span class="st-spacer"></span>
                <button class="st-btn sm danger" data-a="xsem"><i class="fa-solid fa-trash"></i> Remove</button></div>
            <table class="course-table"><thead><tr><th>Code</th><th>Course</th><th>Credits</th><th>Grade</th><th></th></tr></thead>
            <tbody>${s.courses.map((c, ci) => courseRow(c, si, ci)).join('')}</tbody></table>
            <button class="st-btn sm" data-a="addcourse" style="margin-top:8px"><i class="fa-solid fa-plus"></i> Add course</button></section>`).join('');
        refresh(false);
    }
    function renderScale() {
        $('scaleGrid').innerHTML = Object.entries(scale).map(([g, v]) => `<div><label>${S.esc(g)}</label><input class="st-input" data-g="${S.esc(g)}" type="number" step="0.01" min="0" max="4.5" value="${v}" aria-label="Points for ${S.esc(g)}"></div>`).join('');
    }

    /* Recompute everything without re-rendering inputs (keeps cursor focus). */
    function refresh(save = true) {
        const sum = P.calcCGPA(semesters, scale);
        $('cgpaVal').textContent = f2(sum.cgpa);
        $('cgpaSub').textContent = sum.cgpa == null ? 'Add your first semester' : `across ${semesters.length} semester${semesters.length > 1 ? 's' : ''}`;
        $('credChip').textContent = `${sum.credits} credit hours`;
        document.querySelectorAll('.sem').forEach((el, i) => {
            const r = sum.semesters[i]; if (!r) return;
            el.querySelector('[data-role=gpa]').textContent = 'GPA ' + f2(r.gpa);
            el.querySelector('[data-role=cr]').textContent = r.credits + ' cr';
        });
        drawChart(sum); planner(sum);
        if (save && loaded) queueSave();
    }
    function drawChart(sum) {
        if (!window.Chart) return;
        const labels = sum.semesters.map(s => s.name), a = sum.semesters.map(s => s.gpa), b = sum.semesters.map(s => s.cumulative);
        if (chart) { chart.data.labels = labels; chart.data.datasets[0].data = a; chart.data.datasets[1].data = b; chart.update('none'); return; }
        chart = new Chart($('trendChart'), {
            type: 'line', data: { labels, datasets: [
                { label: 'Semester GPA', data: a, borderColor: '#60a5fa', backgroundColor: '#60a5fa', tension: .3, pointRadius: 4 },
                { label: 'CGPA', data: b, borderColor: '#ff7a59', backgroundColor: '#ff7a59', tension: .3, pointRadius: 4, borderDash: [5, 4] }] },
            options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 4, ticks: { color: 'rgba(255,255,255,.5)' }, grid: { color: 'rgba(255,255,255,.07)' } }, x: { ticks: { color: 'rgba(255,255,255,.5)' }, grid: { display: false } } }, plugins: { legend: { labels: { color: 'rgba(255,255,255,.7)', boxWidth: 12 } } } },
        });
    }
    function planner(sum) {
        const t = parseFloat($('tgtCgpa').value), n = parseFloat($('tgtCredits').value), box = $('tgtResult');
        target = isFinite(t) ? t : null;
        if (!isFinite(t) || !(n > 0)) { box.className = 'st-banner info'; box.innerHTML = '<i class="fa-solid fa-circle-info"></i><div>Enter a target to see the GPA you\'d need.</div>'; return; }
        if (sum.credits === 0) { box.className = 'st-banner info'; box.innerHTML = '<i class="fa-solid fa-circle-info"></i><div>Add some results first.</div>'; return; }
        const need = P.requiredGPA(sum.points, sum.credits, n, t);
        if (need <= 0) { box.className = 'st-banner info'; box.innerHTML = '<i class="fa-solid fa-circle-check"></i><div>Already safe — even a GPA of 0 keeps you at or above ' + t.toFixed(2) + '.</div>'; }
        else if (need > 4) { box.className = 'st-banner bad'; box.innerHTML = `<i class="fa-solid fa-circle-xmark"></i><div>Needs a GPA of <b>${need.toFixed(2)}</b> — not possible in one semester. Spread it over more semesters or lower the target.</div>`; }
        else { box.className = 'st-banner ' + (need > 3.7 ? 'warn' : 'info'); box.innerHTML = `<i class="fa-solid fa-bullseye"></i><div>Score a GPA of <b>${need.toFixed(2)}</b> over ${n} credit hours to reach ${t.toFixed(2)}.</div>`; }
    }

    /* ── Edits ── */
    $('semList').addEventListener('input', e => {
        const f = e.target.dataset.f; if (!f) return;
        const si = +e.target.closest('.sem').dataset.si;
        if (f === 'sname') semesters[si].name = e.target.value;
        else { const ci = +e.target.closest('tr').dataset.ci, c = semesters[si].courses[ci]; c[f] = f === 'credits' ? (e.target.value === '' ? '' : Number(e.target.value)) : f === 'code' ? e.target.value.toUpperCase() : e.target.value; }
        refresh();
    });
    $('semList').addEventListener('click', e => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        const si = +b.closest('.sem').dataset.si, a = b.dataset.a;
        if (a === 'addcourse') semesters[si].courses.push({ code: '', name: '', credits: 3, grade: '', exclude: false });
        else if (a === 'xcourse') semesters[si].courses.splice(+b.closest('tr').dataset.ci, 1);
        else if (a === 'xsem') { if (!confirm(`Remove "${semesters[si].name}" and its courses?`)) return; semesters.splice(si, 1); }
        renderSems(); refresh();
    });
    $('btnAddSem').onclick = () => { semesters.push({ name: `Semester ${semesters.length + 1}`, courses: [{ code: '', name: '', credits: 3, grade: '', exclude: false }] }); renderSems(); refresh(); window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); };
    $('scaleGrid').addEventListener('input', e => { const g = e.target.dataset.g; if (!g) return; const v = parseFloat(e.target.value); if (isFinite(v)) { scale[g] = v; refresh(); } });
    $('btnResetScale').onclick = () => { scale = { ...P.DEFAULT_SCALE }; renderScale(); renderSems(); refresh(); };
    ['tgtCgpa', 'tgtCredits'].forEach(id => $(id).addEventListener('input', () => { planner(P.calcCGPA(semesters, scale)); queueSave(); }));

    /* ── Save ── */
    const doSave = async () => {
        $('saveState').className = 'save-state'; $('saveState').textContent = 'Saving…';
        try { await S.api('/api/study/cgpa', { method: 'PUT', body: { semesters, scale, target } }); $('saveState').className = 'save-state ok'; $('saveState').textContent = '✓ Saved'; }
        catch (e) { $('saveState').textContent = 'Not saved'; S.toast(e.message, 'error'); }
    };
    const queueSave = S.debounce(doSave, 800);

    /* ── Import / export ── */
    function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the Excel reader.')); document.head.appendChild(s); }); }
    $('fileIn').onchange = async e => {
        const file = e.target.files[0]; e.target.value = ''; if (!file) return;
        if (file.size > 3 * 1024 * 1024) { S.toast('File is too large.', 'error'); return; }
        try {
            let rows;
            if (/\.xlsx?$/i.test(file.name)) {
                if (!window.XLSX) await loadScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
                const wb = XLSX.read(await S.readFile(file, true), { type: 'array' });
                rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
            } else rows = P.parseCSV(await S.readFile(file));
            const imported = P.rowsToSemesters(rows);
            if (!imported.length) throw new Error('No courses found. Columns needed: semester, code, name, credits, grade.');
            if (semesters.length && !confirm(`Found ${imported.length} semester(s). Add them to your existing data?`)) return;
            semesters.push(...imported); renderSems(); refresh(); S.toast(`Imported ${imported.reduce((n, s) => n + s.courses.length, 0)} courses`, 'success');
        } catch (err) { S.toast(err.message, 'error'); }
    };
    $('btnTemplate').onclick = () => S.download('cgpa-template.csv', P.toCSV([['Semester', 'Code', 'Name', 'Credits', 'Grade'], ['Sem 1', 'TCP1101', 'Programming Fundamentals', 4, 'A'], ['Sem 1', 'MPU3123', 'Ethics', 2, 'B+']]), 'text/csv');
    $('btnExport').onclick = () => {
        const rows = [['Semester', 'Code', 'Name', 'Credits', 'Grade']];
        semesters.forEach(s => s.courses.forEach(c => rows.push([s.name, c.code, c.name, c.credits, c.grade])));
        S.download('my-cgpa.csv', P.toCSV(rows), 'text/csv');
    };

    (async function init() {
        try {
            const d = await S.api('/api/study/cgpa');
            semesters = d.semesters; scale = d.scale; if (d.target) $('tgtCgpa').value = d.target;
            renderScale(); renderSems(); refresh(false); loaded = true;
        } catch (e) { S.toast(e.message, 'error'); }
        if (window.matchMedia('(max-width:960px)').matches) $('cgMain').style.gridTemplateColumns = '1fr';
    })();
})();
