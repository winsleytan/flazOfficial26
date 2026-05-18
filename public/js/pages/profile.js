/* =============================================================================
   profile.js  –  FlazOfficial26 Profile Page  (Redesigned)
   Wired to the new profile.ejs / profile.css
============================================================================= */
'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
let profilePage       = 1;
let profileTotalPages = 1;
let isLoadingPosts    = false;

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadProfilePosts(1);
    applyStatusUI();
});


// ═════════════════════════════════════════════════════════════════════════════
//  TABS
// ═════════════════════════════════════════════════════════════════════════════
function switchTab(tabId, btn) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    const panel = document.getElementById('tab-' + tabId);
    if (panel) panel.classList.add('active');
    if (btn) btn.classList.add('active');
}


// ═════════════════════════════════════════════════════════════════════════════
//  POSTS — load & render
// ═════════════════════════════════════════════════════════════════════════════
function loadProfilePosts(page) {
    if (isLoadingPosts) return;
    isLoadingPosts = true;

    const container    = document.getElementById('profilePostsContainer');
    const loadMoreWrap = document.getElementById('profileLoadMoreWrap');

    if (page === 1) {
        container.innerHTML = '<div class="loading-spinner"><i class="fa-solid fa-spinner fa-spin"></i> Loading posts…</div>';
    }

    fetch(`/api/feeds/posts?userId=${encodeURIComponent(PROFILE_USER_ID)}&page=${page}`, {
        credentials: 'same-origin'
    })
    .then(r => r.json())
    .then(data => {
        profilePage       = data.page;
        profileTotalPages = data.pages;

        if (page === 1) container.innerHTML = '';

        // Update post count stat
        const countEl = document.getElementById('postCountDisplay');
        if (countEl && data.total != null) countEl.textContent = data.total;

        if (!data.posts || data.posts.length === 0) {
            if (page === 1) {
                container.innerHTML = '<div class="loading-spinner" style="color:rgba(255,255,255,0.25)"><i class="fa-regular fa-face-meh"></i>&nbsp; No posts yet.</div>';
            }
            loadMoreWrap.style.display = 'none';
        } else {
            data.posts.forEach(post => container.insertAdjacentHTML('beforeend', buildProfilePostCard(post)));
            loadMoreWrap.style.display = profilePage < profileTotalPages ? 'block' : 'none';
        }
    })
    .catch(() => {
        container.innerHTML = '<div class="loading-spinner" style="color:rgba(255,255,255,0.25)">Failed to load posts.</div>';
    })
    .finally(() => { isLoadingPosts = false; });
}

function loadMorePosts() {
    if (profilePage < profileTotalPages) loadProfilePosts(profilePage + 1);
}

// ── Build compact post card ───────────────────────────────────────────────────
function buildProfilePostCard(post) {
    const id = post._id;

    let mediaHtml = '';
    if (post.media && post.media.length > 0) {
        const items = post.media.slice(0, 4).map(src => {
            if (src.startsWith('data:video') || src.includes('.mp4')) {
                return `<video src="${esc(src)}" controls muted playsinline></video>`;
            }
            return `<img src="${esc(src)}" alt="media" onclick="previewMedia('${esc(src)}')">`;
        }).join('');
        mediaHtml = `<div class="profile-post-media">${items}</div>`;
    }

    const editedTag = post.editedAt
        ? `<span><i class="fa-solid fa-pen-to-square" style="font-size:0.65rem"></i> edited</span>`
        : '';

    return `
<div class="profile-post-card" id="profile-post-${id}">
    ${post.content ? `<div class="profile-post-text">${esc(post.content)}</div>` : ''}
    ${mediaHtml}
    <div class="profile-post-meta">
        <span><i class="fa-regular fa-heart"></i> ${(post.likes || []).length}</span>
        <span><i class="fa-regular fa-comment"></i> ${(post.comments || []).length}</span>
        <span><i class="fa-regular fa-clock"></i> ${timeAgo(post.createdAt)}</span>
        ${editedTag}
    </div>
</div>`;
}

