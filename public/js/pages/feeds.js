/* =============================================================================
   feeds.js  –  FlazOfficial26 Community Hub
   All CSS class names match feeds.css exactly.
   Modals open/close via .open class (not inline style).
============================================================================= */
'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
let currentPage       = 1;
let totalPages        = 1;
let isLoadingPosts    = false;
let editingPostId     = null;
let pendingMediaFiles = [];      // { dataUrl, type }
let stories           = [];
let currentStoryIdx   = 0;
let storyAutoTimer    = null;
const STORY_DURATION  = 5000;   // ms

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadUserAvatar();
    loadStories();
    loadPosts(1);
    loadCommunityStats();
    initCharCounter();
});

// ─────────────────────────────────────────────────────────────────────────────
//  AVATAR
// ─────────────────────────────────────────────────────────────────────────────
function loadUserAvatar() {
    if (!IS_LOGGED_IN || IS_LOGGED_IN === 'false') return;
    fetch('/api/profile/' + CURRENT_USER, { credentials: 'same-origin' })
        .then(r => r.ok ? r.json() : null)
        .then(data => {
            if (!data?.user?.avatar) return;
            const av = data.user.avatar;
            const imgTag = `<img src="${av}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
            ['cpAvatarWrap', 'modalAvatarWrap'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = imgTag;
            });
        })
        .catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
//  CHAR COUNTER
// ─────────────────────────────────────────────────────────────────────────────
function initCharCounter() {
    const ta = document.getElementById('postContent');
    const cc = document.getElementById('charCount');
    if (ta && cc) ta.addEventListener('input', () => { cc.textContent = ta.value.length; });
}

// ─────────────────────────────────────────────────────────────────────────────
//  POSTS  –  load & render
// ─────────────────────────────────────────────────────────────────────────────
function loadPosts(page) {
    if (isLoadingPosts) return;
    isLoadingPosts = true;

    fetch(`/api/feeds/posts?page=${page}`, { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            currentPage = data.page;
            totalPages  = data.pages;

            const container    = document.getElementById('postsContainer');
            const emptyState   = document.getElementById('feedsEmptyState');
            const loadMoreWrap = document.getElementById('loadMoreWrap');

            if (page === 1) container.innerHTML = '';

            if (!data.posts || data.posts.length === 0) {
                if (page === 1) emptyState.style.display = 'flex';
                loadMoreWrap.style.display = 'none';
            } else {
                emptyState.style.display = 'none';
                data.posts.forEach(post => container.insertAdjacentHTML('beforeend', buildPostCard(post)));
                loadMoreWrap.style.display = currentPage < totalPages ? 'block' : 'none';
            }
        })
        .catch(() => showToast('Failed to load posts.', 'error'))
        .finally(() => { isLoadingPosts = false; });
}

function loadMorePosts() {
    if (currentPage < totalPages) loadPosts(currentPage + 1);
}

// ── Build post card HTML — class names match feeds.css exactly ────────────────
function buildPostCard(post) {
    const id       = post._id;
    const loggedIn = IS_LOGGED_IN !== 'false';
    const isOwner  = loggedIn && post.userId === CURRENT_USER;
    const isAdmin  = IS_ADMIN === 'true';
    const likes    = post.likes || [];
    const isLiked  = likes.includes(CURRENT_USER);
    const comments = post.comments || [];

    // Avatar
    const avatarHtml = post.userAvatar
        ? `<img src="${esc(post.userAvatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
        : `<i class="fa-solid fa-user" style="color:rgba(255,255,255,0.7)"></i>`;

    // Role badge — uses .post-role-badge.admin / .moderator from CSS
    const roleBadge = post.userRole === 'admin'
        ? ` <span class="post-role-badge admin"><i class="fa-solid fa-shield-halved"></i> Admin</span>`
        : post.userRole === 'moderator'
        ? ` <span class="post-role-badge moderator"><i class="fa-solid fa-star"></i> Mod</span>`
        : '';

    const editedTag = post.editedAt ? ` <span style="font-size:0.7rem;opacity:0.45">(edited)</span>` : '';

    // Media grid — CSS uses ".post-media-grid count-N"
    let mediaHtml = '';
    if (post.media && post.media.length > 0) {
        const n     = Math.min(post.media.length, 4);
        const items = post.media.slice(0, n).map(src => {
            if (src.startsWith('data:video')) {
                return `<video src="${esc(src)}" controls muted playsinline></video>`;
            }
            return `<img src="${esc(src)}" alt="media" onclick="openFullscreen('${esc(src)}')">`;
        }).join('');
        mediaHtml = `<div class="post-media-grid count-${n}">${items}</div>`;
    }

    // Comments
    const commentsHtml = comments.map(c => buildCommentHtml(id, c)).join('');

    // Dropdown menu — CSS uses .post-dropdown / .post-dropdown.open
    const menuHtml = (isOwner || isAdmin) ? `
        <div style="position:relative">
            <button class="post-menu-btn" onclick="togglePostMenu('${id}')">
                <i class="fa-solid fa-ellipsis"></i>
            </button>
            <div class="post-dropdown" id="menu-${id}">
                ${isOwner ? `<button onclick="editPost('${id}')"><i class="fa-solid fa-pen"></i> Edit</button>` : ''}
                <button class="danger" onclick="deletePost('${id}')"><i class="fa-solid fa-trash"></i> Delete</button>
            </div>
        </div>` : '';

    const reportBtn = loggedIn && !isOwner
        ? `<button class="post-menu-btn" onclick="openReportModal('${id}')" title="Report" style="margin-right:4px">
               <i class="fa-solid fa-flag" style="font-size:0.85rem"></i>
           </button>`
        : '';

    return `
<div class="post-card-feed" id="post-${id}">
    <div class="post-header-feed">
        <a href="/profile/${esc(post.userId)}" class="post-avatar" style="text-decoration:none;display:flex;align-items:center;justify-content:center">${avatarHtml}</a>
        <div class="post-author-info">
            <a href="/profile/${esc(post.userId)}" class="post-author-name" style="text-decoration:none;color:inherit;cursor:pointer">${esc(post.userDisplayName || post.userId)}${roleBadge}</a>
            <div class="post-author-meta">${timeAgo(post.createdAt)}${editedTag}</div>
        </div>
        <div style="display:flex;align-items:center;gap:2px">
            ${reportBtn}
            ${menuHtml}
        </div>
    </div>

    ${post.content ? `<div class="post-content-text">${esc(post.content)}</div>` : ''}
    ${mediaHtml}

    <div class="post-actions">
        <button class="post-action-btn ${isLiked ? 'liked' : ''}"
                onclick="likePost('${id}',this)"
                ${!loggedIn ? 'disabled title="Log in to like"' : ''}>
            <i class="fa-${isLiked ? 'solid' : 'regular'} fa-heart"></i>
            <span class="like-count">${likes.length}</span>
        </button>
        <button class="post-action-btn" onclick="toggleComments('${id}')">
            <i class="fa-regular fa-comment"></i>
            <span class="comment-count">${comments.length}</span>
        </button>
        <button class="post-action-btn" onclick="sharePost('${id}')">
            <i class="fa-solid fa-share-nodes"></i>
        </button>
    </div>

    <div class="post-comments-section" id="comments-${id}">
        <div id="comment-list-${id}">${commentsHtml}</div>
        ${loggedIn ? `
        <div class="comment-input-row">
            <input class="comment-input" id="comment-input-${id}"
                   placeholder="Write a comment…" maxlength="500"
                   onkeydown="handleCommentKey(event,'${id}')">
            <button class="comment-submit-btn" onclick="submitComment('${id}')">
                <i class="fa-solid fa-paper-plane"></i>
            </button>
        </div>` : ''}
    </div>
</div>`;
}

// Single comment HTML — class names match feeds.css exactly
function buildCommentHtml(postId, c) {
    const isOwner    = IS_LOGGED_IN !== 'false' && c.userId === CURRENT_USER;
    const canDelete  = isOwner || IS_ADMIN === 'true';
    const avatarHtml = c.userAvatar
        ? `<img src="${esc(c.userAvatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
        : `<i class="fa-solid fa-user" style="font-size:0.75rem;color:rgba(255,255,255,0.7)"></i>`;
    return `
<div class="comment-item" id="comment-${c._id}">
    <div class="comment-avatar">${avatarHtml}</div>
    <div class="comment-bubble">
        <div class="comment-author">${esc(c.userDisplayName || c.userId)}</div>
        <div class="comment-text">${esc(c.content)}</div>
        <div class="comment-time">${timeAgo(c.createdAt)}</div>
    </div>
    ${canDelete ? `<button class="comment-delete-btn" onclick="deleteComment('${postId}','${c._id}')" title="Delete">
        <i class="fa-solid fa-xmark"></i></button>` : ''}
</div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
//  LIKE
// ─────────────────────────────────────────────────────────────────────────────
function likePost(postId, btn) {
    if (btn.disabled) return;
    btn.disabled = true;

    const icon     = btn.querySelector('i');
    const countEl  = btn.querySelector('.like-count');
    const wasLiked = btn.classList.contains('liked');
    const oldCount = parseInt(countEl?.textContent || '0', 10);

    // ── Optimistic update: apply immediately before server responds ──────────
    if (wasLiked) {
        btn.classList.remove('liked');
        if (icon) icon.className = 'fa-regular fa-heart';
        if (countEl) countEl.textContent = Math.max(0, oldCount - 1);
    } else {
        btn.classList.add('liked');
        if (icon) icon.className = 'fa-solid fa-heart';
        if (countEl) countEl.textContent = oldCount + 1;
    }

    fetch(`/api/feeds/posts/${postId}/like`, {
        method: 'POST',
        credentials: 'same-origin'
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) {
            // Server rejected the action — revert the optimistic change
            _revertLike(btn, icon, countEl, wasLiked, oldCount);
            showToast(data.error, 'error');
            return;
        }
        // Sync with the authoritative server count (handles edge cases like
        // double-clicks from another tab, etc.)
        if (data.liked) {
            btn.classList.add('liked');
            if (icon) icon.className = 'fa-solid fa-heart';
        } else {
            btn.classList.remove('liked');
            if (icon) icon.className = 'fa-regular fa-heart';
        }
        if (countEl) countEl.textContent = data.count;
    })
    .catch(() => {
        // Network / JSON parse error — revert
        _revertLike(btn, icon, countEl, wasLiked, oldCount);
        showToast('Could not reach the server. Please try again.', 'error');
    })
    .finally(() => { btn.disabled = false; });
}

function _revertLike(btn, icon, countEl, wasLiked, oldCount) {
    if (wasLiked) {
        btn.classList.add('liked');
        if (icon) icon.className = 'fa-solid fa-heart';
    } else {
        btn.classList.remove('liked');
        if (icon) icon.className = 'fa-regular fa-heart';
    }
    if (countEl) countEl.textContent = oldCount;
}


// ─────────────────────────────────────────────────────────────────────────────
//  COMMENTS
// ─────────────────────────────────────────────────────────────────────────────
function toggleComments(postId) {
    // CSS: .post-comments-section.open { display: block }
    const box = document.getElementById(`comments-${postId}`);
    if (box) box.classList.toggle('open');
}

function handleCommentKey(e, postId) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitComment(postId); }
}

