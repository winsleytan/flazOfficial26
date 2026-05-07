document.addEventListener('DOMContentLoaded', () => {
    fetchUptime();
});

async function fetchUptime() {
    // Select all UI elements first so we can update them in case of error
    const percentageEl = document.getElementById('uptime-percentage');
    const statusEl = document.getElementById('uptime-status');
    const logContainer = document.getElementById('incident-log');
    const responseTimeEl = document.getElementById('response-time');
    const lastCheckEl = document.getElementById('last-check');

    try {
        const res = await fetch('/api/uptime');

        // HANDLE RATE LIMIT (429)
        if (res.status === 429) {
            percentageEl.innerText = '!!'; // Signal an error in the big number
            percentageEl.style.color = '#fbbf24';
            statusEl.innerText = "API Cooldown Active";
            
            responseTimeEl.innerText = 'N/A';
            lastCheckEl.innerText = 'Waiting...';

            logContainer.innerHTML = `
                <div style="color: #fbbf24; font-size: 0.8rem; padding: 12px; background: rgba(251, 191, 36, 0.1); border-radius: 8px; border: 1px solid rgba(251, 191, 36, 0.2); line-height: 1.4;">
                    <i class="fa-solid fa-triangle-exclamation"></i> <strong>Rate Limit Exceeded:</strong> <br>
                    UptimeRobot has temporarily paused requests from this server. Data will resume automatically in ~10 minutes.
                </div>`;
            return;
        }

        const data = await res.json();
        const monitor = data?.monitors?.[0];

        if (data.stat === "ok" && monitor) {
            // 1. Update Percentage & Status Header
            const ratio = monitor.all_time_uptime_ratio || monitor.custom_uptime_ratios;
            percentageEl.innerText = parseFloat(ratio).toFixed(2) + '%';
            percentageEl.style.color = '#4ade80';
            
            const isUp = monitor.status === 2;
            statusEl.innerHTML = isUp 
                ? '<i class="fa-solid fa-circle-check" style="color: #4ade80;"></i> Systems Operational' 
                : '<i class="fa-solid fa-triangle-exclamation" style="color: #ef4444;"></i> System Issues Detected';

            // 2. Update Stats Grid
            if (monitor.response_times?.length > 0) {
                const latestMs = monitor.response_times[0].value;
                responseTimeEl.innerText = latestMs + ' ms';
                responseTimeEl.style.color = latestMs > 1000 ? '#ef4444' : (latestMs > 500 ? '#fbbf24' : '#4ade80');
            }

            if (monitor.logs?.length > 0) {
                const lastLogDate = new Date(monitor.logs[0].datetime * 1000);
                lastCheckEl.innerText = lastLogDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                
                // 3. Populate Incident Log
                logContainer.innerHTML = monitor.logs.slice(0, 3).map(log => `
                    <div style="display: flex; justify-content: space-between; font-size: 0.8rem; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.03);">
                        <span style="color: rgba(255,255,255,0.6);">
                            <i class="fa-solid fa-clock-rotate-left" style="font-size: 0.7rem;"></i> 
                            ${new Date(log.datetime * 1000).toLocaleDateString()}
                        </span>
                        <span style="color: ${log.type === 2 ? '#4ade80' : '#ef4444'}; font-weight: 500;">
                            ${log.type === 2 ? 'UP' : 'DOWN'}
                        </span>
                    </div>
                `).join('');
            }

            // 4. DRAW THE GRAPH
            drawGraph(monitor);
        } else {
            throw new Error("Invalid API Data");
        }
    } catch (err) {
        console.error("Graph Error:", err);
        statusEl.innerText = "Status Offline";
        logContainer.innerHTML = '<p style="color: rgba(255,255,255,0.2); font-size: 0.8rem;">Unable to connect to monitoring service.</p>';
    }
}

function drawGraph(monitor) {
    const canvas = document.getElementById('uptimeChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    let graphData = [100, 100, 100, 100, 100, 100, 100];
    if (monitor.custom_uptime_ranges) {
        graphData = monitor.custom_uptime_ranges.split('-').map(Number);
    }

    new Chart(ctx, {
        type: 'line',
        data: {
            labels: graphData.map((_, i) => i),
            datasets: [{
                data: graphData,
                borderColor: '#4ade80',
                borderWidth: 2,
                tension: 0.4,
                pointRadius: 0,
                fill: true,
                backgroundColor: 'rgba(74, 222, 128, 0.1)'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { display: false },
                y: { display: false, min: Math.min(...graphData) - 0.1 }
            }
        }
    });
}