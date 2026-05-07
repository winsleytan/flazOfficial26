/* =============================================================================
   profile.js  –  FlazOfficial26 Profile Page
   All functions wired to profile.ejs buttons/inputs.
============================================================================= */
'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
let profilePage       = 1;
let profileTotalPages = 1;
let isLoadingPosts    = false;

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadProfilePosts(1);
});

// ═════════════════════════════════════════════════════════════════════════════
//  POSTS — load & render
// ═════════════════════════════════════════════════════════════════════════════
function loadProfilePosts(page) {
    if (isLoadingPosts) return;
    isLoadingPosts = true;

    const container    = document.getElementById('profilePostsContainer');
    const loadMoreWrap = document.getElementById('profileLoadMoreWrap');

    if (page === 1) {
        container.innerHTML = '<div class="loading-spinner"><i class="fa-solid fa-spinner fa-spin"></i> Loading posts...</div>';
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
                container.innerHTML = '<div class="loading-spinner" style="color:rgba(255,255,255,0.35)"><i class="fa-regular fa-face-meh"></i> No posts yet.</div>';
            }
            loadMoreWrap.style.display = 'none';
        } else {
            data.posts.forEach(post => container.insertAdjacentHTML('beforeend', buildProfilePostCard(post)));
            loadMoreWrap.style.display = profilePage < profileTotalPages ? 'block' : 'none';
        }
    })
    .catch(() => {
        container.innerHTML = '<div class="loading-spinner" style="color:rgba(255,255,255,0.35)">Failed to load posts.</div>';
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
        ? `<span><i class="fa-solid fa-pen-to-square" style="font-size:0.7rem"></i> edited</span>`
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

// Simple full-screen media preview
function previewMedia(src) {
    const existing = document.getElementById('profileMediaOverlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'profileMediaOverlay';
    overlay.style.cssText = [
        'position:fixed', 'inset:0', 'background:rgba(0,0,0,0.92)', 'z-index:9999',
        'display:flex', 'align-items:center', 'justify-content:center', 'cursor:pointer'
    ].join(';');
    overlay.innerHTML = `<img src="${esc(src)}" style="max-width:95vw;max-height:95vh;object-fit:contain;border-radius:10px">`;
    overlay.onclick = () => overlay.remove();
    document.body.appendChild(overlay);
}

// ═════════════════════════════════════════════════════════════════════════════
//  SAVE PROFILE  (display name + @username + bio + social links)
// ═════════════════════════════════════════════════════════════════════════════
function saveProfile() {
    if (IS_OWN !== 'true') return;

    const displayName = (document.getElementById('displayNameInput')?.value || '').trim();
    const username    = (document.getElementById('usernameInput')?.value    || '').trim();
    const bio         = document.getElementById('bioInput')?.value || '';

    // Basic username validation (client-side; server re-validates)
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

        // Live-update the handle display
        const handleEl = document.querySelector('.profile-handle');
        if (handleEl && username) handleEl.textContent = '@' + username;
    })
    .catch(() => showToast('Failed to save profile.', 'error'))
    .finally(() => {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Profile';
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
        showToast('Avatar image too large (max 2 MB).', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const dataUrl = e.target.result;

        // Optimistic preview
        const avatarEl = document.getElementById('profileAvatar');
        if (avatarEl) {
            avatarEl.innerHTML = `<img src="${dataUrl}" id="avatarImg"
                style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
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

    // Reset so the same file can be re-selected
    event.target.value = '';
}

// ═════════════════════════════════════════════════════════════════════════════
//  UPLOAD BANNER
// ═════════════════════════════════════════════════════════════════════════════
function uploadBanner(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (file.size > 4 * 1024 * 1024) {
        showToast('Banner image too large (max 4 MB).', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const dataUrl = e.target.result;

        // Optimistic preview
        const bannerEl = document.getElementById('profileBanner');
        if (bannerEl) {
            bannerEl.style.backgroundImage = `url('${dataUrl}')`;
            bannerEl.style.backgroundSize  = 'cover';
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
    const toast = document.createElement('div');
    toast.className   = 'toast' + (type === 'error' ? ' error' : '');
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity    = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 350);
    }, 3000);
}