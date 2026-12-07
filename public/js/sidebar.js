// Apply saved theme + pinned state immediately to prevent a flash.
// Default = light (#0a19b4). Dark mode adds html.dark-mode + body.dark-mode.
(function () {
    try {
        if (localStorage.getItem('sidebarTheme') === 'dark') {
            document.documentElement.classList.add('dark-mode');
            if (document.body) document.body.classList.add('dark-mode');
        }
        // This script sits after the sidebar markup, so the element already exists.
        var sb = document.querySelector('.sidebar');
        if (sb && window.innerWidth > 768 && localStorage.getItem('sidebarPinned') === 'true') {
            sb.classList.add('pinned');
        }
    } catch (e) {}
})();

// sidebar.js — sidebar behaviour:
//   • desktop: slim rail by default, opens on hover, optional pin ("[" key)
//   • desktop: a highlight glides between items; labels slide in with a stagger
//   • mobile: top-sheet drawer
// The EJS-dependent user ID is passed via window.__sidebarUserId (set inline in sidebar.ejs).

document.addEventListener('DOMContentLoaded', function () {

    var sidebar    = document.querySelector('.sidebar');
    var backdrop   = document.getElementById('sidebarBackdrop');
    var hamburger  = document.getElementById('mobileHamburger');
    var pinBtn     = document.getElementById('toggleSidebar');
    var topbar     = document.querySelector('.mobile-topbar');
    var glider     = sidebar ? sidebar.querySelector('.sb-glider') : null;
    var PIN_KEY    = 'sidebarPinned';

    if (!sidebar) return; // partial not included on this page

    var HOVER_IN  = 90;    // ms the cursor must rest before the rail opens (ignores fly-bys)
    var HOVER_OUT = 220;   // ms grace before it closes again

    function isMobile() { return window.innerWidth <= 768; }
    function isPinned() { return sidebar.classList.contains('pinned'); }

    function closeSubmenus() {
        document.querySelectorAll('.sub-menu').forEach(function (m) { m.classList.remove('active'); });
        document.querySelectorAll('.ai-chevron-down-small').forEach(function (a) { a.classList.remove('rotate'); });
        document.querySelectorAll('.dropdown-toggle').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    }

    // ── Label stagger: each item gets an index (CSS turns it into a delay) ──
    sidebar.querySelectorAll('.sb-nav > ul > li, .theme-row, .sb-link').forEach(function (el, i) {
        el.style.setProperty('--i', i + 1);
    });

    // ── Mobile drawer ─────────────────────────────────────────────────────
    function openDrawer() {
        sidebar.classList.add('mobile-open');
        if (backdrop) backdrop.classList.add('active');
        if (topbar) topbar.classList.remove('is-hidden');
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
    if (backdrop) backdrop.addEventListener('click', closeDrawer);

    var drawerCloseBtn = document.getElementById('mobileDrawerClose');
    if (drawerCloseBtn) {
        drawerCloseBtn.addEventListener('click', function () { if (isMobile()) closeDrawer(); });
    }

    sidebar.querySelectorAll('a').forEach(function (link) {
        link.addEventListener('click', function () { if (isMobile()) closeDrawer(); });
    });

    // Remove no-transition after first paint so the saved state appears instantly
    requestAnimationFrame(function () {
        sidebar.classList.remove('no-transition');
        // Page reloaded with the cursor already over the rail → open it
        if (!isMobile() && sidebar.matches(':hover')) sidebar.classList.add('expanded');
    });

    // ── Desktop: open on hover, close on leave ────────────────────────────
    var openTimer, closeTimer;

    function hoverOpen() {
        clearTimeout(closeTimer);
        openTimer = setTimeout(function () { sidebar.classList.add('expanded'); }, HOVER_IN);
    }

    function hoverClose() {
        clearTimeout(openTimer);
        closeTimer = setTimeout(function () {
            sidebar.classList.remove('expanded');
            if (!isPinned()) closeSubmenus();
        }, HOVER_OUT);
    }

    sidebar.addEventListener('pointerenter', function (e) {
        if (isMobile() || e.pointerType === 'touch') return;
        hoverOpen();
    });
    sidebar.addEventListener('pointerleave', function (e) {
        if (isMobile() || e.pointerType === 'touch') return;
        hoverClose();
        hideGlider();
    });

    // Touch screens wider than 768px have no hover: tap the rail to open, tap outside to close
    document.addEventListener('pointerdown', function (e) {
        if (isMobile()) return;
        if (sidebar.contains(e.target)) {
            if (e.pointerType === 'touch') {
                clearTimeout(closeTimer);
                sidebar.classList.add('expanded');
            }
        } else if (sidebar.classList.contains('expanded')) {
            clearTimeout(openTimer);
            sidebar.classList.remove('expanded');
            if (!isPinned()) closeSubmenus();
        }
    });

    // ── Gliding hover highlight ───────────────────────────────────────────
    var gliderOn = false;

    function moveGlider(el) {
        if (!glider || isMobile()) return;
        var sr = sidebar.getBoundingClientRect();
        var r  = el.getBoundingClientRect();
        var y  = r.top - sr.top + sidebar.scrollTop;

        if (!gliderOn) {
            // first hover after being hidden: appear in place instead of sliding from the old spot
            glider.style.transition = 'none';
            glider.style.height = r.height + 'px';
            glider.style.transform = 'translateY(' + y + 'px)';
            void glider.offsetWidth;
            glider.style.transition = '';
        } else {
            glider.style.height = r.height + 'px';
            glider.style.transform = 'translateY(' + y + 'px)';
        }
        glider.classList.add('on');
        gliderOn = true;
    }

    function hideGlider() {
        if (!glider) return;
        glider.classList.remove('on');
        gliderOn = false;
    }

    sidebar.querySelectorAll(
        '.sb-nav > ul > li > button, .sb-nav > ul > li > a > button, .theme-row, .sb-link'
    ).forEach(function (el) {
        el.addEventListener('pointerenter', function (e) {
            if (e.pointerType === 'touch') return;
            moveGlider(el);
        });
        el.addEventListener('focusin', function () { moveGlider(el); });
        el.addEventListener('focusout', hideGlider);
    });

    // Header, profile card and sub-menu items have their own hover styles
    sidebar.querySelectorAll('.sb-head, .topSidebar, .sub-menu').forEach(function (el) {
        el.addEventListener('pointerenter', hideGlider);
    });

    // ── Pin button (desktop) ──────────────────────────────────────────────
    function setPinned(on) {
        sidebar.classList.toggle('pinned', on);
        try { localStorage.setItem(PIN_KEY, on ? 'true' : 'false'); } catch (e) {}
        if (pinBtn) {
            pinBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
            pinBtn.title = on ? 'Unpin sidebar  ( [ )' : 'Pin sidebar open  ( [ )';
        }
        if (!on && !sidebar.classList.contains('expanded')) closeSubmenus();
    }

    if (pinBtn) {
        setPinned(isPinned()); // sync aria/title with the state applied at the top
        pinBtn.addEventListener('click', function () {
            if (isMobile()) return;
            setPinned(!isPinned());
        });
    }

    // "[" toggles the pin from anywhere (ignored while typing)
    document.addEventListener('keydown', function (e) {
        if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || isMobile()) return;
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        setPinned(!isPinned());
    });

    // ── Dropdown sub-menus (one open at a time) ───────────────────────────
    document.querySelectorAll('.dropdown-toggle').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var sub   = btn.nextElementSibling;
            var arrow = btn.querySelector('.ai-chevron-down-small');
            var open  = !!sub && !sub.classList.contains('active');

            closeSubmenus();
            if (sub)   sub.classList.toggle('active', open);
            if (arrow) arrow.classList.toggle('rotate', open);
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    });

    // ── Active page highlight ─────────────────────────────────────────────
    function normalisePath(p) {
        return p === '/' ? '/' : p.replace(/\/+$/, '');
    }
    var currentPath = normalisePath(window.location.pathname);

    sidebar.querySelectorAll('.sb-nav a').forEach(function (link) {
        var href = link.getAttribute('href');
        if (!href || href.startsWith('http')) return;

        var normHref = normalisePath(href.replace(/^\.\//, '/'));
        var isActive = currentPath === normHref ||
            (normHref !== '/' && currentPath.startsWith(normHref + '/'));

        if (isActive) {
            var b = link.querySelector('button');
            if (b) b.classList.add('active-page');
        }
    });

    // ── Resize: keep states consistent ───────────────────────────────────
    window.addEventListener('resize', function () {
        if (!isMobile()) {
            closeDrawer();
            if (topbar) topbar.classList.remove('is-hidden');
            var wantPinned = false;
            try { wantPinned = localStorage.getItem(PIN_KEY) === 'true'; } catch (e) {}
            sidebar.classList.toggle('pinned', wantPinned);
        } else {
            sidebar.classList.remove('pinned', 'expanded');
            hideGlider();
        }
    });

    // ── Mobile: hide the top bar while scrolling down, show on scroll up ──
    var MOBILE_HIDE = 80;
    var DELTA_MIN   = 6;
    var lastY       = window.pageYOffset || 0;
    var ticking     = false;

    function handleScroll() {
        ticking = false;
        if (!isMobile() || !topbar) return;

        var y  = Math.max(0, window.pageYOffset || 0);
        var dy = y - lastY;

        if (sidebar.classList.contains('mobile-open') || y < MOBILE_HIDE) {
            topbar.classList.remove('is-hidden');
        } else if (dy > DELTA_MIN) {
            topbar.classList.add('is-hidden');
        } else if (dy < -DELTA_MIN) {
            topbar.classList.remove('is-hidden');
        }

        if (Math.abs(dy) >= DELTA_MIN || y < MOBILE_HIDE) lastY = y;
    }

    window.addEventListener('scroll', function () {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(handleScroll);
        }
    }, { passive: true });

    // ── Dark / Light theme toggle ─────────────────────────────────────────
    var themeInput = document.getElementById('themeToggleInput');
    if (themeInput) {
        var savedTheme = 'light';
        try { savedTheme = localStorage.getItem('sidebarTheme') || 'light'; } catch (e) {}
        themeInput.checked = savedTheme === 'dark';
        document.documentElement.classList.toggle('dark-mode', savedTheme === 'dark');
        document.body.classList.toggle('dark-mode', savedTheme === 'dark');

        themeInput.addEventListener('change', function () {
            var dark = themeInput.checked;
            document.documentElement.classList.toggle('dark-mode', dark);
            document.body.classList.toggle('dark-mode', dark);
            try { localStorage.setItem('sidebarTheme', dark ? 'dark' : 'light'); } catch (e) {}
        });
    }

    // ── Profile API fetch ─────────────────────────────────────────────────
    var userId = window.__sidebarUserId || '';
    if (!userId) return;

    function avatarImg(src) {
        var img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%';
        return img;
    }

    fetch('/api/profile/' + encodeURIComponent(userId))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
            if (!data || !data.user) return;
            var u = data.user;

            if (u.avatar) {
                var wrap = document.getElementById('sidebarAvatarWrap');
                if (wrap) {
                    wrap.style.background = 'none';
                    wrap.textContent = '';
                    wrap.appendChild(avatarImg(u.avatar));
                }

                var mobileAv = document.getElementById('mobileTopbarAvatar');
                if (mobileAv) {
                    mobileAv.textContent = '';
                    mobileAv.appendChild(avatarImg(u.avatar));
                }

                var drawerAv = document.getElementById('mobileDrawerAvatar');
                if (drawerAv) {
                    // keep the status dot, replace everything else
                    Array.prototype.slice.call(drawerAv.children).forEach(function (c) {
                        if (!c.classList.contains('status-user')) drawerAv.removeChild(c);
                    });
                    drawerAv.insertBefore(avatarImg(u.avatar), drawerAv.firstChild);
                }
            }

            var nameEl = document.getElementById('sidebarDisplayName');
            if (nameEl && u.displayName) nameEl.textContent = u.displayName;
            var drawerNameEl = document.getElementById('mobileDrawerName');
            if (drawerNameEl && u.displayName) drawerNameEl.textContent = u.displayName;

            var handle = '@' + (u.username || userId);
            var handleEl = document.getElementById('sidebarHandle');
            if (handleEl) handleEl.textContent = handle;
            var drawerHandleEl = document.getElementById('mobileDrawerHandle');
            if (drawerHandleEl) drawerHandleEl.textContent = handle;

            if (u.role === 'admin' || u.role === 'moderator') {
                var adminEl = document.getElementById('adminNavItem');
                if (adminEl) adminEl.style.display = '';
            }
        })
        .catch(function () {});

});