function submitComment(postId) {
    const input = document.getElementById(`comment-input-${postId}`);
    if (!input || !input.value.trim()) return;
    const content = input.value.trim();

    fetch(`/api/feeds/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ content })
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showToast(data.error, 'error'); return; }
        const list = document.getElementById(`comment-list-${postId}`);
        if (list) list.insertAdjacentHTML('beforeend', buildCommentHtml(postId, data.comment));
        input.value = '';
        const card = document.getElementById(`post-${postId}`);
        const cc   = card?.querySelector('.comment-count');
        if (cc) cc.textContent = parseInt(cc.textContent || 0) + 1;
    })
    .catch(() => showToast('Failed to post comment.', 'error'));
}

function deleteComment(postId, cid) {
    if (!confirm('Delete this comment?')) return;
    fetch(`/api/feeds/posts/${postId}/comments/${cid}`, { method: 'DELETE', credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            if (data.error) { showToast(data.error, 'error'); return; }
            document.getElementById(`comment-${cid}`)?.remove();
            const card = document.getElementById(`post-${postId}`);
            const cc   = card?.querySelector('.comment-count');
            if (cc) cc.textContent = Math.max(0, parseInt(cc.textContent || 1) - 1);
        })
        .catch(() => showToast('Failed to delete comment.', 'error'));
}

// ─────────────────────────────────────────────────────────────────────────────
//  POST DROPDOWN MENU
// ─────────────────────────────────────────────────────────────────────────────
function togglePostMenu(postId) {
    // CSS: .post-dropdown.open { display: block }
    const menu = document.getElementById(`menu-${postId}`);
    if (!menu) return;
    document.querySelectorAll('.post-dropdown').forEach(m => { if (m !== menu) m.classList.remove('open'); });
    menu.classList.toggle('open');
}

document.addEventListener('click', e => {
    if (!e.target.closest('.post-menu-btn') && !e.target.closest('.post-dropdown')) {
        document.querySelectorAll('.post-dropdown').forEach(m => m.classList.remove('open'));
    }
});

// ─────────────────────────────────────────────────────────────────────────────
//  EDIT / DELETE / SHARE POST
// ─────────────────────────────────────────────────────────────────────────────
function editPost(postId) {
    const card    = document.getElementById(`post-${postId}`);
    const content = card?.querySelector('.post-content-text')?.textContent?.trim() || '';
    document.getElementById('postContent').value = content;
    document.getElementById('charCount').textContent = content.length;
    document.getElementById('editPostId').value = postId;
    document.getElementById('mediaPreviewGrid').innerHTML = '';
    document.getElementById('postError').style.display = 'none';
    document.querySelector('#postModal .modal-header h3').textContent = 'Edit Post';
    pendingMediaFiles = [];
    editingPostId     = postId;
    openModal('postModal');
    document.getElementById(`menu-${postId}`)?.classList.remove('open');
}

function deletePost(postId) {
    if (!confirm('Delete this post?')) return;
    fetch(`/api/feeds/posts/${postId}`, { method: 'DELETE', credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            if (data.error) { showToast(data.error, 'error'); return; }
            const card = document.getElementById(`post-${postId}`);
            if (card) {
                card.style.opacity    = '0';
                card.style.transition = 'opacity 0.3s';
                setTimeout(() => card.remove(), 300);
            }
            showToast('Post deleted.', 'success');
        })
        .catch(() => showToast('Failed to delete.', 'error'));
}

function sharePost(postId) {
    const url = `${location.origin}/feeds#post-${postId}`;
    if (navigator.share) {
        navigator.share({ title: 'FlazOfficial – Post', url }).catch(() => {});
    } else {
        navigator.clipboard?.writeText(url)
            .then(() => showToast('Link copied!', 'success'))
            .catch(() => window.prompt('Copy this link:', url));
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  POST CREATION MODAL
// ─────────────────────────────────────────────────────────────────────────────
function openPostModal(type) {
    editingPostId = null;
    document.getElementById('editPostId').value       = '';
    document.getElementById('postContent').value      = '';
    document.getElementById('charCount').textContent  = '0';
    document.getElementById('mediaPreviewGrid').innerHTML = '';
    document.getElementById('postError').style.display   = 'none';
    document.querySelector('#postModal .modal-header h3').textContent = 'Create Post';
    pendingMediaFiles = [];
    openModal('postModal');
    if (type === 'photo') setTimeout(() => document.getElementById('mediaInput').click(), 200);
    else setTimeout(() => document.getElementById('postContent').focus(), 200);
}

function closePostModal(event) {
    if (event && event.target !== document.getElementById('postModal')) return;
    closeModal('postModal');
}

// ── Media upload ──────────────────────────────────────────────────────────────
function handleMediaUpload(event) {
    const files = Array.from(event.target.files);
    const grid  = document.getElementById('mediaPreviewGrid');
    const MAX   = 4;

    files.forEach(file => {
        if (pendingMediaFiles.length >= MAX) { showPostError(`Max ${MAX} files.`); return; }
        const reader = new FileReader();
        reader.onload = e => {
            const dataUrl = e.target.result;
            pendingMediaFiles.push({ dataUrl, type: file.type });

            const wrap  = document.createElement('div');
            wrap.className = 'media-preview-item';

            const thumb = file.type.startsWith('video')
                ? Object.assign(document.createElement('video'), { src: dataUrl, muted: true })
                : Object.assign(document.createElement('img'),   { src: dataUrl, alt: 'preview' });

            // CSS class is "media-preview-remove"
            const rm = document.createElement('button');
            rm.className = 'media-preview-remove';
            rm.innerHTML = '<i class="fa-solid fa-xmark"></i>';
            rm.onclick   = () => {
                const idx = pendingMediaFiles.findIndex(f => f.dataUrl === dataUrl);
                if (idx > -1) pendingMediaFiles.splice(idx, 1);
                wrap.remove();
            };

            wrap.appendChild(thumb);
            wrap.appendChild(rm);
            grid.appendChild(wrap);
        };
        reader.readAsDataURL(file);
    });
    event.target.value = '';
}

// ── Submit post ───────────────────────────────────────────────────────────────
function submitPost() {
    const content = document.getElementById('postContent').value.trim();
    const postId  = document.getElementById('editPostId').value;

    if (!content && pendingMediaFiles.length === 0) {
        showPostError('Write something or attach a file.');
        return;
    }

    const btn     = document.getElementById('submitPostBtn');
    btn.disabled  = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Posting…';

    const media  = pendingMediaFiles.map(f => f.dataUrl);
    const isEdit = !!postId;

    fetch(isEdit ? `/api/feeds/posts/${postId}` : '/api/feeds/posts', {
        method:  isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ content, media })
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showPostError(data.error); return; }
        closeModal('postModal');
        if (isEdit) {
            const card = document.getElementById(`post-${postId}`);
            if (card) {
                const ct = card.querySelector('.post-content-text');
                if (ct) ct.textContent = content;
                const meta = card.querySelector('.post-author-meta');
                if (meta && !meta.querySelector('.edited-marker')) {
                    const tag = document.createElement('span');
                    tag.className   = 'edited-marker';
                    tag.style.cssText = 'font-size:0.7rem;opacity:0.45';
                    tag.textContent = ' (edited)';
                    meta.appendChild(tag);
                }
            }
            showToast('Post updated!', 'success');
        } else {
            document.getElementById('postsContainer').insertAdjacentHTML('afterbegin', buildPostCard(data.post));
            document.getElementById('feedsEmptyState').style.display = 'none';
            showToast('Post shared!', 'success');
        }
    })
    .catch(() => showPostError('Something went wrong. Try again.'))
    .finally(() => {
        btn.disabled  = false;
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Post';
    });
}

