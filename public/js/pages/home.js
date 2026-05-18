// --- POPUP STATE VARIABLES ---
let popupTimeout;
let countdownInterval;

// --- 1. FETCH ANNOUNCEMENTS ---
async function fetchHomepageAnnouncements() {
    const container = document.getElementById('ann-list');
    if (!container) return;

    try {
        const response = await fetch('/api/announcements?limit=4');
        const data = await response.json();
        const announcements = data.announcements || [];

        if (announcements.length === 0) {
            container.innerHTML = '<p class="ann-loading">No recent updates.</p>';
            return;
        }

        // Render the list on the page
        container.innerHTML = announcements.map(a => `
            <div class="ann-card">
                <div class="ann-card-top">
                    <span class="ann-title">${a.title}</span>
                    ${a.version ? `<span class="ann-badge">${a.version}</span>` : ''}
                </div>
                <ul class="ann-changes">
                    ${(a.changes || []).slice(0, 2).map(change => `<li>${change}</li>`).join('')}
                    ${a.changes?.length > 2 ? `<li style="opacity:0.5">+ ${a.changes.length - 2} more...</li>` : ''}
                </ul>
                <div class="ann-date">
                    ${new Date(a.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
            </div>
        `).join('');

        // Trigger the Latest Announcement Popup
        showPopup(announcements[0]);

    } catch (error) {
        console.error("Error loading announcements:", error);
        container.innerHTML = '<p class="ann-loading" style="color:#ef4444">Failed to load announcements.</p>';
    }
}

// --- 2. SHOW POPUP LOGIC ---
function showPopup(a) {
    const popup = document.getElementById('ann-popup');
    const countdownEl = document.getElementById('ann-countdown');
    if (!a || !popup) return;

    // Optional: Uncomment the next line if you only want it to show once per session
    // if (sessionStorage.getItem('popSeen') === '1') return;

    // Fill content
    document.getElementById('pop-title').innerText = a.title;
    document.getElementById('pop-version').innerText = a.version || '';
    const changesList = document.getElementById('pop-changes');
    changesList.innerHTML = (a.changes || []).map(c => `<li>${c}</li>`).join('');
    
    // Make visible
    popup.classList.remove('hidden');

    // Start 10s Countdown
    let timeLeft = 10;
    if (countdownEl) countdownEl.innerText = `closing in ${timeLeft}s`;

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
        timeLeft--;
        if (countdownEl) countdownEl.innerText = `closing in ${timeLeft}s`;
        if (timeLeft <= 0) closePopup();
    }, 1000);

    if (popupTimeout) clearTimeout(popupTimeout);
    popupTimeout = setTimeout(closePopup, 10000);
}

// --- 3. CLOSE POPUP LOGIC ---
function closePopup() {
    const popup = document.getElementById('ann-popup');
    if (popup) popup.classList.add('hidden');
    
    // Mark as seen so it doesn't annoy user on every refresh (optional)
    sessionStorage.setItem('popSeen', '1');

    if (popupTimeout) { clearTimeout(popupTimeout); popupTimeout = null; }
    if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
}

// --- 4. GITHUB DATA LOGIC ---
const LANG_COLORS = {
    JavaScript:'#f7df1e', HTML:'#e44d26', CSS:'#264de4',
    Python:'#3572A5', TypeScript:'#3178c6', EJS:'#a97bff'
};

async function loadGitHub() {
    try {
        const repos = await fetch('https://api.github.com/users/winsleytan/repos?per_page=100&sort=updated').then(r=>r.json());
        if (!Array.isArray(repos)) return;

        document.getElementById('hs-repos').innerText = repos.length;

        const langMap = {};
        repos.forEach(r => { if (r.language) langMap[r.language] = (langMap[r.language] || 0) + 1; });

        const sortedLangs = Object.entries(langMap).sort((a,b) => b[1] - a[1]);
        const total = sortedLangs.reduce((sum, l) => sum + l[1], 0);

        const langChart = document.getElementById('gh-lang-chart');
        if (langChart) {
            langChart.innerHTML = `
                <div class="lang-bars">
                    ${sortedLangs.map(([l, c]) => `<div class="lang-bar" style="width:${(c/total*100)}%; background:${LANG_COLORS[l]||'#6b7280'}" title="${l}"></div>`).join('')}
                </div>
                <div class="lang-legend">
                    ${sortedLangs.map(([l, c]) => `
                        <div class="lang-item">
                            <span class="lang-dot" style="background:${LANG_COLORS[l]||'#6b7280'}"></span>
                            <span class="lang-name">${l}</span>
                            <span class="lang-pct">${(c/total*100).toFixed(0)}%</span>
                        </div>`).join('')}
                </div>`;
        }

        const ghReposList = document.getElementById('gh-repos');
        if (ghReposList) {
            const top = [...repos].sort((a,b)=>b.stargazers_count-a.stargazers_count).slice(0,5);
            ghReposList.innerHTML = top.map(r=>`
                <a class="gh-repo-card" href="${r.html_url}" target="_blank">
                    <span class="gh-repo-name"><i class="fa-solid fa-book-open"></i> ${r.name}</span>
                    <p class="gh-repo-desc">${r.description || 'No description'}</p>
                    <div class="gh-repo-meta">
                        ${r.language ? `<span class="gh-dot" style="background:${LANG_COLORS[r.language]||'#6b7280'}"></span><span>${r.language}</span>` : ''}
                        <span><i class="fa-regular fa-star"></i> ${r.stargazers_count}</span>
                    </div>
                </a>`).join('');
        }
    } catch(e) { console.error("GitHub load error:", e); }
}