// ── Full-screen media preview ─────────────────────────────────────────────────
function previewMedia(src) {
    const existing = document.getElementById('profileMediaOverlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'profileMediaOverlay';
    overlay.style.cssText = [
        'position:fixed', 'inset:0', 'background:rgba(0,0,0,0.92)', 'z-index:99999',
        'display:flex', 'align-items:center', 'justify-content:center', 'cursor:zoom-out'
    ].join(';');
    overlay.innerHTML = `
        <img src="${esc(src)}"
             style="max-width:95vw;max-height:95vh;object-fit:contain;border-radius:12px;box-shadow:0 30px 80px rgba(0,0,0,0.7)">
        <button onclick="document.getElementById('profileMediaOverlay').remove()"
                style="position:absolute;top:20px;right:20px;background:rgba(0,0,0,0.6);border:1px solid rgba(255,255,255,0.2);
                       color:white;width:40px;height:40px;border-radius:50%;font-size:1.1rem;cursor:pointer;backdrop-filter:blur(8px)">
            <i class="fa-solid fa-xmark"></i>
        </button>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}


// ═════════════════════════════════════════════════════════════════════════════
//  EDIT PROFILE MODAL
// ═════════════════════════════════════════════════════════════════════════════
function openEditModal() {
    const overlay = document.getElementById('editModalOverlay');
    if (!overlay) return;
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeEditModal(e) {
    // If triggered by overlay click, only close if clicking the overlay itself
    if (e && e.target !== document.getElementById('editModalOverlay')) return;
    const overlay = document.getElementById('editModalOverlay');
    if (!overlay) return;
    overlay.classList.remove('open');
    document.body.style.overflow = '';
}

// Close on Escape
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeEditModal();
});


// ═════════════════════════════════════════════════════════════════════════════
//  SAVE PROFILE
// ═════════════════════════════════════════════════════════════════════════════
function saveProfile() {
    if (IS_OWN !== 'true') return;

    const displayName = (document.getElementById('displayNameInput')?.value || '').trim();
    const username    = (document.getElementById('usernameInput')?.value    || '').trim();
    const bio         = (document.getElementById('bioInput')?.value         || '');

    if (username && !/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
        showToast('Username must be 3–30 characters: letters, numbers, underscores only.', 'error');
        return;
    }

    const socialLinks = {
        discord:   (document.getElementById('socialDiscord')?.value   || '').trim(),
        github:    (document.getElementById('socialGithub')?.value    || '').trim(),
        youtube:   (document.getElementById('socialYoutube')?.value   || '').trim(),
        twitter:   (document.getElementById('socialTwitter')?.value   || '').trim(),
        instagram: (document.getElementById('socialInstagram')?.value || '').trim(),
    };

    const btn = document.getElementById('saveProfileBtn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…';
    }

    fetch('/api/profile/update', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ displayName, username, bio, socialLinks })
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showToast(data.error, 'error'); return; }
        showToast('Profile saved!', 'success');

        // Live-update view elements
        if (displayName) {
            const nameEl = document.getElementById('viewDisplayName');
            if (nameEl) nameEl.textContent = displayName;
        }
        if (username) {
            const handleEl = document.getElementById('viewHandle');
            if (handleEl) handleEl.textContent = '@' + username;
        }
        if (bio !== undefined) {
            const bioEl = document.getElementById('viewBio');
            if (bioEl) bioEl.textContent = bio || '';
        }

        // Close modal after short delay
        setTimeout(() => closeEditModal(), 800);
    })
    .catch(() => showToast('Failed to save profile.', 'error'))
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Changes';
        }
    });
}


// ═════════════════════════════════════════════════════════════════════════════
//  UPLOAD AVATAR
// ═════════════════════════════════════════════════════════════════════════════
function uploadAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
        showToast('Avatar too large (max 2 MB).', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const dataUrl = e.target.result;

        // Optimistic preview
        const avatarEl = document.getElementById('profileAvatar');
        if (avatarEl) {
            avatarEl.innerHTML = `<img src="${dataUrl}" id="avatarImg" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
        }

        fetch('/api/profile/avatar', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ avatar: dataUrl })
        })
        .then(r => r.json())
        .then(data => {
            if (data.error) { showToast(data.error, 'error'); return; }
            showToast('Avatar updated!', 'success');
        })
        .catch(() => showToast('Failed to upload avatar.', 'error'));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
}


// ═════════════════════════════════════════════════════════════════════════════
//  UPLOAD BANNER  (fixed)
// ═════════════════════════════════════════════════════════════════════════════
function uploadBanner(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (file.size > 4 * 1024 * 1024) {
        showToast('Banner too large (max 4 MB).', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const dataUrl = e.target.result;

        // Immediate optimistic preview
        const bannerEl = document.getElementById('profileBanner');
        if (bannerEl) {
            bannerEl.style.backgroundImage    = `url('${dataUrl}')`;
            bannerEl.style.backgroundSize     = 'cover';
            bannerEl.style.backgroundPosition = 'center';
        }

        fetch('/api/profile/update', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ banner: dataUrl })
        })
        .then(r => r.json())
        .then(data => {
            if (data.error) { showToast(data.error, 'error'); return; }
            showToast('Banner updated!', 'success');
        })
        .catch(() => showToast('Failed to upload banner.', 'error'));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
}


