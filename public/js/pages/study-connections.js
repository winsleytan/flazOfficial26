/* study-connections.js — OAuth links (Google, Microsoft), ClickUp token, eBwise calendar link, MMU profile */
(function () {
    'use strict';
    const S = window.Study, $ = id => document.getElementById(id);
    let data = null;
    const conn = p => data.connections.find(c => c.provider === p);
    const feat = (c, f) => c && c.features.includes(f);
    const status = c => !c ? '<span class="st-chip">not connected</span>' : c.needsReauth ? '<span class="st-chip bad">sign-in expired</span>' : '<span class="st-chip green">connected</span>';

    function card(cls, icon, name, c, inner, actions) {
        return `<section class="st-card conn"><div class="conn-top"><div class="conn-logo ${cls}"><i class="${icon}"></i></div>
            <div style="min-width:0"><div style="font-weight:700">${name}</div><div class="st-small st-dim" style="overflow:hidden;text-overflow:ellipsis">${c ? S.esc(c.accountLabel) : 'Not linked'}</div></div>
            <span class="st-spacer"></span>${status(c)}</div>${inner}<div class="actions">${actions}</div></section>`;
    }
    const oauthBtn = (p, features, label, cls = 'primary') => `<a class="st-btn ${cls}" href="/api/study/oauth/${p}/start?features=${features}"><i class="fa-solid fa-link"></i> ${label}</a>`;
    const discBtn = p => `<button class="st-btn danger sm" data-disc="${p}"><i class="fa-solid fa-link-slash"></i> Disconnect</button>`;

    function render() {
        const g = conn('google'), m = conn('microsoft'), cu = conn('clickup'), eb = conn('ebwise'), pr = data.profile;
        let h = '';

        // MMU profile
        h += `<section class="st-card conn"><div class="conn-top"><div class="conn-logo mmu"><i class="fa-solid fa-id-card"></i></div>
            <div><div style="font-weight:700">MMU profile</div><div class="st-small st-dim">${pr.mmuVerified ? 'Verified via ' + S.esc(pr.mmuEmail) : 'Sign in to Outlook with your MMU account to verify'}</div></div>
            <span class="st-spacer"></span>${pr.mmuVerified ? '<span class="st-chip green"><i class="fa-solid fa-circle-check"></i> MMU verified</span>' : '<span class="st-chip">unverified</span>'}</div>
            <div class="settings-grid"><div><label class="st-label" for="pfId">Student ID</label><input class="st-input" id="pfId" maxlength="16" value="${S.esc(pr.studentId)}" placeholder="1211234567"></div>
            <div><label class="st-label" for="pfFac">Faculty</label><input class="st-input" id="pfFac" maxlength="60" value="${S.esc(pr.faculty)}" placeholder="FCI"></div>
            <div><label class="st-label" for="pfCampus">Campus</label><select class="st-select" id="pfCampus">${['', 'Cyberjaya', 'Melaka'].map(c => `<option ${c === pr.campus ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
            <div><label class="st-label" for="pfTz">Timezone</label><input class="st-input" id="pfTz" value="${S.esc(pr.timezone)}"></div></div>
            <div class="actions"><button class="st-btn primary" id="btnProfile"><i class="fa-solid fa-floppy-disk"></i> Save profile</button></div></section>`;

        // Outlook
        const msOff = !data.configured.microsoft;
        h += card('ms', 'fa-brands fa-microsoft', 'Outlook · Microsoft To Do', m,
            `<p>Reads lecturer emails (read-only) to find class changes, tests and deadlines. Optionally syncs Microsoft To Do.</p>
             ${m ? `<div class="st-row">${feat(m, 'mail') ? '<span class="st-chip blue">Mail · read-only</span>' : ''}${feat(m, 'todo') ? '<span class="st-chip blue">To Do</span>' : ''}</div>` : ''}
             ${m && m.lastSyncError ? `<div class="st-small" style="color:#fca5a5">${S.esc(m.lastSyncError)}</div>` : ''}
             ${msOff ? '<div class="st-small st-faint">Not set up on this server yet (admin: see README).</div>' : '<div class="st-small st-faint">If MMU blocks third-party apps you\'ll see an "admin approval required" page — that needs MMU IT; use the eBwise link meanwhile.</div>'}`,
            msOff ? '' : (!m || m.needsReauth ? oauthBtn('microsoft', 'mail', m ? 'Reconnect' : 'Connect Outlook') : (feat(m, 'todo') ? '' : oauthBtn('microsoft', 'todo', 'Add To Do tasks', '')) + discBtn('microsoft')));

        // Google
        const gOff = !data.configured.google;
        const miss = g && !g.needsReauth && (!feat(g, 'calendar') || !feat(g, 'tasks'));
        h += card('google', 'fa-brands fa-google', 'Google Calendar · Tasks', g,
            `<p>Calendar is where approved events and your timetable are created. Tasks syncs both ways with your Pomodoro list.</p>
             ${g ? `<div class="st-row">${feat(g, 'calendar') ? '<span class="st-chip blue">Calendar</span>' : '<span class="st-chip warn">Calendar missing</span>'}${feat(g, 'tasks') ? '<span class="st-chip blue">Tasks</span>' : '<span class="st-chip warn">Tasks missing</span>'}</div>` : ''}
             ${miss ? '<div class="st-small" style="color:#fde68a">Some permissions were unticked on Google\'s screen. Reconnect and keep them ticked.</div>' : ''}
             ${gOff ? '<div class="st-small st-faint">Not set up on this server yet (admin: see README).</div>' : ''}`,
            gOff ? '' : (!g || g.needsReauth || miss ? oauthBtn('google', 'calendar,tasks', g ? 'Reconnect' : 'Connect Google') : '') + (g ? discBtn('google') : ''));

        // ClickUp
        h += card('cu', 'fa-solid fa-circle-check', 'ClickUp', cu,
            cu ? '<p>Tasks assigned to you are imported live. Completing one here completes it in ClickUp.</p>' :
            `<ol class="steps"><li>In ClickUp: avatar → <b>Settings</b> → <b>Apps</b> → <b>API Token</b> → Generate.</li><li>Paste the token (starts with <code>pk_</code>).</li></ol>
             <input class="st-input" id="cuToken" type="password" placeholder="pk_…" autocomplete="off" aria-label="ClickUp token">`,
            cu ? discBtn('clickup') : '<button class="st-btn primary" id="btnCu"><i class="fa-solid fa-link"></i> Connect ClickUp</button>');

        // eBwise
        h += card('eb', 'fa-solid fa-graduation-cap', 'eBwise calendar', eb,
            eb ? '<p>Deadlines, quizzes and sessions from your eBwise calendar are scanned automatically. No login needed — the link carries its own key.</p>' :
            `<ol class="steps"><li>eBwise → <b>Calendar</b> → <b>Import or export calendars</b> → <b>Export calendar</b>.</li><li>Choose <i>All courses</i> + <i>Recent and next 60 days</i>, then <b>Get calendar URL</b>.</li><li>Paste it here (must be https and on mmu.edu.my).</li></ol>
             <input class="st-input" id="ebUrl" placeholder="https://ebwise.mmu.edu.my/calendar/export_execute.php?…" autocomplete="off" aria-label="eBwise calendar link">`,
            eb ? discBtn('ebwise') : '<button class="st-btn primary" id="btnEb"><i class="fa-solid fa-link"></i> Save link</button>');

        // WhatsApp
        h += `<section class="st-card conn"><div class="conn-top"><div class="conn-logo wa"><i class="fa-brands fa-whatsapp"></i></div><div><div style="font-weight:700">WhatsApp</div><div class="st-small st-dim">Paste-in only</div></div></div>
            <p>WhatsApp has no safe way for a website to read your chats, so there's nothing to connect. Copy a lecturer's message and paste it into <b>Calendar Sync</b> — the same AI reads it and creates a pending event.</p>
            <div class="actions"><a class="st-btn" href="/study/calendar"><i class="fa-solid fa-paste"></i> Open Calendar Sync</a></div></section>`;
        $('connGrid').innerHTML = h;

        $('btnProfile').onclick = saveProfile;
        if ($('btnCu')) $('btnCu').onclick = connectClickUp;
        if ($('btnEb')) $('btnEb').onclick = connectEbwise;
        document.querySelectorAll('[data-disc]').forEach(b => b.onclick = () => disconnect(b.dataset.disc));

        const bad = data.connections.filter(c => c.needsReauth);
        $('connBanner').innerHTML = bad.length ? `<div class="st-banner bad"><i class="fa-solid fa-key"></i><div>${bad.map(c => c.provider).join(', ')} need${bad.length === 1 ? 's' : ''} you to sign in again. This only happens when the permission expires or is revoked.</div></div>` : '';
    }

    async function load() { data = await S.api('/api/study/connections'); render(); }
    async function saveProfile() {
        try { await S.api('/api/study/profile', { method: 'POST', body: { studentId: $('pfId').value, faculty: $('pfFac').value, campus: $('pfCampus').value, timezone: $('pfTz').value } }); S.toast('Profile saved', 'success'); } catch (e) { S.toast(e.message, 'error'); }
    }
    async function connectClickUp() {
        const b = $('btnCu'); b.disabled = true;
        try { await S.api('/api/study/connect/clickup', { method: 'POST', body: { token: $('cuToken').value } }); S.toast('ClickUp connected — importing tasks…', 'success'); await load(); } catch (e) { S.toast(e.message, 'error'); b.disabled = false; }
    }
    async function connectEbwise() {
        const b = $('btnEb'); b.disabled = true; b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Checking…';
        try { await S.api('/api/study/connect/ebwise', { method: 'POST', body: { icalUrl: $('ebUrl').value } }); S.toast('eBwise calendar linked', 'success'); await load(); } catch (e) { S.toast(e.message, 'error'); b.disabled = false; b.innerHTML = '<i class="fa-solid fa-link"></i> Save link'; }
    }
    async function disconnect(p) {
        const tasks = ['google', 'microsoft', 'clickup'].includes(p);
        if (!confirm(`Disconnect ${p}?`)) return;
        const purge = tasks && confirm('Also remove the tasks imported from it? (OK = remove, Cancel = keep them)');
        try { await S.api('/api/study/disconnect/' + p, { method: 'POST', body: { purge } }); S.toast('Disconnected'); await load(); } catch (e) { S.toast(e.message, 'error'); }
    }
    $('btnDeleteAll').onclick = async () => {
        if (!confirm('This permanently deletes ALL your study data. Continue?')) return;
        try { await S.api('/api/study/delete-all', { method: 'POST', body: { confirm: $('delConfirm').value.trim() } }); S.toast('All study data deleted', 'success'); $('delConfirm').value = ''; await load(); } catch (e) { S.toast(e.message, 'error'); }
    };

    const q = new URLSearchParams(location.search);
    if (q.get('connected')) S.toast(`${q.get('connected')} connected 🎉`, 'success');
    if (q.get('error')) S.toast(q.get('error'), 'error');
    if (q.toString()) history.replaceState(null, '', location.pathname);
    S.on('connections:changed', () => load().catch(() => {}));
    load().catch(e => S.toast(e.message, 'error'));
})();