function showPostError(msg) {
    const el = document.getElementById('postError');
    el.textContent    = msg;
    el.style.display  = 'block';
}

// ─────────────────────────────────────────────────────────────────────────────
//  STORIES
// ─────────────────────────────────────────────────────────────────────────────
function loadStories() {
    fetch('/api/feeds/stories', { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => { stories = data.stories || []; renderStoryRow(); })
        .catch(() => {});
}

function renderStoryRow() {
    const scroll = document.getElementById('storiesScroll');
    scroll.innerHTML = '';

    // "Add story" item — CSS has .story-add-btn as standalone circle div
    if (IS_LOGGED_IN !== 'false') {
        scroll.insertAdjacentHTML('beforeend', `
            <div class="story-item" onclick="openStoryModal()">
                <div class="story-add-btn">
                    <i class="fa-solid fa-plus"></i>
                </div>
                <span class="story-username">Your Story</span>
            </div>`);
    }

    stories.forEach((s, idx) => {
        // CSS structure: .story-ring > .story-inner > img / icon
        const innerHtml = s.userAvatar
            ? `<img src="${esc(s.userAvatar)}" alt="avatar">`
            : `<i class="fa-solid fa-user story-avatar-icon"></i>`;

        scroll.insertAdjacentHTML('beforeend', `
            <div class="story-item" onclick="openStoryViewer(${idx})">
                <div class="story-ring">
                    <div class="story-inner">${innerHtml}</div>
                </div>
                <span class="story-username">${esc(s.userDisplayName || s.userId)}</span>
            </div>`);
    });

    if (stories.length === 0 && (IS_LOGGED_IN === 'false' || !IS_LOGGED_IN)) {
        scroll.insertAdjacentHTML('beforeend',
            `<span style="color:rgba(255,255,255,0.35);font-size:0.82rem;align-self:center;padding:0 8px">No stories yet.</span>`);
    }
}

// ── Story creation modal ──────────────────────────────────────────────────────
let pendingStoryData = null;

function openStoryModal() {
    pendingStoryData = null;
    document.getElementById('storyInput').value     = '';
    document.getElementById('storyCaption').value   = '';
    document.getElementById('storyPreview').innerHTML = '';
    document.getElementById('storyPreview').style.display  = 'none';
    document.getElementById('storyUploadArea').style.display = '';
    openModal('storyModal');
}

function closeStoryModal(event) {
    if (event && event.target !== document.getElementById('storyModal')) return;
    closeModal('storyModal');
}

function handleStoryUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
        pendingStoryData = e.target.result;
        document.getElementById('storyUploadArea').style.display = 'none';
        const preview = document.getElementById('storyPreview');
        preview.style.display = 'block';
        preview.innerHTML = file.type.startsWith('video')
            ? `<video src="${pendingStoryData}" style="max-width:100%;max-height:220px;border-radius:10px" controls muted playsinline></video>`
            : `<img src="${pendingStoryData}" style="max-width:100%;max-height:220px;border-radius:10px;object-fit:contain">`;
    };
    reader.readAsDataURL(file);
}

