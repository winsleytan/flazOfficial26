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
let pendingUrlItems   = [];      // { url, label }
let stories           = [];
let currentStoryIdx   = 0;
let storyAutoTimer    = null;
let currentSort       = 'latest';
const STORY_DURATION  = 5000;   // ms

// ── Boot ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadUserAvatar();
    loadStories();
    loadPosts(1);
    loadCommunityStats();
    loadTrending();
    initCharCounter();
});

// ─────────────────────────────────────────────────────────────────────────────
//  LOGIN GUARD  — show modal when guest tries to interact
// ─────────────────────────────────────────────────────────────────────────────
function requireLogin(action) {
    if (IS_LOGGED_IN !== 'false' && IS_LOGGED_IN) return true;
    openLoginModal(action);
    return false;
}

function openLoginModal(action) {
    const messages = {
        like:    'Like posts and show the community some love.',
        comment: 'Join the conversation and leave a comment.',
        post:    'Share your thoughts, photos, and videos.',
        story:   'Share a story that disappears after 24 hours.',
        default: 'Log in to interact with the community.'
    };
    const desc = messages[action] || messages.default;
    document.getElementById('loginRequiredDesc').textContent = desc;
    openModal('loginRequiredModal');
}

function closeLoginModal(event) {
    if (event && event.target !== document.getElementById('loginRequiredModal')) return;
    closeModal('loginRequiredModal');
}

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
    if (ta && cc) {
        ta.addEventListener('input', () => {
            cc.textContent = ta.value.length;
            cc.style.color = ta.value.length > 1800 ? '#f87171' : 'rgba(255,255,255,0.3)';
        });
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  FEED SORT TABS
// ─────────────────────────────────────────────────────────────────────────────
function switchSort(sort) {
    if (currentSort === sort) return;
    currentSort = sort;

    document.querySelectorAll('.sort-tab').forEach(t => t.classList.remove('active'));
    const tab = document.getElementById(`tab-${sort}`);
    if (tab) tab.classList.add('active');

    currentPage = 1;
    loadPosts(1);
}

// ─────────────────────────────────────────────────────────────────────────────
//  FEED LOADING PROGRESS BAR
// ─────────────────────────────────────────────────────────────────────────────
let _loadBarTimer  = null;
let _loadBarPct    = 0;

function startLoadBar() {
    const bar    = document.getElementById('feedLoadBar');
    const fill   = document.getElementById('feedLoadBarFill');
    const pctEl  = document.getElementById('feedLoadPct');
    if (!bar || !fill) return;

    clearInterval(_loadBarTimer);
    _loadBarPct = 0;
    bar.classList.remove('done');
    bar.classList.add('loading');
    fill.style.width = '0%';
    if (pctEl) { pctEl.textContent = '0%'; pctEl.classList.add('visible'); }

    // Crawl: fast to 35%, slow from 35-85%
    _loadBarTimer = setInterval(() => {
        if (_loadBarPct < 35)       _loadBarPct += 4;
        else if (_loadBarPct < 70)  _loadBarPct += 1.2;
        else if (_loadBarPct < 85)  _loadBarPct += 0.4;
        fill.style.width = _loadBarPct + '%';
        if (pctEl) pctEl.textContent = Math.round(_loadBarPct) + '%';
    }, 80);
}

function finishLoadBar() {
    const bar   = document.getElementById('feedLoadBar');
    const fill  = document.getElementById('feedLoadBarFill');
    const pctEl = document.getElementById('feedLoadPct');
    clearInterval(_loadBarTimer);
    if (!bar || !fill) return;
    _loadBarPct = 100;
    fill.style.width = '100%';
    if (pctEl) { pctEl.textContent = '100%'; }
    bar.classList.add('done');
    setTimeout(() => {
        bar.classList.remove('loading', 'done');
        fill.style.width = '0%';
        if (pctEl) { pctEl.textContent = ''; pctEl.classList.remove('visible'); }
    }, 700);
}

// ── Post skeleton HTML ────────────────────────────────────────────────────────
function buildPostSkeleton() {
    return `<div class="post-skeleton">
        <div class="post-skeleton-header">
            <div class="post-skeleton-avatar"></div>
            <div class="post-skeleton-meta">
                <div class="post-skeleton-name"></div>
                <div class="post-skeleton-time"></div>
            </div>
        </div>
        <div class="post-skeleton-line"></div>
        <div class="post-skeleton-line short"></div>
        <div class="post-skeleton-line shorter"></div>
        <div class="post-skeleton-actions">
            <div class="post-skeleton-action-pill"></div>
            <div class="post-skeleton-action-pill"></div>
            <div class="post-skeleton-action-pill"></div>
            <div class="post-skeleton-action-pill"></div>
        </div>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
//  POSTS  –  load & render
// ─────────────────────────────────────────────────────────────────────────────
function loadPosts(page) {
    if (isLoadingPosts) return;
    isLoadingPosts = true;

    const container    = document.getElementById('postsContainer');
    const emptyState   = document.getElementById('feedsEmptyState');
    const loadMoreWrap = document.getElementById('loadMoreWrap');

    // Show skeletons and start progress bar on first page load / tab switch
    if (page === 1) {
        if (emptyState) emptyState.style.display = 'none';
        if (loadMoreWrap) loadMoreWrap.style.display = 'none';
        if (container) container.innerHTML = buildPostSkeleton() + buildPostSkeleton() + buildPostSkeleton();
        startLoadBar();
    }

    let url = `/api/feeds/posts?page=${page}`;
    if (currentSort === 'hot')   url += '&sort=hot';
    if (currentSort === 'media') url += '&sort=media';

    fetch(url, { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            currentPage = data.page;
            totalPages  = data.pages;

            if (page === 1) container.innerHTML = '';

            if (!data.posts || data.posts.length === 0) {
                if (page === 1) emptyState.style.display = 'flex';
                loadMoreWrap.style.display = 'none';
            } else {
                emptyState.style.display = 'none';
                data.posts.forEach((post, i) => {
                    const el = document.createElement('div');
                    el.innerHTML = buildPostCard(post);
                    const card = el.firstElementChild;
                    // Stagger animation delay
                    if (page === 1) card.style.animationDelay = `${i * 0.05}s`;
                    container.appendChild(card);
                });
                loadMoreWrap.style.display = currentPage < totalPages ? 'block' : 'none';
            }
        })
        .catch(() => showToast('Failed to load posts.', 'error'))
        .finally(() => {
            isLoadingPosts = false;
            finishLoadBar();
        });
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
    const bookmarks = getBookmarks();
    const isBookmarked = bookmarks.includes(id);

    // Avatar
    const avatarHtml = post.userAvatar
        ? `<img src="${esc(post.userAvatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
        : `<i class="fa-solid fa-user" style="color:rgba(255,255,255,0.7)"></i>`;

    // Role badge
    const roleBadge = post.userRole === 'admin'
        ? ` <span class="post-role-badge admin"><i class="fa-solid fa-shield-halved"></i> Admin</span>`
        : post.userRole === 'moderator'
        ? ` <span class="post-role-badge moderator"><i class="fa-solid fa-star"></i> Mod</span>`
        : '';

    const editedTag = post.editedAt ? ` <span style="font-size:0.7rem;opacity:0.4">(edited)</span>` : '';

    // Media grid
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

    // Dropdown menu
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
        ? `<button class="post-menu-btn" onclick="openReportModal('${id}','${esc(post.userId)}')" title="Report">
               <i class="fa-solid fa-flag" style="font-size:0.82rem"></i>
           </button>`
        : '';

    // URL attachments rendering
    let urlsHtml = '';
    if (post.urls && post.urls.length > 0) {
        const links = post.urls.map(u => {
            const label = u.label || u.url;
            const safeUrl = esc(u.url);
            const safeLabel = esc(label);
            return `<a class="post-url-chip" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
                <i class="fa-solid fa-link"></i>
                <span class="post-url-label">${safeLabel}</span>
                <i class="fa-solid fa-arrow-up-right-from-square post-url-ext"></i>
            </a>`;
        }).join('');
        urlsHtml = `<div class="post-url-list">${links}</div>`;
    }

    // Comment input — guests see a "Log in to comment" prompt
    const commentInputHtml = loggedIn
        ? `<div class="comment-input-row">
               <input class="comment-input" id="comment-input-${id}"
                      placeholder="Write a comment…" maxlength="500"
                      onkeydown="handleCommentKey(event,'${id}')">
               <button class="comment-submit-btn" id="comment-btn-${id}" onclick="submitComment('${id}')">
                   <i class="fa-solid fa-paper-plane"></i>
               </button>
           </div>`
        : `<button class="comment-input-row" onclick="openLoginModal('comment')"
               style="background:rgba(255,255,255,0.03);border:1px dashed rgba(255,255,255,0.1);border-radius:20px;
                      padding:8px 16px;color:rgba(255,255,255,0.3);font-size:0.82rem;cursor:pointer;width:100%;
                      display:flex;align-items:center;gap:8px;margin-top:10px;font-family:inherit;transition:0.2s"
               onmouseover="this.style.borderColor='rgba(59,130,246,0.3)'"
               onmouseout="this.style.borderColor='rgba(255,255,255,0.1)'">
               <i class="fa-solid fa-lock" style="font-size:0.75rem"></i> Log in to comment
           </button>`;

    return `
<div class="post-card-feed" id="post-${id}">
    <div class="post-header-feed">
        <a href="/profile/${esc(post.userId)}" class="post-avatar" style="text-decoration:none">${avatarHtml}</a>
        <div class="post-author-info">
            <a href="/profile/${esc(post.userId)}" class="post-author-name">${esc(post.userDisplayName || post.userId)}${roleBadge}</a>
            <div class="post-author-meta">${timeAgo(post.createdAt)}${editedTag}</div>
        </div>
        <div style="display:flex;align-items:center;gap:2px">
            ${reportBtn}
            ${menuHtml}
        </div>
    </div>

    ${post.content ? `<div class="post-content-text">${esc(post.content)}</div>` : ''}
    ${mediaHtml}
    ${urlsHtml}

    <div class="post-actions">
        <button class="post-action-btn ${isLiked ? 'liked' : ''}"
                onclick="likePost('${id}',this)"
                title="${loggedIn ? (isLiked ? 'Unlike' : 'Like') : 'Log in to like'}"
                style="${isLiked ? 'color:#f43f5e' : ''}">
            <i class="fa-${isLiked ? 'solid' : 'regular'} fa-heart" style="${isLiked ? 'filter:drop-shadow(0 0 4px rgba(244,63,94,0.5))' : ''}"></i>
            <span class="like-count">${likes.length}</span>
        </button>
        <button class="post-action-btn" onclick="handleCommentClick('${id}')">
            <i class="fa-regular fa-comment"></i>
            <span class="comment-count">${comments.length}</span>
        </button>
        <button class="post-action-btn ${isBookmarked ? 'bookmarked' : ''}"
                onclick="toggleBookmark('${id}',this)"
                title="${isBookmarked ? 'Remove bookmark' : 'Bookmark'}">
            <i class="fa-${isBookmarked ? 'solid' : 'regular'} fa-bookmark"></i>
        </button>
        <button class="post-action-btn share-btn" onclick="sharePost('${id}')" title="Share">
            <i class="fa-solid fa-share-nodes"></i>
        </button>
    </div>

    <div class="post-comments-section" id="comments-${id}">
        <div id="comment-list-${id}">${commentsHtml}</div>
        ${commentInputHtml}
    </div>
</div>`;
}

// Single comment HTML
function buildCommentHtml(postId, c) {
    const isOwner   = IS_LOGGED_IN !== 'false' && c.userId === CURRENT_USER;
    const canDelete = isOwner || IS_ADMIN === 'true';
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
//  LIKE  (with animation + login guard)
// ─────────────────────────────────────────────────────────────────────────────
function likePost(postId, btn) {
    if (!requireLogin('like')) return;
    if (btn.disabled) return;
    btn.disabled = true;

    const icon     = btn.querySelector('i');
    const countEl  = btn.querySelector('.like-count');
    const wasLiked = btn.classList.contains('liked');
    const oldCount = parseInt(countEl?.textContent || '0', 10);

    // Optimistic update
    if (wasLiked) {
        btn.classList.remove('liked');
        if (icon) icon.className = 'fa-regular fa-heart';
        if (countEl) countEl.textContent = Math.max(0, oldCount - 1);
    } else {
        btn.classList.add('liked');
        if (icon) icon.className = 'fa-solid fa-heart';
        if (countEl) countEl.textContent = oldCount + 1;
        // Trigger heart pop animation
        triggerHeartAnimation(btn);
    }

    fetch(`/api/feeds/posts/${postId}/like`, {
        method: 'POST',
        credentials: 'same-origin'
    })
    .then(r => r.json())
    .then(data => {
        if (data.error) {
            _revertLike(btn, icon, countEl, wasLiked, oldCount);
            showToast(data.error, 'error');
            return;
        }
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
        _revertLike(btn, icon, countEl, wasLiked, oldCount);
        showToast('Could not reach the server. Please try again.', 'error');
    })
    .finally(() => { btn.disabled = false; });
}

function triggerHeartAnimation(btn) {
    // Heart pop
    btn.classList.remove('heart-pop');
    // Force reflow
    void btn.offsetWidth;
    btn.classList.add('heart-pop');
    btn.addEventListener('animationend', () => btn.classList.remove('heart-pop'), { once: true });

    // Floating particles
    const particles = ['❤️', '💖', '✨', '💕'];
    for (let i = 0; i < 5; i++) {
        const p = document.createElement('span');
        p.className = 'like-particle';
        p.textContent = particles[Math.floor(Math.random() * particles.length)];
        const angle = (Math.random() * 280 - 140) * (Math.PI / 180);
        const dist  = 28 + Math.random() * 26;
        p.style.setProperty('--tx', `${Math.cos(angle) * dist}px`);
        p.style.setProperty('--ty', `${Math.sin(angle) * dist - 20}px`);
        p.style.left = '50%';
        p.style.top  = '50%';
        p.style.transform = 'translate(-50%, -50%)';
        p.style.animationDelay = `${i * 0.04}s`;
        btn.appendChild(p);
        setTimeout(() => p.remove(), 700);
    }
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
//  BOOKMARKS  (client-side, stored in localStorage)
// ─────────────────────────────────────────────────────────────────────────────
function getBookmarks() {
    try { return JSON.parse(localStorage.getItem('flaz_bookmarks') || '[]'); }
    catch { return []; }
}

function saveBookmarks(arr) {
    try { localStorage.setItem('flaz_bookmarks', JSON.stringify(arr)); } catch {}
}

function toggleBookmark(postId, btn) {
    if (!requireLogin('bookmark')) return;
    const bookmarks = getBookmarks();
    const idx = bookmarks.indexOf(postId);
    if (idx > -1) {
        bookmarks.splice(idx, 1);
        btn.classList.remove('bookmarked');
        btn.querySelector('i').className = 'fa-regular fa-bookmark';
        showToast('Bookmark removed.', 'info');
    } else {
        bookmarks.push(postId);
        btn.classList.add('bookmarked');
        btn.querySelector('i').className = 'fa-solid fa-bookmark';
        showToast('Post bookmarked!', 'success');
    }
    saveBookmarks(bookmarks);
}

// ─────────────────────────────────────────────────────────────────────────────
//  COMMENTS
// ─────────────────────────────────────────────────────────────────────────────
function handleCommentClick(postId) {
    if (!requireLogin('comment')) return;
    toggleComments(postId);
}

function toggleComments(postId) {
    const box = document.getElementById(`comments-${postId}`);
    if (box) {
        box.classList.toggle('open');
        if (box.classList.contains('open')) {
            const input = document.getElementById(`comment-input-${postId}`);
            if (input) setTimeout(() => input.focus(), 150);
        }
    }
}

function handleCommentKey(e, postId) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitComment(postId); }
}

function submitComment(postId) {
    if (!requireLogin('comment')) return;
    const input = document.getElementById(`comment-input-${postId}`);
    const btn   = document.getElementById(`comment-btn-${postId}`);
    if (!input || !input.value.trim()) {
        if (input) {
            input.classList.add('comment-input-shake');
            input.addEventListener('animationend', () => input.classList.remove('comment-input-shake'), { once: true });
        }
        return;
    }
    const content = input.value.trim();

    // Loading state
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    }
    input.disabled = true;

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
        if (list) {
            const el = document.createElement('div');
            el.innerHTML = buildCommentHtml(postId, data.comment);
            const node = el.firstElementChild;
            node.classList.add('comment-slide-in');
            list.appendChild(node);
        }
        input.value = '';
        const card = document.getElementById(`post-${postId}`);
        const cc   = card?.querySelector('.comment-count');
        if (cc) cc.textContent = parseInt(cc.textContent || 0) + 1;
        // Success pulse on button
        if (btn) {
            btn.innerHTML = '<i class="fa-solid fa-check"></i>';
            btn.classList.add('comment-btn-success');
            setTimeout(() => {
                btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>';
                btn.classList.remove('comment-btn-success');
            }, 1000);
        }
    })
    .catch(() => showToast('Failed to post comment.', 'error'))
    .finally(() => {
        if (btn) { btn.disabled = false; }
        input.disabled = false;
        if (!btn || !btn.classList.contains('comment-btn-success')) {
            if (btn) btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>';
        }
    });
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
    document.getElementById('urlAttachList').innerHTML    = '';
    document.getElementById('postError').style.display    = 'none';
    cancelAddUrl();
    document.querySelector('#postModal .modal-header h3').textContent = 'Edit Post';
    pendingMediaFiles = [];
    pendingUrlItems   = [];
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
                card.style.transition = 'opacity 0.3s, transform 0.3s';
                card.style.opacity    = '0';
                card.style.transform  = 'scale(0.97)';
                setTimeout(() => card.remove(), 320);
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
            .then(() => showToast('🔗 Link copied!', 'success'))
            .catch(() => window.prompt('Copy this link:', url));
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  URL ATTACHMENTS
// ─────────────────────────────────────────────────────────────────────────────
function openAddUrlRow() {
    const row = document.getElementById('addUrlRow');
    const btn = document.getElementById('addUrlBtn');
    if (row) { row.style.display = 'flex'; }
    if (btn) { btn.style.background = 'rgba(59,130,246,0.2)'; btn.style.color = '#93c5fd'; }
    setTimeout(() => document.getElementById('urlInput')?.focus(), 100);
}