// ═════════════════════════════════════════════════════════════════════════════
//  STATUS  — set + persist
// ═════════════════════════════════════════════════════════════════════════════
/**
 * Maps status key → { dot color, label }
 */
const STATUS_MAP = {
    available: { color: '#22c55e', label: 'Available' },
    dnd:       { color: '#ef4444', label: 'Do Not Disturb' },
    writing:   { color: '#f59e0b', label: 'Writing…' },
};

function applyStatusUI() {
    const ringEl   = document.getElementById('statusRingEl');
    const dotEl    = document.getElementById('statusDotEl');
    const textEl   = document.getElementById('statusTextEl');
    if (!ringEl) return;

    const status   = ringEl.dataset.status || 'available';
    const statusTxt = textEl?.textContent || STATUS_MAP[status]?.label || status;

    // Apply dot color to status pill
    if (dotEl) dotEl.style.background = STATUS_MAP[status]?.color || '#22c55e';

    // Highlight active status option button (own profile)
    document.querySelectorAll('.status-opt').forEach(btn => btn.classList.remove('active'));
    const activeOpt = document.querySelector(`.status-opt.${status}`);
    if (activeOpt) activeOpt.classList.add('active');
}

function setStatus(type) {
    if (IS_OWN !== 'true') return;

    let statusKey  = type;
    let statusText = STATUS_MAP[type]?.label || type;

    if (type === 'custom') {
        const val = (document.getElementById('customStatusInput')?.value || '').trim();
        if (!val) { showToast('Please type a custom status first.', 'error'); return; }
        statusText = val;
        statusKey  = 'custom';
    }

    // Optimistic UI
    const ringEl = document.getElementById('statusRingEl');
    const dotEl  = document.getElementById('statusDotEl');
    const textEl = document.getElementById('statusTextEl');

    if (ringEl) ringEl.dataset.status = statusKey;
    if (dotEl)  dotEl.style.background = STATUS_MAP[statusKey]?.color || '#8b5cf6';
    if (textEl) textEl.textContent = statusText;

    document.querySelectorAll('.status-opt').forEach(b => b.classList.remove('active'));
    const activeOpt = document.querySelector(`.status-opt.${statusKey}`);
    if (activeOpt) activeOpt.classList.add('active');

    // Persist to server
    fetch('/api/profile/status', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: statusKey, statusText })
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showToast(data.error, 'error'); return; }
        showToast('Status updated!', 'success');
    })
    .catch(() => showToast('Failed to update status.', 'error'));
}


// ═════════════════════════════════════════════════════════════════════════════
//  ADMIN ACTIONS
// ═════════════════════════════════════════════════════════════════════════════
function adminAction(action, userId) {
    const labels = { ban: 'Ban', unban: 'Unban', mute: 'Mute 24h', unmute: 'Unmute' };
    const label  = labels[action] || action;
    if (!confirm(`${label} user @${userId}?`)) return;

    const endpoints = {
        ban:    `/api/admin/users/${encodeURIComponent(userId)}/ban`,
        unban:  `/api/admin/users/${encodeURIComponent(userId)}/unban`,
        mute:   `/api/admin/users/${encodeURIComponent(userId)}/mute`,
        unmute: `/api/admin/users/${encodeURIComponent(userId)}/unmute`,
    };

    fetch(endpoints[action], {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({})
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showToast(data.error, 'error'); return; }
        showToast(`User ${label}ned successfully.`, 'success');
        setTimeout(() => location.reload(), 1400);
    })
    .catch(() => showToast('Action failed. Please try again.', 'error'));
}


// ═════════════════════════════════════════════════════════════════════════════
//  UTILITIES
// ═════════════════════════════════════════════════════════════════════════════
function esc(s) {
    if (!s) return '';
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function timeAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (diff < 60)     return 'just now';
    if (diff < 3600)   return Math.floor(diff / 60)   + 'm ago';
    if (diff < 86400)  return Math.floor(diff / 3600)  + 'h ago';
    if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
    return new Date(dateStr).toLocaleDateString();
}

function showToast(msg, type = 'info') {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const icons = { success: '✓', error: '✕', info: 'ℹ' };
    const toast = document.createElement('div');
    toast.className   = `toast ${type}`;
    toast.innerHTML   = `<span style="font-weight:700">${icons[type] || ''}</span> ${msg}`;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity    = '0';
        toast.style.transform  = 'translateY(12px)';
        toast.style.transition = 'opacity 0.3s, transform 0.3s';
        setTimeout(() => toast.remove(), 350);
    }, 3000);
}

function copyToClipboard(text) {
    navigator.clipboard?.writeText(text)
        .then(() => showToast('Copied to clipboard!', 'success'))
        .catch(() => showToast('Could not copy.', 'error'));
}