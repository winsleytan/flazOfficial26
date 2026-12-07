/* study-calendar.js — review queue for events detected from Outlook / eBwise / pasted text */
(function () {
    'use strict';
    const S = window.Study, $ = id => document.getElementById(id);
    let tab = 'pending', items = [], ov = null;
    const TYPE_ICON = { class: 'chalkboard-user', replacement: 'rotate', test: 'pen', quiz: 'circle-question', exam: 'file-pen', assignment: 'file-arrow-up', consultation: 'comments', presentation: 'display', other: 'calendar' };
    const SRC_LABEL = { outlook: 'Outlook', ebwise: 'eBwise', paste: 'Pasted' };

    async function loadOverview() {
        ov = await S.api('/api/study/calendar/overview');
        const s = ov.sources;
        const card = (icon, name, ok, extra, link) => `<div class="st-card src"><div class="name"><i class="${icon}"></i> ${name}
            <span class="st-chip ${ok ? 'green' : 'warn'}" style="margin-left:auto">${ok ? 'connected' : 'not connected'}</span></div>
            <div class="st-small st-dim">${extra}</div>${ok ? '' : `<a class="st-btn sm" href="/study/connections" style="align-self:flex-start;margin-top:4px">${link}</a>`}</div>`;
        $('srcGrid').innerHTML =
            card('fa-brands fa-microsoft', 'Outlook', s.outlook.connected, s.outlook.needsReauth ? 'Sign-in expired — reconnect to resume.' : 'Reads new lecturer emails (read-only).', 'Connect Outlook') +
            card('fa-solid fa-graduation-cap', 'eBwise', s.ebwise.connected, 'Imports deadlines, quizzes and sessions from your eBwise calendar link.', 'Add eBwise link') +
            card('fa-brands fa-google', 'Google Calendar', s.google.connected, s.google.connected ? S.esc(s.google.account) : 'Where approved events are created.', 'Connect Google');
        $('calBanner').innerHTML = !s.google.connected ? '<div class="st-banner warn"><i class="fa-solid fa-triangle-exclamation"></i><div>Connect Google Calendar to be able to add events. You can still review detected events meanwhile.</div></div>'
            : (s.outlook.needsReauth || s.google.needsReauth) ? '<div class="st-banner bad"><i class="fa-solid fa-key"></i><div>A connection expired. <a href="/study/connections" style="text-decoration:underline">Reconnect it</a> — you only need to sign in once, then it renews itself.</div></div>' : '';
        $('optAuto').checked = ov.settings.autoScan; $('optApprove').checked = ov.settings.autoApprove;
        $('optConf').value = Math.round(ov.settings.minConfidence * 100); $('confVal').textContent = $('optConf').value + '%';
        const ago = d => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';
        $('lastOut').textContent = ago(ov.settings.lastOutlookScan); $('lastEb').textContent = ago(ov.settings.lastEbwiseScan);
        $('pendCount').textContent = ov.pending ? `(${ov.pending})` : '';
    }

    async function loadItems() {
        const r = await S.api('/api/study/calendar/detected?status=' + tab);
        items = r.items; renderItems();
    }
    function renderItems() {
        $('btnApproveAll').style.display = tab === 'pending' && items.length > 1 ? '' : 'none';
        if (!items.length) {
            $('evtList').innerHTML = `<div class="st-empty"><i class="fa-regular fa-calendar-check"></i>${tab === 'pending' ? 'Nothing to review. New announcements show up here after a scan.' : 'No history yet.'}</div>`; return;
        }
        $('evtList').innerHTML = items.map(e => {
            const cancel = e.action === 'cancel';
            const [d, t] = e.start.split('T'), et = e.end ? e.end.split('T')[1] : '';
            const head = `<div class="e-title"><i class="fa-solid fa-${TYPE_ICON[e.type] || 'calendar'}" style="color:var(--st-blue-soft)"></i>${S.esc(e.title)}
                ${cancel ? '<span class="st-chip bad">cancellation</span>' : e.action === 'reschedule' ? '<span class="st-chip warn">rescheduled</span>' : ''}
                <span class="st-chip">${e.type}</span>
                <span class="conf" title="Confidence ${Math.round(e.confidence * 100)}%"><i style="width:${Math.round(e.confidence * 100)}%"></i></span></div>`;
            const src = `<div class="e-src"><b>${SRC_LABEL[e.source?.type] || 'Source'}</b>${e.source?.label ? ' · ' + S.esc(e.source.label) : ''}${e.source?.from ? ' · ' + S.esc(e.source.from) : ''}${e.evidence ? '<br>“' + S.esc(e.evidence.slice(0, 160)) + (e.evidence.length > 160 ? '…' : '') + '”' : ''}${e.note ? '<br><i>' + S.esc(e.note) + '</i>' : ''}</div>`;
            if (tab === 'history') return `<div class="evt${cancel ? ' cancel' : ''}" style="grid-template-columns:1fr auto">${head}<div><span class="st-chip ${e.status === 'approved' ? 'green' : ''}">${e.status}</span>${e.htmlLink ? ` <a class="st-btn sm" href="${S.esc(e.htmlLink)}" target="_blank" rel="noopener">Open</a>` : ''}</div><div class="st-small st-dim" style="grid-column:1/-1">${S.fmtDT(e.start)}${e.location ? ' · ' + S.esc(e.location) : ''}</div></div>`;
            return `<div class="evt${cancel ? ' cancel' : ''}" data-id="${e._id}"><div>${head}
                <div class="e-edit">
                    <input class="st-input" data-f="title" value="${S.esc(e.title)}" aria-label="Title">
                    <input class="st-input" data-f="date" type="date" value="${d}" aria-label="Date">
                    <input class="st-input" data-f="start" type="time" value="${t}" aria-label="Start">
                    <input class="st-input" data-f="end" type="time" value="${et}" aria-label="End">
                    <input class="st-input" data-f="location" value="${S.esc(e.location || '')}" placeholder="Location" style="grid-column:1/-1" aria-label="Location">
                </div>${src}</div>
                <div class="e-act"><button class="st-btn good" data-a="approve"><i class="fa-solid fa-${cancel ? 'trash' : 'plus'}"></i> ${cancel ? 'Remove event' : 'Add to calendar'}</button><button class="st-btn sm" data-a="dismiss">Dismiss</button></div></div>`;
        }).join('');
    }

    async function saveEdits(card) {
        const id = card.dataset.id, g = f => card.querySelector(`[data-f="${f}"]`).value;
        const start = g('date') && g('start') ? `${g('date')}T${g('start')}` : null;
        const end = g('date') && g('end') ? `${g('date')}T${g('end')}` : '';
        await S.api(`/api/study/calendar/detected/${id}`, { method: 'PATCH', body: { title: g('title'), location: g('location'), ...(start ? { start } : {}), end } });
    }
    $('evtList').addEventListener('click', async e => {
        const b = e.target.closest('[data-a]'); if (!b) return;
        const card = b.closest('.evt'), id = card.dataset.id; b.disabled = true;
        try {
            if (b.dataset.a === 'approve') { await saveEdits(card); await S.api(`/api/study/calendar/detected/${id}/approve`, { method: 'POST' }); S.toast('Added to Google Calendar', 'success'); }
            else await S.api(`/api/study/calendar/detected/${id}/dismiss`, { method: 'POST' });
            card.remove(); items = items.filter(x => x._id !== id); renderItems(); loadOverview();
        } catch (err) { b.disabled = false; S.toast(err.message, 'error'); if (err.code === 'no_google') setTimeout(() => location.href = '/study/connections', 1500); }
    });
    $('evtList').addEventListener('change', e => { if (e.target.dataset.f) saveEdits(e.target.closest('.evt')).catch(err => S.toast(err.message, 'error')); });

    $('calTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.t; document.querySelectorAll('#calTabs button').forEach(x => x.classList.toggle('active', x === b)); loadItems(); };
    $('btnApproveAll').onclick = async function () {
        if (!confirm(`Add all ${items.length} events to Google Calendar?`)) return;
        this.disabled = true;
        try { const r = await S.api('/api/study/calendar/approve-all', { method: 'POST', body: {} }); S.toast(`Added ${r.approved}${r.failed ? `, ${r.failed} failed` : ''}`, r.failed ? 'error' : 'success'); } catch (e) { S.toast(e.message, 'error'); }
        this.disabled = false; loadItems(); loadOverview();
    };
    $('btnScan').onclick = async function () {
        this.disabled = true; const i = this.querySelector('i'); i.className = 'fa-solid fa-rotate fa-spin';
        try {
            const r = (await S.api('/api/study/calendar/scan', { method: 'POST', body: {} })).result;
            const bits = Object.entries(r).map(([k, v]) => v.error ? `${k}: ${v.error}` : v.skipped ? '' : `${k}: ${v.detected} new`).filter(Boolean);
            S.toast(bits.join(' · ') || 'Nothing connected to scan yet.', Object.values(r).some(v => v.error) ? 'error' : 'success');
        } catch (e) { S.toast(e.message, 'error'); }
        this.disabled = false; i.className = 'fa-solid fa-magnifying-glass'; loadItems(); loadOverview();
    };
    $('btnParse').onclick = async function () {
        const text = $('pasteText').value.trim(); if (text.length < 15) { S.toast('Paste the whole announcement first.', 'error'); return; }
        this.disabled = true; this.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Reading…';
        try {
            const r = await S.api('/api/study/calendar/parse', { method: 'POST', body: { text, source: $('pasteSource').value } });
            S.toast(r.found ? `Found ${r.found} event${r.found > 1 ? 's' : ''}${r.added < r.found ? ' (some already listed)' : ''}` : 'No dated event found in that text.', r.found ? 'success' : 'info');
            if (r.found) { $('pasteText').value = ''; tab = 'pending'; document.querySelectorAll('#calTabs button').forEach(x => x.classList.toggle('active', x.dataset.t === 'pending')); }
        } catch (e) { S.toast(e.message, 'error'); }
        this.disabled = false; this.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> Detect events'; loadItems(); loadOverview();
    };
    const saveSettings = S.debounce(() => S.api('/api/study/calendar/settings', { method: 'POST', body: { autoScan: $('optAuto').checked, autoApprove: $('optApprove').checked, minConfidence: $('optConf').value / 100 } }).then(() => S.toast('Saved')).catch(e => S.toast(e.message, 'error')), 400);
    ['optAuto', 'optApprove', 'optConf'].forEach(id => $(id).addEventListener('input', () => { $('confVal').textContent = $('optConf').value + '%'; saveSettings(); }));

    S.on('detected:changed', () => { loadItems(); });
    S.on('connections:changed', loadOverview);
    loadOverview().catch(e => S.toast(e.message, 'error')); loadItems().catch(e => S.toast(e.message, 'error'));
    if (window.matchMedia('(max-width:960px)').matches) $('calMain').style.gridTemplateColumns = '1fr';
})();
