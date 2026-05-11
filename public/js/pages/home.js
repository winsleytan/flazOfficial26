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