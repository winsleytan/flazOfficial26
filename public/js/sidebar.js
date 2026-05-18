// Apply theme immediately to prevent flash of wrong theme.
// Default = light (#0a19b4). Dark mode adds body.dark-mode + html.dark-mode.
(function () {
    if (localStorage.getItem('sidebarTheme') === 'dark') {
        document.documentElement.classList.add('dark-mode');
        document.body.classList.add('dark-mode');
    }
})();

// sidebar.js — all sidebar behaviour: mobile drawer + desktop collapse.
// Loaded at the bottom of sidebar.ejs so the DOM is already present.
// The EJS-dependent user ID is passed via window.__sidebarUserId (set inline).

document.addEventListener('DOMContentLoaded', function () {

    var sidebar        = document.querySelector('.sidebar');
    var backdrop       = document.getElementById('sidebarBackdrop');
    var hamburger      = document.getElementById('mobileHamburger');
    var toggleBtn      = document.getElementById('toggleSidebar');
    var STORAGE_KEY    = 'sidebarCollapsed';

    if (!sidebar) return; // partial not included on this page

    // ── Helpers ───────────────────────────────────────────────────────────
    function isMobile() { return window.innerWidth <= 768; }

    // ── Mobile drawer ─────────────────────────────────────────────────────
    function openDrawer() {
        sidebar.classList.add('mobile-open');
        if (backdrop) backdrop.classList.add('active');
        document.body.style.overflow = 'hidden';
    }

    function closeDrawer() {
        sidebar.classList.remove('mobile-open');
        if (backdrop) backdrop.classList.remove('active');
        document.body.style.overflow = '';
    }

    if (hamburger) {
        hamburger.addEventListener('click', function () {
            if (!isMobile()) return;
            sidebar.classList.contains('mobile-open') ? closeDrawer() : openDrawer();
        });
    }

    if (backdrop) {
        backdrop.addEventListener('click', closeDrawer);
    }

    // Mobile drawer close button (X inside drawer header)
    var drawerCloseBtn = document.getElementById('mobileDrawerClose');
    if (drawerCloseBtn) {
        drawerCloseBtn.addEventListener('click', function () {
            if (isMobile()) closeDrawer();
        });
    }

    // Tapping any nav link closes the drawer on mobile
    sidebar.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () {
            if (isMobile()) closeDrawer();
        });
    });

    // ── Desktop collapsed state ───────────────────────────────────────────
    if (!isMobile()) {
        var saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'true')  sidebar.classList.add('collapsed');
        if (saved === 'false') sidebar.classList.remove('collapsed');
    }

    // Remove no-transition after first paint so saved state is instant
    requestAnimationFrame(function () {
        sidebar.classList.remove('no-transition');
    });

    if (toggleBtn) {
        toggleBtn.addEventListener('click', function () {
            if (isMobile()) return; // desktop-only

            sidebar.classList.toggle('collapsed');
            localStorage.setItem(STORAGE_KEY, sidebar.classList.contains('collapsed'));

            if (sidebar.classList.contains('collapsed')) {
                document.querySelectorAll('.sub-menu').forEach(function (m) { m.classList.remove('active'); });
                document.querySelectorAll('.ai-chevron-down-small').forEach(function (a) { a.classList.remove('rotate'); });
            }
        });
    }

    // ── Dropdown sub-menus ────────────────────────────────────────────────
    document.querySelectorAll('.dropdown-toggle').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var sub   = btn.nextElementSibling;
            var arrow = btn.querySelector('.ai-chevron-down-small');
            if (sub)   sub.classList.toggle('active');
            if (arrow) arrow.classList.toggle('rotate');
        });
    });

    // ── Active page highlight ─────────────────────────────────────────────
    // Normalise a path: strip trailing slash, but keep bare "/" as-is.
    function normalisePath(p) {
        return p === '/' ? '/' : p.replace(/\/+$/, '');
    }
    var currentPath = normalisePath(window.location.pathname);

    sidebar.querySelectorAll('a').forEach(function (link) {
        var href = link.getAttribute('href');
        if (!href || href.startsWith('http')) return; // skip external links

        var normHref = normalisePath(href.replace(/^\.\//, '/'));

        // Exact match OR current is a sub-path of href.
        // Never match '/' against everything — only the root page itself.
        var isActive = currentPath === normHref ||
            (normHref !== '/' && currentPath.startsWith(normHref + '/'));

        if (isActive) {
            var btn = link.querySelector('button');
            if (btn) btn.classList.add('active-page');
        }
    });

    // ── Resize: keep states consistent ───────────────────────────────────
    window.addEventListener('resize', function () {
        if (!isMobile()) {
            closeDrawer();
            var s = localStorage.getItem(STORAGE_KEY);
            if (s === 'true')  sidebar.classList.add('collapsed');
            if (s === 'false') sidebar.classList.remove('collapsed');
        } else {
            sidebar.classList.remove('collapsed');
        }
    });

    // ── Cursor-tracking glow on nav buttons ───────────────────────────────
    sidebar.querySelectorAll('ul li button').forEach(function (btn) {
        btn.addEventListener('mousemove', function (e) {
            var r = btn.getBoundingClientRect();
            btn.style.setProperty('--x', (e.clientX - r.left) + 'px');
            btn.style.setProperty('--y', (e.clientY - r.top)  + 'px');
        });
    });

    // ── Dark / Light theme toggle ─────────────────────────────────────
    var themeInput = document.getElementById('themeToggleInput');
    if (themeInput) {
        // Light = default = UNCHECKED (sun shown, original blue bg).
        // Dark  = CHECKED  (moon shown, rgb(0,10,34) bg).
        var savedTheme = localStorage.getItem('sidebarTheme') || 'light';
        if (savedTheme === 'dark') {
            themeInput.checked = true;
            document.documentElement.classList.add('dark-mode');
            document.body.classList.add('dark-mode');
        } else {
            themeInput.checked = false;
            document.documentElement.classList.remove('dark-mode');
            document.body.classList.remove('dark-mode');
        }

        themeInput.addEventListener('change', function () {
            if (themeInput.checked) {
                // Moon / dark mode — rgb(0,10,34)
                document.documentElement.classList.add('dark-mode');
                document.body.classList.add('dark-mode');
                localStorage.setItem('sidebarTheme', 'dark');
            } else {
                // Sun / light mode — original #0a19b4 blue
                document.documentElement.classList.remove('dark-mode');
                document.body.classList.remove('dark-mode');
                localStorage.setItem('sidebarTheme', 'light');
            }
        });
    }

    // ── Profile API fetch ─────────────────────────────────────────────────
    // userId was written by the inline EJS snippet in sidebar.ejs
    var userId = window.__sidebarUserId || '';
    if (!userId) return;

    fetch('/api/profile/' + userId)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
            if (!data || !data.user) return;
            var u = data.user;

            // Avatar — sidebar
            if (u.avatar) {
                var wrap = document.getElementById('sidebarAvatarWrap');
                if (wrap) {
                    wrap.style.background = 'none';
                    wrap.innerHTML = '<img src="' + u.avatar + '" style="width:100%;height:100%;border-radius:50%;object-fit:cover">';
                }
                // Avatar — mobile topbar
                var mobileAv = document.getElementById('mobileTopbarAvatar');
                if (mobileAv) {
                    mobileAv.innerHTML = '<img src="' + u.avatar + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
                }
                // Avatar — mobile drawer header
                var drawerAv = document.getElementById('mobileDrawerAvatar');
                if (drawerAv) {
                    var statusDot = drawerAv.querySelector('.status-user');
                    drawerAv.innerHTML = '<img src="' + u.avatar + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%">';
                    if (statusDot) drawerAv.appendChild(statusDot);
                }
            }

            // Display name
            var nameEl = document.getElementById('sidebarDisplayName');
            if (nameEl && u.displayName) nameEl.textContent = u.displayName;
            var drawerNameEl = document.getElementById('mobileDrawerName');
            if (drawerNameEl && u.displayName) drawerNameEl.textContent = u.displayName;

            // @Handle
            var handleEl = document.getElementById('sidebarHandle');
            if (handleEl) handleEl.textContent = '@' + (u.username || userId);
            var drawerHandleEl = document.getElementById('mobileDrawerHandle');
            if (drawerHandleEl) drawerHandleEl.textContent = '@' + (u.username || userId);

            // Admin / Mod nav item
            if (u.role === 'admin' || u.role === 'moderator') {
                var adminEl = document.getElementById('adminNavItem');
                if (adminEl) adminEl.style.display = '';
            }
        })
        .catch(function () {});

});