// --- 5. INITIALIZE ---
document.addEventListener('DOMContentLoaded', () => {
    fetchHomepageAnnouncements();
    loadGitHub();

    // Clean up timers if the popup is closed by other means
    const annPopup = document.getElementById('ann-popup');
    if (annPopup) {
        new MutationObserver((mutations) => {
            mutations.forEach((m) => {
                if (m.attributeName === 'class' && annPopup.classList.contains('hidden')) {
                    if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
                }
            });
        }).observe(annPopup, { attributes: true });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// WEATHER WIDGET — append this entire block to the bottom of home.js
// ═══════════════════════════════════════════════════════════════════════════

// ── WMO weather code → emoji ───────────────────────────────────────────────
const WX_ICONS = {
    0:'☀️', 1:'🌤️', 2:'⛅', 3:'☁️',
    45:'🌫️', 48:'🌫️',
    51:'🌦️', 53:'🌦️', 55:'🌧️',
    56:'🌧️', 57:'🌧️',
    61:'🌧️', 63:'🌧️', 65:'🌧️',
    66:'🌨️', 67:'🌨️',
    71:'❄️', 73:'❄️', 75:'❄️', 77:'🌨️',
    80:'🌦️', 81:'🌦️', 82:'🌦️',
    85:'🌨️', 86:'🌨️',
    95:'⛈️', 96:'⛈️', 99:'⛈️',
};

// ── AQI colour class ───────────────────────────────────────────────────────
function wxAQIClass(aqi) {
    if (aqi === null || aqi === undefined) return 'wx-aqi-good';
    if (aqi <= 20) return 'wx-aqi-good';
    if (aqi <= 40) return 'wx-aqi-fair';
    if (aqi <= 60) return 'wx-aqi-moderate';
    if (aqi <= 80) return 'wx-aqi-poor';
    if (aqi <= 100) return 'wx-aqi-very-poor';
    return 'wx-aqi-hazardous';
}

// ── Render weather data into the widget ───────────────────────────────────
function renderWeather(data) {
    const loading = document.getElementById('wx-loading');
    const empty   = document.getElementById('wx-empty');
    const content = document.getElementById('wx-content');
    if (!content) return;

    loading.style.display = 'none';
    empty.style.display   = 'none';
    content.style.display = 'flex';

    document.getElementById('wx-icon').textContent     = WX_ICONS[data.weatherCode] || '🌡️';
    document.getElementById('wx-temp').textContent     = `${data.temp}°C`;
    document.getElementById('wx-city').textContent     = data.city;
    document.getElementById('wx-humidity').textContent = `${data.humidity}%`;
    document.getElementById('wx-wind').textContent     = `${data.wind} km/h`;
    document.getElementById('wx-aqi').textContent      = data.aqi !== null ? data.aqi : 'N/A';
    document.getElementById('wx-feel').textContent     = `${data.feelsLike}°C`;
    document.getElementById('wx-pressure').textContent = `${data.pressure} hPa`;

    const bar = document.getElementById('wx-aqi-bar');
    bar.textContent = data.aqiLabel || 'N/A';
    bar.className   = 'wx-aqi-bar ' + wxAQIClass(data.aqi);
}

// ── Fetch weather from our backend proxy ──────────────────────────────────
async function fetchWeather(params) {
    try {
        const qs = new URLSearchParams(params).toString();
        const res = await fetch(`/api/weather?${qs}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unknown error');
        return data;
    } catch (e) {
        throw e;
    }
}

// ── Load saved location on page init ──────────────────────────────────────
async function initWeatherWidget() {
    const widget = document.getElementById('weather-widget');
    if (!widget) return;

    // Touch: tap card1 to toggle card2 on mobile
    const card1 = document.getElementById('wx-card1');
    if (card1) {
        card1.addEventListener('click', function(e) {
            // Don't toggle if clicking the pin button
            if (e.target.closest('.wx-pin-btn')) return;
            if (window.innerWidth <= 768) {
                card1.classList.toggle('wx-active');
            }
        });
    }

    // Check for saved location
    const saved = localStorage.getItem('wx_location');
    if (!saved) {
        // Show empty state, prompt user
        document.getElementById('wx-loading').style.display = 'none';
        document.getElementById('wx-empty').style.display   = 'flex';
        // Auto-show modal after 1.5s on first visit
        if (!sessionStorage.getItem('wx_prompted')) {
            sessionStorage.setItem('wx_prompted', '1');
            setTimeout(openWeatherModal, 1500);
        }
        return;
    }

    try {
        const loc  = JSON.parse(saved);
        const data = await fetchWeather(loc.city
            ? { city: loc.city }
            : { lat: loc.lat, lon: loc.lon }
        );
        renderWeather(data);
        // Persist city name update
        localStorage.setItem('wx_location', JSON.stringify(
            loc.city ? { city: data.city } : { lat: loc.lat, lon: loc.lon }
        ));
    } catch (e) {
        console.error('Weather init error:', e);
        document.getElementById('wx-loading').style.display = 'none';
        document.getElementById('wx-empty').style.display   = 'flex';
    }
}

// ── Modal open / close ────────────────────────────────────────────────────
function openWeatherModal() {
    const modal = document.getElementById('weather-modal');
    if (modal) modal.style.display = 'flex';
}

function closeWeatherModal() {
    const modal = document.getElementById('weather-modal');
    if (modal) modal.style.display = 'none';
    wxSetStatus('', '');
}

// ── GPS request ───────────────────────────────────────────────────────────
function requestWeatherGPS() {
    if (!navigator.geolocation) {
        wxSetStatus('error', 'Geolocation is not supported by your browser.');
        return;
    }
    const btn = document.getElementById('wx-gps-btn');
    btn.disabled = true;
    wxSetStatus('loading', '<i class="fa-solid fa-spinner fa-spin"></i> Getting your location…');

    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const { latitude: lat, longitude: lon } = pos.coords;
            wxSetStatus('loading', '<i class="fa-solid fa-spinner fa-spin"></i> Fetching weather…');
            try {
                const data = await fetchWeather({ lat, lon });
                localStorage.setItem('wx_location', JSON.stringify({ lat, lon }));
                renderWeather(data);
                wxSetStatus('success', `✓ Weather loaded for <strong>${data.city}</strong>`);
                setTimeout(closeWeatherModal, 1200);
            } catch (e) {
                wxSetStatus('error', `Failed to load weather: ${e.message}`);
            } finally { btn.disabled = false; }
        },
        (err) => {
            btn.disabled = false;
            const msgs = {
                1: 'Location access denied. Please allow location in your browser settings, or type a city below.',
                2: 'Your position is unavailable. Try typing a city instead.',
                3: 'Location request timed out. Try typing a city instead.',
            };
            wxSetStatus('error', msgs[err.code] || 'Could not get location.');
        },
        { timeout: 10000 }
    );
}

// ── City search ───────────────────────────────────────────────────────────
async function searchWeatherCity() {
    const input = document.getElementById('wx-city-input');
    const city  = input?.value.trim();
    if (!city) { wxSetStatus('error', 'Please enter a city name.'); return; }

    wxSetStatus('loading', '<i class="fa-solid fa-spinner fa-spin"></i> Searching…');
    try {
        const data = await fetchWeather({ city });
        localStorage.setItem('wx_location', JSON.stringify({ city: data.city }));
        renderWeather(data);
        wxSetStatus('success', `✓ Weather loaded for <strong>${data.city}</strong>`);
        if (input) input.value = '';
        setTimeout(closeWeatherModal, 1200);
    } catch (e) {
        wxSetStatus('error', e.message || 'City not found. Try a different spelling.');
    }
}

// ── Status message helper ─────────────────────────────────────────────────
function wxSetStatus(type, html) {
    const el = document.getElementById('wx-modal-status');
    if (!el) return;
    if (!type) { el.style.display = 'none'; el.className = 'wx-modal-status'; return; }
    el.style.display = 'block';
    el.className = `wx-modal-status ${type}`;
    el.innerHTML = html;
}

// ── Wire up on DOMContentLoaded ───────────────────────────────────────────
// Find the existing DOMContentLoaded listener in home.js and ADD this line:
//     initWeatherWidget();
// If you prefer not to touch the existing listener, add this standalone one:
document.addEventListener('DOMContentLoaded', initWeatherWidget);