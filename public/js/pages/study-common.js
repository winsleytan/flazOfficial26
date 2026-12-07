/* study-common.js — fetch wrapper, toasts, live (SSE) connection, helpers. Loaded on every Study page. */
(function () {
    'use strict';
    const handlers = {};
    const Study = {
        esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },

        async api(url, opts = {}) {
            const o = { credentials: 'same-origin', ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } };
            if (o.body && typeof o.body !== 'string') o.body = JSON.stringify(o.body);
            let r;
            try { r = await fetch(url, o); } catch { throw new Error('Network error — check your connection.'); }
            if (r.status === 401 && !url.includes('/stream')) { location.href = '/login'; throw new Error('Please log in.'); }
            const j = await r.json().catch(() => ({}));
            if (!r.ok) { const e = new Error(j.error || `Request failed (${r.status})`); e.code = j.code; e.status = r.status; throw e; }
            return j;
        },

        toast(msg, type = 'info') {
            const wrap = document.getElementById('toastWrap'); if (!wrap) return;
            const t = document.createElement('div'); t.className = 'st-toast ' + type; t.textContent = msg; wrap.appendChild(t);
            setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, type === 'error' ? 5000 : 3000);
        },

        /** Subscribe to server events: Study.on('tasks:changed', fn) */
        on(evt, fn) { (handlers[evt] ||= []).push(fn); if (es && !es._bound.has(evt)) bind(evt); },

        fmtDate(d) { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); },
        fmtDT(iso) { const [d, t] = String(iso).split('T'); return new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + (t ? ' · ' + t : ''); },
        debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; },
        modal(id, open) { document.getElementById(id)?.classList.toggle('open', open); },
        download(name, text, type = 'text/plain') {
            const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        },
        readFile(file, asBuffer) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('Could not read that file.')); asBuffer ? r.readAsArrayBuffer(file) : r.readAsText(file); }); },
    };

    let es;
    function pill(on, text) { const p = document.getElementById('livePill'); if (!p) return; p.classList.toggle('on', on); p.querySelector('span').textContent = text; }
    function bind(evt) { es._bound.add(evt); es.addEventListener(evt, e => { let d = {}; try { d = JSON.parse(e.data); } catch {} (handlers[evt] || []).forEach(fn => fn(d)); }); }
    function connect() {
        if (!window.EventSource) { pill(false, 'Live updates unavailable'); return; }
        es = new EventSource('/api/study/stream'); es._bound = new Set();
        es.onopen = () => pill(true, 'Live');
        es.onerror = () => pill(false, 'Reconnecting…');
        es.addEventListener('hello', e => { try { Study.offset = JSON.parse(e.data).serverNow - Date.now(); } catch {} });
        Object.keys(handlers).forEach(bind);
        (handlers.__open || []).forEach(fn => fn());
    }
    Study.offset = 0;
    document.addEventListener('DOMContentLoaded', () => {
        connect();
        Study.api('/api/study/calendar/overview').then(o => { const n = document.getElementById('navPending'); if (n && o.pending) { n.textContent = o.pending; n.style.display = ''; } }).catch(() => {});
        Study.on('detected:changed', () => Study.api('/api/study/calendar/overview').then(o => { const n = document.getElementById('navPending'); if (n) { n.textContent = o.pending; n.style.display = o.pending ? '' : 'none'; } }).catch(() => {}));
    });
    window.Study = Study;
})();