function submitStory() {
    if (!pendingStoryData) { showToast('Please select an image or video first.', 'error'); return; }
    const caption = document.getElementById('storyCaption').value.trim();
    const btn     = document.getElementById('submitStoryBtn');
    btn.disabled  = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sharing…';

    fetch('/api/feeds/stories', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ media: pendingStoryData, caption })
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) { showToast(data.error, 'error'); return; }
        closeModal('storyModal');
        showToast('Story shared!', 'success');
        loadStories();
    })
    .catch(() => showToast('Failed to share story.', 'error'))
    .finally(() => {
        btn.disabled  = false;
        btn.innerHTML = '<i class="fa-solid fa-circle-plus"></i> Share Story';
    });
}

// ── Story viewer ──────────────────────────────────────────────────────────────
function openStoryViewer(idx) {
    if (!stories.length) return;
    currentStoryIdx = idx;
    // CSS: .story-viewer-backdrop.open { display: flex }
    document.getElementById('storyViewer').classList.add('open');
    document.body.style.overflow = 'hidden';
    showStorySlide(currentStoryIdx);
    markStoryViewed(stories[currentStoryIdx]._id);
}

function closeStoryViewer() {
    clearTimeout(storyAutoTimer);
    document.getElementById('storyViewer').classList.remove('open');
    document.body.style.overflow = '';
    document.getElementById('storyViewerContent').innerHTML = '';
}

