/* study-dashboard.js — overview widgets */
(function () {
    'use strict';
    const S = window.Study, $ = id => document.getElementById(id);
    async function load() {
        const o = await S.api('/api/study/overview');
        // classes
        $('dClasses').innerHTML = o.classesToday.length ? o.classesToday.map(c => {
            const live = o.now >= c.start && o.now < c.end, past = o.now >= c.end;
            return `<div class="list-line ${live ? 'now' : ''}" style="${past ? 'opacity:.45' : ''}"><span class="when">${c.start}–${c.end}</span><b>${S.esc(c.code || c.name)}</b><span class="st-dim">${S.esc(c.type)}</span><span class="st-spacer"></span>${c.venue ? `<span class="st-chip"><i class="fa-solid fa-location-dot"></i> ${S.esc(c.venue)}</span>` : ''}${live ? '<span class="st-chip green">now</span>' : ''}</div>`;
        }).join('') : `<div class="st-empty"><i class="fa-regular fa-face-smile"></i>${o.hasTimetable ? 'No classes today.' : 'No timetable yet.'} ${o.hasTimetable ? '' : '<a href="/study/timetable" style="color:var(--st-blue-soft)">Import it →</a>'}</div>`;
        // focus
        const m = o.focus.todayMinutes; $('dFocus').textContent = m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m + 'm';
        $('dFocusSub').textContent = `${o.focus.todaySessions} session${o.focus.todaySessions === 1 ? '' : 's'} · ${o.focus.streak}-day streak`;
        // tasks
        $('dTaskCount').textContent = o.tasks.open + ' open';
        $('dTasks').innerHTML = o.tasks.nextDue.length ? o.tasks.nextDue.map(t => `<div class="list-line"><span class="when">${S.fmtDate(t.due)}</span><span>${S.esc(t.title)}</span></div>`).join('') + '' : `<div class="st-empty"><i class="fa-regular fa-circle-check"></i>${o.tasks.open ? 'No due dates set.' : 'All clear.'}</div>`;
        // upcoming
        if (o.pendingEvents) { $('dPending').style.display = ''; $('dPending').innerHTML = `<a href="/study/calendar" style="color:inherit">${o.pendingEvents} to review</a>`; } else $('dPending').style.display = 'none';
        $('dUpcoming').innerHTML = o.upcoming.length ? o.upcoming.map(e => `<div class="list-line"><span class="when">${S.fmtDT(e.start).replace(' · ', ' ')}</span><span>${S.esc(e.title)}</span><span class="st-spacer"></span><span class="st-chip">${S.esc(e.type)}</span></div>`).join('') : '<div class="st-empty"><i class="fa-regular fa-calendar"></i>Nothing added from announcements yet.</div>';
        // cgpa
        $('dCgpa').textContent = o.cgpa && o.cgpa.cgpa != null ? o.cgpa.cgpa.toFixed(2) : '—'; $('dCgpaSub').textContent = o.cgpa ? `${o.cgpa.credits} credit hours` : 'Add your results to begin';
        // setup checklist
        const has = p => o.connections.some(c => c.provider === p && !c.needsReauth);
        const steps = [
            ['Verify your MMU account (sign in to Outlook)', o.profile.mmuVerified, '/study/connections'],
            ['Connect Google Calendar', has('google'), '/study/connections'],
            ['Link your eBwise calendar', has('ebwise'), '/study/connections'],
            ['Import your timetable', o.hasTimetable, '/study/timetable'],
            ['Connect ClickUp / Google Tasks / To Do', has('clickup') || has('microsoft') || has('google'), '/study/connections'],
        ];
        const left = steps.filter(s => !s[1]);
        $('dSetup').innerHTML = left.length ? `<h3><i class="fa-solid fa-rocket"></i> Finish setup</h3>` + steps.map(s => `<a class="list-line" href="${s[2]}" style="text-decoration:none;color:inherit"><i class="fa-${s[1] ? 'solid fa-circle-check' : 'regular fa-circle'}" style="color:${s[1] ? 'var(--st-short)' : 'var(--st-faint)'}"></i><span style="${s[1] ? 'opacity:.5;text-decoration:line-through' : ''}">${s[0]}</span></a>`).join('') : '<h3><i class="fa-solid fa-circle-check" style="color:var(--st-short)"></i> You\'re all set up</h3><p class="st-small st-dim" style="margin:0">Calendar sync, tasks and timetable are connected.</p>';
    }
    const reload = S.debounce(() => load().catch(() => {}), 300);
    ['tasks:changed', 'detected:changed', 'connections:changed', 'timer:state'].forEach(e => S.on(e, reload));
    load().catch(e => S.toast(e.message, 'error'));
})();
