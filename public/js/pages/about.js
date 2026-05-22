document.addEventListener('DOMContentLoaded', () => {
    fetchPrimaryUptime();
    fetchAltUptime();
    fetchDbStatus();
});

// ═══════════════════════════════════════════════════════════
//  SHARED HELPERS
// ═══════════════════════════════════════════════════════════

/**
 * Draw a mini sparkline on a <canvas> element.
 * @param {string} canvasId
 * @param {number[]} data        — array of 0-100 values
 * @param {string}   color       — CSS colour string
 */
function drawMiniChart(canvasId, data, color = '#4ade80') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    // Destroy any previous Chart.js instance on this canvas
    const existing = Chart.getChart(canvas);
    if (existing) existing.destroy();

    // Pad to at least 7 points so the line isn't a single dot
    const padded = data.length < 2
        ? [...Array(7 - data.length).fill(data[0] ?? 100), ...data]
        : data;

    new Chart(ctx, {
        type: 'line',
        data: {
            labels: padded.map((_, i) => i),
            datasets: [{
                data:            padded,
                borderColor:     color,
                borderWidth:     2,
                tension:         0.4,
                pointRadius:     0,
                fill:            true,
                backgroundColor: hexToRgba(color, 0.08),
            }],
        },
        options: {
            responsive:          true,
            maintainAspectRatio: false,
            animation:           { duration: 600 },
            plugins:             { legend: { display: false }, tooltip: { enabled: false } },
            scales: {
                x: { display: false },
                y: { display: false, min: Math.max(0, Math.min(...padded) - 2), max: 102 },
            },
        },
    });
}

function hexToRgba(hex, alpha) {
    // Handle named colours used in this file
    const map = {
        '#4ade80': `rgba(74,222,128,${alpha})`,
        '#60a5fa': `rgba(96,165,250,${alpha})`,
        '#f87171': `rgba(248,113,113,${alpha})`,
        '#fbbf24': `rgba(251,191,36,${alpha})`,
        '#a78bfa': `rgba(167,139,250,${alpha})`,
    };
    return map[hex] || `rgba(128,128,128,${alpha})`;
}

/**
 * Set the live badge state on a `.uc-live-badge` element.
 * @param {string} badgeId  — element id
 * @param {'up'|'down'|'loading'} state
 * @param {string} label    — text shown in the badge
 */
function setBadge(badgeId, state, label) {
    const el = document.getElementById(badgeId);
    if (!el) return;
    el.classList.remove('is-up', 'is-down');
    if (state === 'up')   el.classList.add('is-up');
    if (state === 'down') el.classList.add('is-down');
    const span = el.querySelector('span:last-child');
    if (span) span.textContent = label;
}

/** Format a latency value with colour. */
function latencyColor(ms) {
    if (ms === undefined || ms === null) return 'rgba(255,255,255,0.5)';
    if (ms > 3000) return '#f87171';
    if (ms > 1000) return '#fbbf24';
    return '#4ade80';
}

