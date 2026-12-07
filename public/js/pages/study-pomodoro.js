/* study-pomodoro.js — server-synced timer + task list with ClickUp / Google / Microsoft sync */
(function () {
    'use strict';
    const S = window.Study, $ = id => document.getElementById(id);
    const CIRC = 282.74;
    const LABEL = { focus: 'Focus', short: 'Short break', long: 'Long break' };
    let timer = null, settings = { focus: 25, short: 5, long: 15, longEvery: 4 }, tasks = [], providers = {}, filter = 'open';
    let completingSid = null, lastNotifiedSid = null, audioCtx = null;
    const now = () => Date.now() + S.offset;
    const dur = m => settings[m] * 60000;

    /* ── Timer maths ── */
    function remaining() {
        if (!timer) return 0;
        if (timer.status === 'running') return Math.max(0, timer.endsAt - now());
        if (timer.status === 'paused') return timer.remainingMs || 0;
        return dur(timer.mode);
    }
    const total = () => (timer.status !== 'idle' && timer.durationMin ? timer.durationMin * 60000 : dur(timer.mode));
    const mmss = ms => { const s = Math.ceil(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

    function render() {
        if (!timer) return;
        const rem = remaining(), tot = total();
        $('timeText').textContent = mmss(rem);
        $('ringFg').style.strokeDashoffset = (CIRC * (1 - Math.min(1, rem / tot))).toFixed(2);
        $('pomoCard').dataset.mode = timer.mode;
        document.querySelectorAll('#modeTabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === timer.mode));
        const go = $('btnGo');
        go.querySelector('span').textContent = timer.status === 'running' ? 'Pause' : timer.status === 'paused' ? 'Resume' : 'Start';
        go.querySelector('i').className = 'fa-solid ' + (timer.status === 'running' ? 'fa-pause' : 'fa-play');
        $('btnReset').disabled = timer.status === 'idle';
        const t = tasks.find(x => x._id === timer.taskId);
        $('taskLabel').textContent = t ? t.title : (timer.mode === 'focus' ? 'No task selected' : LABEL[timer.mode]);
        document.title = timer.status === 'running' ? `${mmss(rem)} · ${LABEL[timer.mode]}` : 'Pomodoro & Tasks | FlazOfficial26';
        const dots = $('cycleDots'), every = settings.longEvery, done = (timer.cycle || 0) % every;
        if (dots.children.length !== every) dots.innerHTML = '<i></i>'.repeat(every);
        [...dots.children].forEach((d, i) => d.classList.toggle('done', i < done));
    }

    function tick() {
        render();
        if (timer && timer.status === 'running' && remaining() <= 0 && completingSid !== timer.sessionId) {
            completingSid = timer.sessionId;
            const sid = timer.sessionId, mode = timer.mode;
            finishNotice(sid, mode);
            S.api('/api/study/timer/complete', { method: 'POST' }).then(r => { applyTimer(r.timer, true); if (r.stats) applyStats(r.stats); loadTasks(); }).catch(() => { completingSid = null; });
        }
    }

    function applyTimer(t, quiet) {
        const endedSid = timer && timer.sessionId;
        if (t.serverNow) S.offset = t.serverNow - Date.now();
        if (t.settings) { settings = t.settings; fillSettings(); }
        if (!quiet && t.completed && endedSid) finishNotice(endedSid, t.completedMode);
        timer = t; render();
    }

    /* ── Alerts ── */
    function finishNotice(sid, mode) {
        if (lastNotifiedSid === sid) return;
        lastNotifiedSid = sid;
        beep();
        const msg = mode === 'focus' ? 'Focus session done — take a break!' : 'Break over — ready to focus?';
        S.toast(msg, 'success');
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('FlazOfficial Study', { body: msg, icon: '/assets/flazLogo.svg' });
    }
    function beep() {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            [0, .22, .44].forEach(d => {
                const o = audioCtx.createOscillator(), g = audioCtx.createGain();
                o.frequency.value = 880; g.gain.setValueAtTime(.0001, audioCtx.currentTime + d);
                g.gain.exponentialRampToValueAtTime(.25, audioCtx.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, audioCtx.currentTime + d + .18);
                o.connect(g).connect(audioCtx.destination); o.start(audioCtx.currentTime + d); o.stop(audioCtx.currentTime + d + .2);
            });
        } catch { /* audio blocked */ }
    }

    /* ── Timer actions ── */
    async function act(action, extra = {}) {
        try { const r = await S.api('/api/study/timer', { method: 'POST', body: { action, ...extra } }); applyTimer(r.timer, true); }
        catch (e) { S.toast(e.message, 'error'); }
    }
    $('btnGo').onclick = () => {
        if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
        try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); } catch {}
        if (!timer) return;
        act(timer.status === 'running' ? 'pause' : timer.status === 'paused' ? 'resume' : 'start', timer.status === 'idle' ? { mode: timer.mode } : {});
    };
    $('btnReset').onclick = () => act('reset');
    $('btnSkip').onclick = () => act('skip');
    $('modeTabs').onclick = e => {
        const b = e.target.closest('button'); if (!b || b.dataset.mode === timer.mode) return;
        if (timer.status !== 'idle' && !confirm('Switch mode and discard the current session?')) return;
        act('mode', { mode: b.dataset.mode });
    };
    document.addEventListener('keydown', e => {
        if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); $('btnGo').click(); }
    });

    /* ── Stats + settings ── */
    function applyStats(s) {
        $('stToday').textContent = s.todayMinutes >= 60 ? `${Math.floor(s.todayMinutes / 60)}h ${s.todayMinutes % 60}m` : s.todayMinutes + 'm';
        $('stSessions').textContent = s.todaySessions; $('stStreak').textContent = s.streak;
        const max = Math.max(...s.week.map(d => d.minutes), 1);
        $('weekBars').innerHTML = s.week.map(d => `<div class="${d.minutes ? '' : 'zero'}" style="height:${Math.max(6, d.minutes / max * 100)}%" title="${S.esc(d.day)}: ${d.minutes} min"></div>`).join('');
    }
    function fillSettings() {
        $('setFocus').value = settings.focus; $('setShort').value = settings.short; $('setLong').value = settings.long; $('setEvery').value = settings.longEvery; $('setAuto').checked = !!settings.autoStart;
    }
    $('btnSaveSettings').onclick = async () => {
        try {
            const r = await S.api('/api/study/timer/settings', { method: 'POST', body: { focus: $('setFocus').value, short: $('setShort').value, long: $('setLong').value, longEvery: $('setEvery').value, autoStart: $('setAuto').checked } });
            settings = r.settings; S.toast('Settings saved', 'success'); render();
        } catch (e) { S.toast(e.message, 'error'); }
    };

    /* ── Tasks ── */
    const SRC = { clickup: ['fa-solid fa-circle-check', 'ClickUp'], google: ['fa-brands fa-google', 'Google Tasks'], microsoft: ['fa-brands fa-microsoft', 'Microsoft To Do'] };
    const PRIO_W = { high: 0, med: 1, low: 2 };

    async function loadTasks() {
        try { const r = await S.api('/api/study/tasks'); tasks = r.tasks; providers = r.providers; renderTasks(); renderSync(); render(); } catch (e) { S.toast(e.message, 'error'); }
    }
    function renderSync() {
        const connected = Object.entries(providers).filter(([, p]) => p.connected);
        const row = $('syncRow');
        if (!connected.length) { row.innerHTML = '<span class="st-small st-dim">Bring in tasks from ClickUp, Google Tasks or Microsoft To Do.</span> <a class="st-btn sm" href="/study/connections"><i class="fa-solid fa-plug"></i> Connect</a>'; return; }
        row.innerHTML = connected.map(([k, p]) => {
            const ago = p.lastSyncAt ? timeAgo(p.lastSyncAt) : 'not yet';
            const bad = p.needsReauth ? '<a href="/study/connections" class="st-chip bad">Reconnect</a>' : p.error ? `<span class="st-chip warn" title="${S.esc(p.error)}">sync issue</span>` : `<span class="st-chip green">synced ${ago}</span>`;
            return `<span class="st-chip blue"><i class="${SRC[k][0]}"></i> ${SRC[k][1]}</span>${bad}`;
        }).join('') + ' <button class="st-btn sm" id="btnSync"><i class="fa-solid fa-rotate"></i> Sync now</button>';
        $('btnSync').onclick = async function () {
            this.disabled = true; this.querySelector('i').classList.add('fa-spin');
            try { await S.api('/api/study/tasks/sync', { method: 'POST', body: {} }); S.toast('Tasks synced', 'success'); } catch (e) { S.toast(e.message, 'error'); }
            loadTasks();
        };
    }
    function timeAgo(d) { const s = Math.floor((Date.now() - new Date(d)) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + 'm ago' : s < 86400 ? Math.floor(s / 3600) + 'h ago' : Math.floor(s / 86400) + 'd ago'; }

    function renderTasks() {
        let list = tasks.filter(t => filter === 'all' || (filter === 'done') === !!t.done);
        list.sort((a, b) => (a.done - b.done) || ((a.due ? new Date(a.due) : Infinity) - (b.due ? new Date(b.due) : Infinity)) || (PRIO_W[a.priority] - PRIO_W[b.priority]) || (a.order - b.order));
        $('taskCount').textContent = `${tasks.filter(t => !t.done).length} open`;
        if (!list.length) { $('taskList').innerHTML = `<div class="st-empty"><i class="fa-regular fa-circle-check"></i>${filter === 'done' ? 'Nothing finished this week yet.' : 'No tasks yet — add one above.'}</div>`; return; }
        $('taskList').innerHTML = list.map(t => {
            const overdue = t.due && !t.done && new Date(t.due) < new Date(new Date().toDateString());
            const meta = [
                t.source !== 'local' ? `<span class="st-chip blue"><i class="${SRC[t.source][0]}"></i> ${S.esc(t.externalListName || SRC[t.source][1])}</span>` : '',
                t.due ? `<span class="st-chip ${overdue ? 'bad' : ''}"><i class="fa-regular fa-calendar"></i> ${S.fmtDate(t.due)}</span>` : '',
                (t.pomodoros || t.estimate) ? `<span class="st-chip">🍅 ${t.pomodoros || 0}${t.estimate ? '/' + t.estimate : ''}</span>` : '',
                `<span class="st-chip prio-${t.priority}"><i class="fa-solid fa-flag"></i> ${t.priority === 'med' ? 'medium' : t.priority}</span>`,
                t.remoteClosed ? '<span class="st-chip green">closed in source</span>' : '',
            ].join('');
            return `<div class="task ${t.done ? 'done' : ''} ${timer && timer.taskId === t._id ? 'active' : ''}" data-id="${t._id}">
                <button class="check" data-a="toggle" aria-label="${t.done ? 'Mark open' : 'Mark done'}"><i class="fa-solid fa-check"></i></button>
                <div class="t-body"><div class="t-title">${S.esc(t.title)}</div><div class="t-meta">${meta}</div></div>
                <div class="t-act">
                    ${t.done ? '' : '<button class="st-btn sm" data-a="focus" title="Focus on this"><i class="fa-solid fa-crosshairs"></i></button>'}
                    ${t.externalUrl ? `<a class="st-btn sm icon" href="${S.esc(t.externalUrl)}" target="_blank" rel="noopener" title="Open in source"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}
                    <button class="st-btn sm icon danger" data-a="del" title="${t.source === 'local' ? 'Delete' : 'Hide'}"><i class="fa-solid fa-trash"></i></button>
                </div></div>`;
        }).join('');
    }
    $('taskList').onclick = async e => {
        const btn = e.target.closest('[data-a]'); if (!btn) return;
        const id = btn.closest('.task').dataset.id, t = tasks.find(x => x._id === id), a = btn.dataset.a;
        try {
            if (a === 'toggle') {
                t.done = !t.done; renderTasks();
                const r = await S.api(`/api/study/tasks/${id}/toggle`, { method: 'POST' });
                if (r.writeBack === 'failed') S.toast(`Done here, but couldn't update ${SRC[t.source][1]}.`, 'error');
            } else if (a === 'focus') { await act('task', { taskId: id }); renderTasks(); S.toast('Focus task set'); }
            else if (a === 'del') {
                if (t.source !== 'local' && !confirm(`Hide this from your list? It stays in ${SRC[t.source][1]}.`)) return;
                await S.api(`/api/study/tasks/${id}`, { method: 'DELETE' });
            }
        } catch (err) { S.toast(err.message, 'error'); loadTasks(); }
    };
    $('filterTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; document.querySelectorAll('#filterTabs button').forEach(x => x.classList.toggle('active', x === b)); renderTasks(); };

    async function addTask() {
        const title = $('newTitle').value.trim(); if (!title) { $('newTitle').focus(); return; }
        try {
            await S.api('/api/study/tasks', { method: 'POST', body: { title, due: $('newDue').value || null, priority: $('newPrio').value, estimate: $('newEst').value || 0 } });
            $('newTitle').value = ''; $('newDue').value = ''; $('newEst').value = ''; $('newTitle').focus(); loadTasks();
        } catch (e) { S.toast(e.message, 'error'); }
    }
    $('btnAdd').onclick = addTask;
    $('newTitle').addEventListener('keydown', e => { if (e.key === 'Enter') addTask(); });

    /* ── Boot + live updates ── */
    const reload = S.debounce(loadTasks, 150);
    S.on('tasks:changed', reload);
    S.on('connections:changed', reload);
    S.on('timer:state', t => applyTimer(t));
    (async function init() {
        try { const r = await S.api('/api/study/timer'); S.offset = r.timer.serverNow - Date.now(); applyTimer(r.timer, true); applyStats(r.stats); } catch (e) { S.toast(e.message, 'error'); }
        loadTasks();
        setInterval(tick, 250);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) S.api('/api/study/timer').then(r => { applyTimer(r.timer, true); applyStats(r.stats); }).catch(() => {}); });
    })();
})();