function showStorySlide(idx) {
    clearTimeout(storyAutoTimer);
    const s = stories[idx];
    if (!s) { closeStoryViewer(); return; }

    const avatarHtml = s.userAvatar
        ? `<img src="${esc(s.userAvatar)}" style="width:36px;height:36px;border-radius:50%;object-fit:cover">`
        : `<i class="fa-solid fa-user" style="color:rgba(255,255,255,0.8)"></i>`;

    document.getElementById('storyViewerHeader').innerHTML = `
        <div style="display:flex;align-items:center;gap:10px">
            <div style="width:36px;height:36px;border-radius:50%;overflow:hidden;
                        background:rgba(255,255,255,0.15);display:flex;align-items:center;justify-content:center">
                ${avatarHtml}
            </div>
            <div>
                <div style="font-weight:700;font-size:0.88rem">${esc(s.userDisplayName || s.userId)}</div>
                <div style="font-size:0.72rem;opacity:0.55">${timeAgo(s.createdAt)}</div>
            </div>
        </div>
        <div style="font-size:0.78rem;opacity:0.45">${idx + 1} / ${stories.length}</div>`;

    // Content fills the .story-viewer-box (CSS: img/video width/height 100% object-fit:cover)
    const content = document.getElementById('storyViewerContent');
    content.style.cssText = 'width:100%;height:100%;position:absolute;inset:0;';
    if (s.media?.startsWith('data:video')) {
        content.innerHTML = `<video src="${esc(s.media)}" style="width:100%;height:100%;object-fit:cover" autoplay muted playsinline></video>`;
    } else {
        content.innerHTML = `<img src="${esc(s.media)}" style="width:100%;height:100%;object-fit:cover" alt="story">`;
    }

    document.getElementById('storyViewerCaption').textContent = s.caption || '';

    // Progress bar
    const fill = document.getElementById('storyProgressFill');
    fill.style.transition = 'none';
    fill.style.width = '0%';
    requestAnimationFrame(() => {
        fill.style.transition = `width ${STORY_DURATION}ms linear`;
        fill.style.width = '100%';
    });

    storyAutoTimer = setTimeout(() => nextStory(), STORY_DURATION);
}