function cancelAddUrl() {
    const row = document.getElementById('addUrlRow');
    const btn = document.getElementById('addUrlBtn');
    if (row) { row.style.display = 'none'; }
    if (btn) { btn.style.background = ''; btn.style.color = ''; }
    const ui = document.getElementById('urlInput');
    const li = document.getElementById('urlLabelInput');
    if (ui) ui.value = '';
    if (li) li.value = '';
}

function confirmAddUrl() {
    const urlEl   = document.getElementById('urlInput');
    const labelEl = document.getElementById('urlLabelInput');
    const rawUrl  = urlEl?.value.trim();
    if (!rawUrl) { urlEl?.focus(); return; }

    let finalUrl = rawUrl;
    if (!/^https?:\/\//i.test(finalUrl)) finalUrl = 'https://' + finalUrl;

    const label = labelEl?.value.trim() || '';
    pendingUrlItems.push({ url: finalUrl, label });
    renderUrlAttachList();
    cancelAddUrl();
}

function renderUrlAttachList() {
    const list = document.getElementById('urlAttachList');
    if (!list) return;
    list.innerHTML = pendingUrlItems.map((u, i) => {
        const displayLabel = u.label || u.url;
        return `<div class="url-attach-chip">
            <i class="fa-solid fa-link"></i>
            <span class="url-chip-label" title="${esc(u.url)}">${esc(displayLabel)}</span>
            <button class="url-chip-remove" onclick="removeUrlItem(${i})" title="Remove"><i class="fa-solid fa-xmark"></i></button>
        </div>`;
    }).join('');
}

function removeUrlItem(index) {
    pendingUrlItems.splice(index, 1);
    renderUrlAttachList();
}

// ─────────────────────────────────────────────────────────────────────────────
//  POST CREATION MODAL  (login-guarded)
// ─────────────────────────────────────────────────────────────────────────────
function openPostModal(type) {
    if (!requireLogin('post')) return;
    editingPostId = null;
    pendingUrlItems = [];
    document.getElementById('editPostId').value            = '';
    document.getElementById('postContent').value           = '';
    document.getElementById('charCount').textContent       = '0';
    document.getElementById('mediaPreviewGrid').innerHTML  = '';
    document.getElementById('urlAttachList').innerHTML     = '';
    document.getElementById('postError').style.display     = 'none';
    cancelAddUrl();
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
        body: JSON.stringify({ content, media, urls: pendingUrlItems })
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
                    tag.style.cssText = 'font-size:0.7rem;opacity:0.4';
                    tag.textContent = ' (edited)';
                    meta.appendChild(tag);
                }
            }
            showToast('Post updated!', 'success');
        } else {
            const el = document.createElement('div');
            el.innerHTML = buildPostCard(data.post);
            const card = el.firstElementChild;
            const container = document.getElementById('postsContainer');
            container.insertBefore(card, container.firstChild);
            document.getElementById('feedsEmptyState').style.display = 'none';
            showToast('Post shared! 🎉', 'success');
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

    if (IS_LOGGED_IN !== 'false') {
        scroll.insertAdjacentHTML('beforeend', `
            <div class="story-item" onclick="openStoryModal()">
                <div class="story-add-btn"><i class="fa-solid fa-plus"></i></div>
                <span class="story-username">Your Story</span>
            </div>`);
    }

    stories.forEach((s, idx) => {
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

    if (stories.length === 0 && IS_LOGGED_IN === 'false') {
        scroll.insertAdjacentHTML('beforeend',
            `<span style="color:rgba(255,255,255,0.3);font-size:0.82rem;align-self:center;padding:0 8px">No stories yet.</span>`);
    }
}

// ── Story creation modal ──────────────────────────────────────────────────────
let pendingStoryData = null;

function openStoryModal() {
    if (!requireLogin('story')) return;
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
        showToast('Story shared! 📸', 'success');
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
                <div style="font-size:0.72rem;opacity:0.5">${timeAgo(s.createdAt)}</div>
            </div>
        </div>
        <div style="font-size:0.78rem;opacity:0.4">${idx + 1} / ${stories.length}</div>`;

    const content = document.getElementById('storyViewerContent');
    content.style.cssText = 'width:100%;height:100%;position:absolute;inset:0;';
    if (s.media?.startsWith('data:video')) {
        content.innerHTML = `<video src="${esc(s.media)}" style="width:100%;height:100%;object-fit:cover" autoplay muted playsinline></video>`;
    } else {
        content.innerHTML = `<img src="${esc(s.media)}" style="width:100%;height:100%;object-fit:cover" alt="story">`;
    }

    document.getElementById('storyViewerCaption').textContent = s.caption || '';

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
let _selectedReportReason = '';

function openReportModal(postId, userId) {
    if (!requireLogin('report')) return;

    // Reset state
    _selectedReportReason = '';
    document.getElementById('reportPostId').value  = postId  || '';
    document.getElementById('reportUserId').value  = userId  || '';
    document.getElementById('reportType').value    = 'post';

    // Reset UI
    document.querySelectorAll('.report-option-btn').forEach(b => b.classList.remove('selected'));
    document.getElementById('reportCustomWrap').classList.remove('visible');
    document.getElementById('reportCustomText').value = '';
    document.getElementById('reportCharCount').textContent = '0';
    document.getElementById('reportSubmitBtn').disabled = true;

    // Show the right type tab
    document.getElementById('reportTypePost').classList.add('active');
    document.getElementById('reportTypeUser').classList.remove('active');
    _updateReportTargetInfo('post', postId, userId);

    // Hide user tab if no userId available
    document.getElementById('reportTypeUser').style.display = userId ? '' : 'none';

    openModal('reportModal');
}

function setReportType(type) {
    document.getElementById('reportType').value = type;
    document.getElementById('reportTypePost').classList.toggle('active', type === 'post');
    document.getElementById('reportTypeUser').classList.toggle('active', type === 'user');
    _updateReportTargetInfo(type,
        document.getElementById('reportPostId').value,
        document.getElementById('reportUserId').value);
}

function _updateReportTargetInfo(type, postId, userId) {
    const el = document.getElementById('reportTargetInfo');
    if (!el) return;
    if (type === 'user' && userId) {
        el.innerHTML = `<i class="fa-solid fa-user" style="color:#f87171;margin-right:4px"></i>Reporting user profile`;
    } else if (postId) {
        el.innerHTML = `<i class="fa-solid fa-newspaper" style="color:#f87171;margin-right:4px"></i>Reporting this post`;
    } else {
        el.textContent = 'Choose a reason below';
    }
}

function selectReportReason(btn, reason) {
    _selectedReportReason = reason;
    document.querySelectorAll('.report-option-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');

    const customWrap = document.getElementById('reportCustomWrap');
    if (reason === 'Others') {
        customWrap.classList.add('visible');
        setTimeout(() => document.getElementById('reportCustomText').focus(), 100);
        // Submit stays disabled until user types something
        document.getElementById('reportSubmitBtn').disabled = true;
    } else {
        customWrap.classList.remove('visible');
        document.getElementById('reportCustomText').value = '';
        document.getElementById('reportCharCount').textContent = '0';
        document.getElementById('reportSubmitBtn').disabled = false;
    }
}

function updateReportCharCount(ta) {
    document.getElementById('reportCharCount').textContent = ta.value.length;
    document.getElementById('reportSubmitBtn').disabled = ta.value.trim().length === 0;
}

function closeReportModal(event) {
    if (event && event.target !== document.getElementById('reportModal')) return;
    closeModal('reportModal');
}

function submitReport() {
    const postId      = document.getElementById('reportPostId').value;
    const userId      = document.getElementById('reportUserId').value;
    const reportType  = document.getElementById('reportType').value;
    const customText  = document.getElementById('reportCustomText').value.trim();

    if (!_selectedReportReason) { showToast('Please choose a reason.', 'error'); return; }
    if (_selectedReportReason === 'Others' && !customText) {
        showToast('Please describe the issue.', 'error');
        document.getElementById('reportCustomText').focus();
        return;
    }

    const reason = _selectedReportReason === 'Others' ? customText : _selectedReportReason;
    const targetId = reportType === 'user' ? userId : postId;

    const btn = document.getElementById('reportSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Submitting…';

    let endpoint;
    if (reportType === 'user' && userId) {
        endpoint = `/api/feeds/users/${encodeURIComponent(userId)}/report`;
    } else {
        endpoint = `/api/feeds/posts/${postId}/report`;
    }

    fetch(endpoint, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason, reportType, targetId })
    })
    .then(r => r.json())
    .then(data => {
        closeModal('reportModal');
        if (data.error) { showToast(data.error, 'error'); return; }
        showToast('Report submitted. Our team will review it shortly.', 'success');
    })
    .catch(() => showToast('Failed to submit report.', 'error'))
    .finally(() => {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-flag"></i> Submit Report';
    });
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

    // Simulate online count (replace with real API if available)
    const onlineEl = document.getElementById('csOnline');
    if (onlineEl) onlineEl.textContent = Math.floor(Math.random() * 8) + 2;
}

// ─────────────────────────────────────────────────────────────────────────────
//  TRENDING POSTS
// ─────────────────────────────────────────────────────────────────────────────
function loadTrending() {
    fetch('/api/feeds/posts?page=1&sort=hot', { credentials: 'same-origin' })
        .then(r => r.json())
        .then(data => {
            const list = document.getElementById('trendingList');
            if (!list) return;
            const posts = (data.posts || []).slice(0, 4);
            if (!posts.length) {
                list.innerHTML = '<span style="color:rgba(255,255,255,0.3);font-size:0.82rem">Nothing trending yet.</span>';
                return;
            }
            list.innerHTML = posts.map((p, i) => {
                const snippet = (p.content || 'Shared a photo').substring(0, 45) + (p.content?.length > 45 ? '…' : '');
                const likes   = (p.likes || []).length;
                return `
<a class="trending-item" href="#post-${p._id}" onclick="scrollToPost('${p._id}')">
    <div class="trending-rank ${i === 0 ? 'top' : ''}">#${i + 1}</div>
    <div class="trending-info">
        <div class="trending-author">${esc(p.userDisplayName || p.userId)}</div>
        <div class="trending-snippet">${esc(snippet)}</div>
        <div class="trending-likes"><i class="fa-solid fa-heart"></i> ${likes}</div>
    </div>
</a>`;
            }).join('');
        })
        .catch(() => {
            const list = document.getElementById('trendingList');
            if (list) list.innerHTML = '';
        });
}

function scrollToPost(postId) {
    const card = document.getElementById(`post-${postId}`);
    if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.style.transition = 'box-shadow 0.4s';
        card.style.boxShadow  = '0 0 0 2px rgba(59,130,246,0.5)';
        setTimeout(() => { card.style.boxShadow = ''; }, 1800);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  FULLSCREEN IMAGE PREVIEW
// ─────────────────────────────────────────────────────────────────────────────
function openFullscreen(src) {
    const el  = document.getElementById('mediaFullscreen');
    const img = document.getElementById('fullscreenImg');
    if (!el || !img) return;
    img.src          = src;
    el.style.display = 'flex';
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
    ['postModal', 'storyModal', 'reportModal', 'loginRequiredModal'].forEach(closeModal);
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

// Toast — icons for context
const TOAST_ICONS = { success: '✅', error: '❌', info: 'ℹ️' };

function showToast(msg, type = 'info') {
    const toast       = document.createElement('div');
    toast.className   = `toast-notification${type === 'error' ? ' error' : type === 'success' ? ' success' : ''}`;
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity    = '0';
        toast.style.transition = 'opacity 0.3s';
        setTimeout(() => toast.remove(), 350);
    }, 3200);
}