// ═══════════════════════════════════════════════════════════
//  PRIMARY SITE — UptimeRobot
// ═══════════════════════════════════════════════════════════
async function fetchPrimaryUptime() {
    const pctEl      = document.getElementById('uptime-percentage');
    const logEl      = document.getElementById('incident-log');
    const responseEl = document.getElementById('response-time');
    const lastCheckEl = document.getElementById('last-check');

    try {
        const res = await fetch('/api/uptime');

        // Rate-limited
        if (res.status === 429) {
            pctEl.textContent       = '!!';
            pctEl.style.color       = '#fbbf24';
            setBadge('primary-live-badge', 'loading', 'API Cooldown');
            responseEl.textContent  = 'N/A';
            lastCheckEl.textContent = 'Waiting...';
            logEl.innerHTML = logRow(
                '<i class="fa-solid fa-triangle-exclamation"></i> Rate Limited',
                'Data resumes ~10 min',
                '#fbbf24'
            );
            drawMiniChart('uptimeChart', [100,100,100,100,100,100,100], '#fbbf24');
            return;
        }

        const data    = await res.json();
        const monitor = data?.monitors?.[0];
        if (data.stat !== 'ok' || !monitor) throw new Error('Invalid API data');

        // ── Uptime % ──────────────────────────────────────────
        const rawRatio = monitor.all_time_uptime_ratio
            || (monitor.custom_uptime_ratio ? monitor.custom_uptime_ratio.split('-')[0] : null);
        const ratio = parseFloat(rawRatio);
        const isUp  = monitor.status === 2;

        pctEl.textContent  = (!isNaN(ratio) ? ratio.toFixed(2) : '??') + '%';
        pctEl.style.color  = isUp ? '#4ade80' : '#f87171';
        if (!isUp) pctEl.classList.add('is-down');

        setBadge('primary-live-badge', isUp ? 'up' : 'down',
            isUp ? 'Operational' : 'Issues Detected');

        // ── Latency ───────────────────────────────────────────
        if (monitor.response_times?.length > 0) {
            const ms = monitor.response_times[0].value;
            responseEl.textContent = ms + ' ms';
            responseEl.style.color = latencyColor(ms);
        }

        // ── Last check ────────────────────────────────────────
        if (monitor.logs?.length > 0) {
            const lastDate = new Date(monitor.logs[0].datetime * 1000);
            lastCheckEl.textContent = lastDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            // ── Event log (last 3) ────────────────────────────
            logEl.innerHTML = monitor.logs.slice(0, 3).map(log => {
                const isLogUp  = log.type === 2;
                const dateStr  = new Date(log.datetime * 1000).toLocaleDateString();
                return logRow(
                    `<i class="fa-solid fa-clock-rotate-left" style="font-size:0.6rem;"></i> ${dateStr}`,
                    isLogUp ? '▲ UP' : '▼ DOWN',
                    isLogUp ? '#4ade80' : '#f87171'
                );
            }).join('');
        }

        // ── Sparkline ─────────────────────────────────────────
        let graphData = [100,100,100,100,100,100,100];
        if (monitor.custom_uptime_ranges) {
            graphData = monitor.custom_uptime_ranges.split('-').map(Number);
        }
        drawMiniChart('uptimeChart', graphData, isUp ? '#4ade80' : '#f87171');

    } catch (err) {
        console.error('Primary uptime error:', err);
        setBadge('primary-live-badge', 'down', 'Unavailable');
        if (logEl) logEl.innerHTML = '<p class="incident-placeholder">Unable to reach monitoring service.</p>';
        drawMiniChart('uptimeChart', [100,100,100,100,100,100,100], '#60a5fa');
    }
}

// ═══════════════════════════════════════════════════════════
//  ALTERNATE SITE — Direct Ping
// ═══════════════════════════════════════════════════════════
async function fetchAltUptime() {
    const iconEl    = document.getElementById('alt-status-icon');
    const latencyEl = document.getElementById('alt-latency');
    const checkedEl = document.getElementById('alt-checked');
    const detailEl  = document.getElementById('alt-detail');

    try {
        const res  = await fetch('/api/uptime/alternate');
        const data = await res.json();

        const isUp      = data.status === 'up';
        const latency   = data.latencyMs;
        const checkedAt = data.checkedAt ? new Date(data.checkedAt) : new Date();
        const color     = isUp ? '#4ade80' : '#f87171';

        // ── Big icon ──────────────────────────────────────────
        iconEl.innerHTML   = isUp
            ? '<i class="fa-solid fa-circle-check"></i>'
            : '<i class="fa-solid fa-circle-xmark"></i>';
        iconEl.style.color = color;
        iconEl.classList.remove('is-down', 'is-loading');
        if (!isUp) iconEl.classList.add('is-down');

        setBadge('alt-live-badge', isUp ? 'up' : 'down',
            isUp ? 'Operational' : 'Offline / Error');

        // ── Latency ───────────────────────────────────────────
        if (latency !== undefined) {
            latencyEl.textContent = latency + ' ms';
            latencyEl.style.color = latencyColor(latency);
        }

        // ── Checked time ──────────────────────────────────────
        checkedEl.textContent = checkedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // ── Detail log ────────────────────────────────────────
        const statusCode   = data.statusCode || '--';
        const latencyLabel = latency > 3000 ? 'Slow' : latency > 1000 ? 'Moderate' : 'Fast';
        const latencyC     = latencyColor(latency);

        detailEl.innerHTML = [
            logRow('HTTP Status',    `<span style="color:${color};font-weight:700;">${statusCode}</span>`, null, true),
            logRow('Response Speed', `<span style="color:${latencyC};font-weight:700;">${latencyLabel} (${latency}ms)</span>`, null, true),
            logRow('Cache TTL',      '10 min', 'rgba(255,255,255,0.45)', true),
        ].join('') + (data.error ? `
            <div style="margin-top:6px;padding:8px 10px;background:rgba(239,68,68,0.06);border-radius:8px;
                        border:1px solid rgba(239,68,68,0.15);font-size:0.74rem;color:#f87171;">
                <i class="fa-solid fa-circle-exclamation"></i> ${data.error}
            </div>` : '');

        // ── Sparkline (history from server) ───────────────────
        const history = Array.isArray(data.history) && data.history.length > 0
            ? data.history
            : [isUp ? 100 : 0];
        drawMiniChart('altUptimeChart', history, color);

    } catch (err) {
        console.error('Alt uptime error:', err);
        setBadge('alt-live-badge', 'down', 'Unavailable');
        if (iconEl) { iconEl.innerHTML = '<i class="fa-solid fa-circle-question"></i>'; iconEl.style.color = 'rgba(255,255,255,0.3)'; }
        if (detailEl) detailEl.innerHTML = '<p class="incident-placeholder">Could not reach endpoint.</p>';
        drawMiniChart('altUptimeChart', [100,100,100,100,100,100,100], '#60a5fa');
    }
}