function prevStory() {
    if (currentStoryIdx > 0) {
        currentStoryIdx--;
        showStorySlide(currentStoryIdx);
        markStoryViewed(stories[currentStoryIdx]._id);
    }
}

function nextStory() {
    if (currentStoryIdx < stories.length - 1) {
        currentStoryIdx++;
        showStorySlide(currentStoryIdx);
        markStoryViewed(stories[currentStoryIdx]._id);
    } else {
        closeStoryViewer();
    }
}

function markStoryViewed(storyId) {
    if (IS_LOGGED_IN === 'false') return;
    fetch(`/api/feeds/stories/${storyId}/view`, { method: 'POST', credentials: 'same-origin' }).catch(() => {});
}

// ─────────────────────────────────────────────────────────────────────────────
//  REPORT MODAL
// ─────────────────────────────────────────────────────────────────────────────
function openReportModal(postId) {
    document.getElementById('reportPostId').value = postId;
    openModal('reportModal');
}

function closeReportModal(event) {
    if (event && event.target !== document.getElementById('reportModal')) return;
    closeModal('reportModal');
}

function submitReport(reason) {
    const postId = document.getElementById('reportPostId').value;
    if (!postId) return;
    fetch(`/api/feeds/posts/${postId}/report`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason })
    })
    .then(r => r.json())
    .then(data => {
        closeModal('reportModal');
        if (data.error) { showToast(data.error, 'error'); return; }
        showToast('Report submitted. Thanks!', 'success');
    })
    .catch(() => showToast('Failed to submit report.', 'error'));
}

// ─────────────────────────────────────────────────────────────────────────────
//  COMMUNITY STATS
// ─────────────────────────────────────────────────────────────────────────────
function loadCommunityStats() {
    fetch('/api/feeds/posts?page=1', { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            const el = document.getElementById('csPosts');
            if (el && data.total != null) el.textContent = data.total;
        })
        .catch(() => {});

    if (IS_ADMIN === 'true') {
        fetch('/api/admin/stats', { credentials: 'same-origin' })
            .then(r => r.json())
            .then(data => {
                const uel = document.getElementById('csUsers');
                const pel = document.getElementById('csPosts');
                if (uel) uel.textContent = data.userCount ?? '—';
                if (pel) pel.textContent = data.postCount ?? '—';
            })
            .catch(() => {});
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  FULLSCREEN IMAGE PREVIEW
// ─────────────────────────────────────────────────────────────────────────────
function openFullscreen(src) {
    const el  = document.getElementById('mediaFullscreen');
    const img = document.getElementById('fullscreenImg');
    if (!el || !img) return;
    img.src           = src;
    el.style.display  = 'flex';
}

// ─────────────────────────────────────────────────────────────────────────────
//  MODAL HELPERS  — toggle .open class to match CSS
// ─────────────────────────────────────────────────────────────────────────────
function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    document.body.style.overflow = 'hidden';
}

function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    document.body.style.overflow = '';
}

// ESC to close any open modal
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    ['postModal', 'storyModal', 'reportModal'].forEach(closeModal);
    if (document.getElementById('storyViewer')?.classList.contains('open')) closeStoryViewer();
    const fs = document.getElementById('mediaFullscreen');
    if (fs && fs.style.display !== 'none') fs.style.display = 'none';
});

// ─────────────────────────────────────────────────────────────────────────────
//  UTILITIES
// ─────────────────────────────────────────────────────────────────────────────
function esc(s) {
    if (!s) return '';
    return String(s)
        .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function timeAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
    if (diff < 60)     return 'just now';
    if (diff < 3600)   return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400)  return Math.floor(diff / 3600) + 'h ago';
    if (diff < 604800) return Math.floor(diff / 86400) + 'd ago';
    return new Date(dateStr).toLocaleDateString();
}

// ── Toast  — uses .toast-notification / .toast-notification.error from CSS ────
function showToast(msg, type = 'info') {
    const toast       = document.createElement('div');
    toast.className   = 'toast-notification' + (type === 'error' ? ' error' : '');
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity    = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 350);
    }, 3200);
}