// ═══════════════════════════════════════════════════════════
//  DATABASE — MongoDB
// ═══════════════════════════════════════════════════════════
async function fetchDbStatus() {
    const iconEl    = document.getElementById('db-status-icon');
    const latencyEl = document.getElementById('db-latency');
    const checkedEl = document.getElementById('db-checked');
    const detailEl  = document.getElementById('db-detail');

    try {
        const res  = await fetch('/api/uptime/database');
        const data = await res.json();

        const isUp      = data.status === 'connected';
        const latency   = data.latencyMs;
        const checkedAt = data.checkedAt ? new Date(data.checkedAt) : new Date();
        const color     = isUp ? '#4ade80' : '#f87171';

        // ── Big icon ──────────────────────────────────────────
        iconEl.innerHTML   = isUp
            ? '<i class="fa-solid fa-circle-check"></i>'
            : '<i class="fa-solid fa-circle-xmark"></i>';
        iconEl.style.color = color;
        iconEl.classList.remove('is-down', 'is-loading');
        if (!isUp) iconEl.classList.add('is-down');

        setBadge('db-live-badge', isUp ? 'up' : 'down',
            isUp ? 'Connected' : 'Disconnected');

        // ── Latency ───────────────────────────────────────────
        if (latency !== undefined) {
            latencyEl.textContent = latency + ' ms';
            latencyEl.style.color = latencyColor(latency);
        }

        // ── Checked time ──────────────────────────────────────
        checkedEl.textContent = checkedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // ── Collection stats (bar chart) ──────────────────────
        if (isUp && data.collections) {
            const cols    = data.collections;
            const maxVal  = Math.max(...Object.values(cols), 1);
            const entries = Object.entries(cols);
            const colors  = ['#4ade80', '#60a5fa', '#a78bfa'];

            detailEl.innerHTML = `
                <div class="uc-db-bar-wrap">
                    ${entries.map(([key, val], i) => `
                        <div class="uc-db-bar-row">
                            <span class="uc-db-bar-label">${key}</span>
                            <div class="uc-db-bar-track">
                                <div class="uc-db-bar-fill"
                                     style="width:${Math.round((val / maxVal) * 100)}%;background:${colors[i % colors.length]};"></div>
                            </div>
                            <span class="uc-db-bar-count">${val}</span>
                        </div>`).join('')}
                </div>`;
        } else if (!isUp) {
            detailEl.innerHTML = `
                <div style="padding:8px 10px;background:rgba(239,68,68,0.06);border-radius:8px;
                            border:1px solid rgba(239,68,68,0.15);font-size:0.74rem;color:#f87171;">
                    <i class="fa-solid fa-circle-exclamation"></i> ${data.error || 'Connection failed'}
                </div>`;
        }

        // ── Sparkline ─────────────────────────────────────────
        const history = Array.isArray(data.history) && data.history.length > 0
            ? data.history
            : [isUp ? 100 : 0];
        drawMiniChart('dbUptimeChart', history, color);

    } catch (err) {
        console.error('DB status error:', err);
        setBadge('db-live-badge', 'down', 'Unavailable');
        if (iconEl) { iconEl.innerHTML = '<i class="fa-solid fa-circle-question"></i>'; iconEl.style.color = 'rgba(255,255,255,0.3)'; }
        if (detailEl) detailEl.innerHTML = '<p class="incident-placeholder">Could not reach database endpoint.</p>';
        drawMiniChart('dbUptimeChart', [100,100,100,100,100,100,100], '#60a5fa');
    }
}

// ═══════════════════════════════════════════════════════════
//  UTILITY
// ═══════════════════════════════════════════════════════════

/**
 * Build a single detail-log row (label / value).
 * @param {string}  label
 * @param {string}  value      — may contain HTML
 * @param {string|null} valueColor  — null means value already has inline colour
 * @param {boolean} rawValue   — skip wrapping value in colour span
 */
function logRow(label, value, valueColor = 'rgba(255,255,255,0.55)', rawValue = false) {
    const valHtml = rawValue
        ? value
        : `<span class="uc-log-val" style="color:${valueColor};">${value}</span>`;
    return `
        <div class="uc-log-row">
            <span class="uc-log-label">${label}</span>
            ${valHtml}
        </div>`;
}