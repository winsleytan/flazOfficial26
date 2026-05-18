// ── State ──────────────────────────────────────────────────────────────────
let usersPage = 1, postsPage = 1, feedbackPage = 1, reportsPage = 1;
let userSearchTimer;
let annMediaArr = []; // { type: 'image'|'video', url: string }[]
let fbStatusFilter = '';
let reportTypeFilter = '';
let currentFbId = null;
let currentFbData = null;
let currentReportTarget = null; // { type:'post'|'user', id, data }

// Ticket data cache — avoids JSON-in-onclick HTML-attribute breakage
const _fbCache = {};
// Post data cache for report modal
const _postCache = {};

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadStats();
    loadUsers(1);
});

// ── Tab switching ──────────────────────────────────────────────────────────
function switchTab(name, e) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.getElementById(`tab-${name}`).classList.remove('hidden');
    if (e && e.currentTarget) e.currentTarget.classList.add('active');
    if (name === 'users')         loadUsers(1);
    if (name === 'posts')         loadPosts(1);
    if (name === 'reports')       loadReports(1);
    if (name === 'announcements') loadAnnouncements();
    if (name === 'feedback')      loadFeedback(1);
}

// ── Stats ──────────────────────────────────────────────────────────────────
async function loadStats() {
    const d = await apiFetch('/api/admin/stats');
    if (!d) return;
    document.getElementById('statUsers').textContent         = d.userCount;
    document.getElementById('statPosts').textContent         = d.postCount;
    document.getElementById('statStories').textContent       = d.storyCount;
    document.getElementById('statAnnouncements').textContent = d.announcementCount;
    document.getElementById('statBanned').textContent        = d.bannedCount;
    document.getElementById('statReported').textContent      = d.reportedCount;
    document.getElementById('statUptime').textContent        = fmtUptime(d.uptime);
    document.getElementById('statMemory').textContent        = `${d.memory.used}/${d.memory.total}`;

    const openCount = d.openFeedbackCount ?? d.newFeedbackCount ?? 0;
    const el = document.getElementById('statFeedback');
    if (el) el.textContent = openCount;
    const badge = document.getElementById('fbTabBadge');
    if (badge) {
        if (openCount > 0) { badge.textContent = openCount; badge.style.display = 'inline'; }
        else               { badge.style.display = 'none'; }
    }
    // Reports tab badge
    const rBadge = document.getElementById('reportsTabBadge');
    if (rBadge && d.reportedCount > 0) { rBadge.textContent = d.reportedCount; rBadge.style.display = 'inline'; }
    else if (rBadge)                   { rBadge.style.display = 'none'; }
}

function fmtUptime(s) {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return `${h}h ${m}m`;
}

// ── Users ──────────────────────────────────────────────────────────────────
async function loadUsers(page) {
    usersPage = page;
    const search = document.getElementById('userSearch').value.trim();
    const d = await apiFetch(`/api/admin/users?page=${page}&search=${encodeURIComponent(search)}`);
    if (!d) return;
    const tbody = document.getElementById('usersBody');
    tbody.innerHTML = d.users.map(u => `
        <tr>
            <td><a href="/profile/${u.id}" target="_blank" class="admin-link">${esc(u.id)}</a></td>
            <td>
                <select class="role-select" onchange="setRole('${esc(u.id)}', this.value)">
                    ${['user','moderator','admin'].map(r =>
                        `<option value="${r}"${u.role===r?' selected':''}>${r}</option>`
                    ).join('')}
                </select>
            </td>
            <td>${u.isBanned ? '<span class="badge-banned">Banned</span>' : u.isMuted ? '<span class="badge-muted">Muted</span>' : '<span class="badge-ok">Active</span>'}</td>
            <td>${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}</td>
            <td class="action-cell">
                ${u.isBanned
                    ? `<button class="btn-admin-sm btn-ok" onclick="unbanUser('${esc(u.id)}')">Unban</button>`
                    : `<button class="btn-admin-sm btn-danger" onclick="openBanModal('${esc(u.id)}')">Ban</button>`}
                ${u.isMuted
                    ? `<button class="btn-admin-sm btn-ok" onclick="unmuteUser('${esc(u.id)}')">Unmute</button>`
                    : `<button class="btn-admin-sm btn-warn" onclick="openMuteModal('${esc(u.id)}')">Mute</button>`}
            </td>
        </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;opacity:.5">No users found.</td></tr>';
    renderPagination('usersPagination', page, d.pages, loadUsers);
}

function searchUsers() {
    clearTimeout(userSearchTimer);
    userSearchTimer = setTimeout(() => loadUsers(1), 400);
}

// ── User actions ───────────────────────────────────────────────────────────
function openBanModal(userId) {
    document.getElementById('banUserId').value = userId;
    document.getElementById('banReason').value = '';
    document.getElementById('banModal').classList.add('active');
}
function closeBanModal(e) {
    if (!e || e.target === document.getElementById('banModal'))
        document.getElementById('banModal').classList.remove('active');
}
async function confirmBan() {
    const userId = document.getElementById('banUserId').value;
    const reason = document.getElementById('banReason').value;
    await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/ban`, 'POST', { reason });
    closeBanModal();
    loadUsers(usersPage);
    loadStats();
}
async function unbanUser(userId) {
    if (!confirm(`Unban ${userId}?`)) return;
    await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/unban`, 'POST');
    loadUsers(usersPage);
    loadStats();
}
function openMuteModal(userId) {
    document.getElementById('muteUserId').value = userId;
    document.getElementById('muteHours').value = 24;
    document.getElementById('muteReason').value = '';
    document.getElementById('muteModal').classList.add('active');
}
function closeMuteModal(e) {
    if (!e || e.target === document.getElementById('muteModal'))
        document.getElementById('muteModal').classList.remove('active');
}
async function confirmMute() {
    const userId = document.getElementById('muteUserId').value;
    const hours  = document.getElementById('muteHours').value;
    const reason = document.getElementById('muteReason').value;
    await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/mute`, 'POST', { hours, reason });
    closeMuteModal();
    loadUsers(usersPage);
}
async function unmuteUser(userId) {
    await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/unmute`, 'POST');
    loadUsers(usersPage);
}
async function setRole(userId, role) {
    await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/role`, 'POST', { role });
    loadStats();
}

// ── Posts ──────────────────────────────────────────────────────────────────
async function loadPosts(page) {
    postsPage = page;
    const reported = document.getElementById('reportedOnly')?.checked ? 'true' : 'false';
    const d = await apiFetch(`/api/admin/posts?page=${page}&reported=${reported}`);
    if (!d) return;
    const tbody = document.getElementById('postsBody');
    tbody.innerHTML = d.posts.map(p => {
        _postCache[String(p._id)] = p;
        const reportCount = (p.reports||[]).length;
        return `
        <tr>
            <td><a href="/profile/${esc(p.userId)}" target="_blank" class="admin-link">${esc(p.userId)}</a></td>
            <td class="post-content-cell">${esc(p.content || '').substring(0,100)}${(p.media||[]).length?` <span class="media-badge">[${p.media.length} media]</span>`:''}</td>
            <td>${(p.likes||[]).length}</td>
            <td><button class="admin-link" onclick="expandComments('${p._id}', this)">${(p.comments||[]).length} 💬</button></td>
            <td>${reportCount ? `<button class="badge-warn" style="background:rgba(251,191,36,.15);color:#fbbf24;border:none;cursor:pointer;padding:2px 8px;border-radius:6px;font-size:.78rem;font-weight:700" onclick="openReportDetailModal('post','${p._id}')">${reportCount} <i class="fa-solid fa-flag" style="font-size:.7rem"></i></button>` : '0'}</td>
            <td>${new Date(p.createdAt).toLocaleDateString()}</td>
            <td>
                <button class="btn-admin-sm btn-danger" onclick="deletePost('${p._id}')"><i class="fa-solid fa-trash"></i></button>
            </td>
        </tr>
        <tr id="comments-${p._id}" class="comments-row hidden">
            <td colspan="7">
                <div class="comments-inner">
                    ${(p.comments||[]).map(c => `
                        <div class="comment-admin-row">
                            <span class="comment-author">${esc(c.username)}</span>
                            <span class="comment-text">${esc(c.content)}</span>
                            <button class="btn-admin-sm btn-danger" onclick="deleteComment('${p._id}','${c._id}')"><i class="fa-solid fa-trash"></i></button>
                        </div>`).join('') || '<em style="opacity:.5">No comments.</em>'}
                </div>
            </td>
        </tr>`;
    }).join('') || '<tr><td colspan="7" style="text-align:center;opacity:.5">No posts found.</td></tr>';
    renderPagination('postsPagination', page, d.pages, loadPosts);
}

function expandComments(postId, btn) {
    const row = document.getElementById(`comments-${postId}`);
    row.classList.toggle('hidden');
    btn.textContent = row.classList.contains('hidden') ? `${btn.textContent.split(' ')[0]} 💬` : '▲ Hide';
}

async function deletePost(id) {
    if (!confirm('Delete this post permanently?')) return;
    await apiFetch(`/api/admin/posts/${id}`, 'DELETE');
    loadPosts(postsPage);
    loadStats();
}

async function deleteComment(postId, cid) {
    if (!confirm('Delete this comment?')) return;
    await apiFetch(`/api/admin/comments/${postId}/${cid}`, 'DELETE');
    loadPosts(postsPage);
}

// ── Announcements ──────────────────────────────────────────────────────────
async function loadAnnouncements() {
    const d = await apiFetch('/api/announcements');
    const anns = d?.announcements || [];
    const list = document.getElementById('annList');

    if (!anns.length) {
        list.innerHTML = '<p style="opacity:.4;text-align:center;padding:20px 0">No announcements yet.</p>';
        return;
    }

    list.innerHTML = anns.map(a => {
        const media = a.media || (a.image ? [{ type: 'image', url: a.image }] : []);
        const mediaBadge = media.length
            ? `<span class="ann-tag"><i class="fa-solid fa-photo-film"></i> ${media.length} media</span>`
            : '';
        const changes = a.changes || [];
        const preview = changes.length
            ? changes.slice(0, 2).map(c => `<li>${esc(c)}</li>`).join('') + (changes.length > 2 ? `<li style="opacity:.4">+${changes.length - 2} more…</li>` : '')
            : '';
        return `
        <div class="ann-card">
            <div class="ann-card-header">
                <div style="flex:1;min-width:0">
                    <strong style="font-size:.97rem">${esc(a.title)}</strong>
                    ${a.version ? `<span class="ann-version">${esc(a.version)}</span>` : ''}
                    ${(a.tags||[]).map(t=>`<span class="ann-tag">${esc(t)}</span>`).join('')}
                    ${mediaBadge}
                </div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                    <button class="btn-admin-sm btn-warn" title="Edit"
                        onclick='editAnnouncement(${safeJson(a)})'><i class="fa-solid fa-pen"></i></button>
                    <button class="btn-admin-sm btn-danger" title="Delete"
                        onclick="deleteAnnouncement('${a._id}')"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            ${preview ? `<ul class="ann-changes-preview">${preview}</ul>` : ''}
            ${a.knownIssues ? `<p class="ann-issues-preview"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(a.knownIssues).substring(0,120)}${a.knownIssues.length>120?'…':''}</p>` : ''}
            <small style="opacity:.35">${new Date(a.createdAt).toLocaleString()}</small>
        </div>`;
    }).join('');
}

function openAnnModal(isEdit = false) {
    if (!isEdit) {
        document.getElementById('annEditId').value   = '';
        document.getElementById('annModalTitle').textContent = 'New Announcement';
        document.getElementById('annTitle').value    = '';
        document.getElementById('annChanges').value  = '';
        document.getElementById('annKnownIssues').value = '';
        document.getElementById('annVersion').value  = '';
        document.getElementById('annTags').value     = '';
        annMediaArr = [];
        renderMediaPreview();
    }
    document.getElementById('annError').style.display = 'none';
    hideVideoUrlRow();
    document.getElementById('annModal').classList.add('active');
}

function closeAnnModal(e) {
    if (!e || e.target === document.getElementById('annModal'))
        document.getElementById('annModal').classList.remove('active');
}

function editAnnouncement(a) {
    document.getElementById('annEditId').value   = a._id;
    document.getElementById('annModalTitle').textContent = 'Edit Announcement';
    document.getElementById('annTitle').value    = a.title || '';
    document.getElementById('annChanges').value  = (a.changes||[]).join('\n') || (a.body || '');
    document.getElementById('annKnownIssues').value = a.knownIssues || '';
    document.getElementById('annVersion').value  = a.version || '';
    document.getElementById('annTags').value     = (a.tags || []).join(', ');
    annMediaArr = (a.media || (a.image ? [{ type: 'image', url: a.image }] : [])).map(m => ({ ...m }));
    renderMediaPreview();
    openAnnModal(true);
}

async function submitAnnouncement() {
    const id          = document.getElementById('annEditId').value;
    const title       = document.getElementById('annTitle').value.trim();
    const changesRaw  = document.getElementById('annChanges').value;
    const knownIssues = document.getElementById('annKnownIssues').value.trim();
    const version     = document.getElementById('annVersion').value.trim();
    const tags        = document.getElementById('annTags').value
                            .split(',').map(t => t.trim()).filter(Boolean);
    const changes     = changesRaw.split('\n')
                            .map(l => l.trim().replace(/^[-•*]\s*/, '')).filter(Boolean);
    const errEl = document.getElementById('annError');

    if (!title || !changes.length) {
        errEl.textContent = 'Title and at least one change item are required.';
        errEl.style.display = 'block';
        return;
    }
    errEl.style.display = 'none';

    const url    = id ? `/api/admin/announcements/${id}` : '/api/admin/announcements';
    const method = id ? 'PUT' : 'POST';
    const result = await apiFetch(url, method, { title, changes, knownIssues, version, tags, media: annMediaArr });

    if (result?.success || result?.id) {
        closeAnnModal();
        loadAnnouncements();
        loadStats();
    } else {
        errEl.textContent = result?.error || 'Failed to save announcement.';
        errEl.style.display = 'block';
    }
}

async function deleteAnnouncement(id) {
    if (!confirm('Delete this announcement permanently?')) return;
    await apiFetch(`/api/admin/announcements/${id}`, 'DELETE');
    loadAnnouncements();
    loadStats();
}

// ── Media Upload Helpers ───────────────────────────────────────────────────
function handleMediaFiles(files) {
    const remaining = 10 - annMediaArr.length;
    if (remaining <= 0) { alert('Maximum 10 media items allowed.'); return; }
    const toProcess = Array.from(files).slice(0, remaining);
    toProcess.forEach(file => {
        const type = file.type.startsWith('video') ? 'video' : 'image';
        if (type === 'video' && file.size > 50 * 1024 * 1024) { alert(`"${file.name}" exceeds 50 MB.`); return; }
        if (type === 'image' && file.size > 5 * 1024 * 1024)  { alert(`"${file.name}" exceeds 5 MB.`);  return; }
        const reader = new FileReader();
        reader.onload = e => { annMediaArr.push({ type, url: e.target.result }); renderMediaPreview(); };
        reader.readAsDataURL(file);
    });
    document.getElementById('annMediaFileInput').value = '';
    document.getElementById('annVideoFileInput').value = '';
}
function openVideoUrlPrompt() {
    const row = document.getElementById('annVideoUrlRow');
    const isHidden = row.style.display === 'none' || row.style.display === '';
    row.style.display = isHidden ? 'flex' : 'none';
    if (isHidden) document.getElementById('annVideoUrl').focus();
}
function hideVideoUrlRow() {
    document.getElementById('annVideoUrlRow').style.display = 'none';
    document.getElementById('annVideoUrl').value = '';
}
function addVideoUrl() {
    const input = document.getElementById('annVideoUrl');
    const url   = input.value.trim();
    if (!url) return;
    if (!url.startsWith('http://') && !url.startsWith('https://')) { alert('Please enter a valid URL.'); return; }
    if (annMediaArr.length >= 10) { alert('Maximum 10 media items allowed.'); return; }
    annMediaArr.push({ type: 'video', url });
    input.value = '';
    hideVideoUrlRow();
    renderMediaPreview();
}
function removeMedia(idx) {
    annMediaArr.splice(idx, 1);
    renderMediaPreview();
}
function renderMediaPreview() {
    const container = document.getElementById('annMediaPreview');
    if (!annMediaArr.length) {
        container.innerHTML = '<p class="ann-media-empty"><i class="fa-solid fa-photo-film"></i> No media added yet</p>';
        return;
    }
    container.innerHTML = annMediaArr.map((m, i) => `
        <div class="ann-media-item">
            ${m.type === 'video'
                ? `<video src="${m.url}" class="ann-media-thumb" preload="metadata"></video>`
                : `<img src="${m.url}" class="ann-media-thumb" alt="Media ${i+1}">`}
            <div class="ann-media-item-overlay">
                <span class="ann-media-item-type">${m.type === 'video' ? '<i class="fa-solid fa-film"></i>' : '<i class="fa-solid fa-image"></i>'}</span>
                <button class="ann-media-remove" onclick="removeMedia(${i})" title="Remove">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            ${i === 0 ? '<span class="ann-media-primary-badge">Primary</span>' : ''}
        </div>`).join('');
}

// ═══════════════════════════════════════════════════════════════════════════
//  FEEDBACK / TICKETS
// ═══════════════════════════════════════════════════════════════════════════

const FB_CATEGORY_LABELS = {
    general: 'General', bug: 'Bug Report', feature: 'Feature Request',
    ui: 'UI/Design', performance: 'Performance', other: 'Other'
};
const FB_CATEGORY_COLORS = {
    general: '#93c5fd', bug: '#f87171', feature: '#fbbf24',
    ui: '#c4b5fd', performance: '#6ee7b7', other: '#d1d5db'
};
const FB_STATUS_COLORS = {
    new: '#f87171', open: '#f87171',
    in_progress: '#60a5fa',
    on_hold: '#fbbf24',
    resolved: '#4ade80',
    closed: '#9ca3af',
    read: '#fbbf24'
};
const FB_STATUS_LABELS = {
    new: 'Open', open: 'Open',
    in_progress: 'In Progress',
    on_hold: 'On Hold',
    resolved: 'Resolved',
    closed: 'Closed',
    read: 'Read'
};
const FB_STATUS_ICONS = {
    new: 'fa-circle-dot', open: 'fa-circle-dot',
    in_progress: 'fa-spinner',
    on_hold: 'fa-pause',
    resolved: 'fa-check-circle',
    closed: 'fa-xmark-circle',
    read: 'fa-eye'
};

function setFbFilter(status, btn) {
    fbStatusFilter = status;
    document.querySelectorAll('.fb-filter-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    loadFeedback(1);
}

function ticketNum(id) {
    return String(id).slice(-6).toUpperCase();
}

async function loadFeedback(page) {
    feedbackPage = page;
    const qs = `?page=${page}${fbStatusFilter ? '&status=' + fbStatusFilter : ''}`;
    const d  = await apiFetch(`/api/admin/feedback${qs}`);
    if (!d) return;

    const container = document.getElementById('feedbackTicketList');

    if (!d.feedback || !d.feedback.length) {
        container.innerHTML = '<div class="ticket-empty"><i class="fa-solid fa-inbox"></i><p>No tickets found.</p></div>';
        renderPagination('feedbackPagination', page, 0, loadFeedback);
        return;
    }

    d.feedback.forEach(f => { _fbCache[String(f._id)] = f; });

    container.innerHTML = d.feedback.map(f => {
        const statusColor = FB_STATUS_COLORS[f.status]  || '#93c5fd';
        const statusLabel = FB_STATUS_LABELS[f.status]  || f.status;
        const statusIcon  = FB_STATUS_ICONS[f.status]   || 'fa-circle';
        const catColor    = FB_CATEGORY_COLORS[f.category] || '#93c5fd';
        const catLabel    = FB_CATEGORY_LABELS[f.category] || f.category;
        const isNew       = f.status === 'new' || f.status === 'open';
        const hasAttach   = (f.attachments || []).length > 0;
        const replyCount  = (f.replies || []).length;
        const noteCount   = (f.internalNotes || []).length;
        const authorStr   = f.isAnonymous
            ? '<i class="fa-solid fa-user-secret"></i> Anonymous'
            : `<i class="fa-solid fa-user"></i> ${esc(f.authorId || '?')}`;
        // Check if most recent reply is from user (needs response)
        const lastReply = (f.replies || []).at(-1);
        const needsResponse = lastReply && lastReply.type === 'user';

        return `
        <div class="ticket-card${isNew ? ' ticket-card-new' : ''}" onclick="openFbModal('${String(f._id)}')">
            <div class="ticket-card-left">
                <span class="ticket-num">#${ticketNum(f._id)}</span>
                <div class="ticket-card-meta">
                    <span class="ticket-category" style="color:${catColor}">${esc(catLabel)}</span>
                    <span class="ticket-author">${authorStr}</span>
                </div>
            </div>

            <div class="ticket-card-body">
                <div class="ticket-subject">${esc(f.subject || f.message.substring(0, 60) + (f.message.length > 60 ? '…' : ''))}</div>
                <div class="ticket-preview">${esc(f.message.substring(0, 100))}${f.message.length > 100 ? '…' : ''}</div>
            </div>

            <div class="ticket-card-right">
                <span class="ticket-status-pill" style="color:${statusColor};border-color:${statusColor}20;background:${statusColor}14">
                    <i class="fa-solid ${statusIcon}" style="font-size:.65rem"></i> ${statusLabel}
                </span>
                <div class="ticket-card-badges">
                    ${hasAttach  ? '<span class="ticket-badge"><i class="fa-solid fa-paperclip"></i></span>' : ''}
                    ${replyCount ? `<span class="ticket-badge"><i class="fa-solid fa-reply"></i> ${replyCount}</span>` : ''}
                    ${noteCount  ? `<span class="ticket-badge" title="${noteCount} internal note(s)" style="color:#fbbf24"><i class="fa-solid fa-lock"></i> ${noteCount}</span>` : ''}
                    ${needsResponse ? '<span class="ticket-badge" title="User replied — needs response" style="color:#f87171"><i class="fa-solid fa-circle-exclamation"></i></span>' : ''}
                    ${f.contactEmail ? '<span class="ticket-badge" title="Has contact email"><i class="fa-solid fa-envelope"></i></span>' : ''}
                </div>
                <span class="ticket-date">${new Date(f.createdAt).toLocaleDateString()}</span>
            </div>
        </div>`;
    }).join('');

    renderPagination('feedbackPagination', page, d.pages, loadFeedback);
}

// ── Ticket Detail Modal ────────────────────────────────────────────────────
function openFbModal(idOrObj) {
    const f = (typeof idOrObj === 'string') ? _fbCache[idOrObj] : idOrObj;
    if (!f) { console.error('openFbModal: ticket not found', idOrObj); return; }

    currentFbId   = String(f._id);
    currentFbData = f;

    // Ticket number badge
    document.getElementById('fbDetailTicketNum').textContent = `#${ticketNum(f._id)}`;
    document.getElementById('fbDetailTitle').textContent = f.subject || 'Ticket Detail';

    // Meta pills
    const statusColor = FB_STATUS_COLORS[f.status] || '#93c5fd';
    const catColor    = FB_CATEGORY_COLORS[f.category] || '#93c5fd';
    const statusLabel = FB_STATUS_LABELS[f.status] || f.status;
    const authorStr   = f.isAnonymous
        ? '<i class="fa-solid fa-user-secret"></i> Anonymous'
        : `<i class="fa-solid fa-user"></i> ${esc(f.authorId || 'unknown')}`;
    document.getElementById('fbDetailMeta').innerHTML = `
        <span class="ticket-meta-pill" style="color:${catColor}">
            ${esc(FB_CATEGORY_LABELS[f.category] || f.category)}
        </span>
        <span class="ticket-meta-pill" style="color:${statusColor}">${statusLabel}</span>
        <span class="ticket-meta-pill">${authorStr}</span>
        <span style="opacity:.4;font-size:.78rem;align-self:center">${new Date(f.createdAt).toLocaleString()}</span>`;

    // Message
    document.getElementById('fbDetailMessage').textContent = f.message;

    // Contact email
    const emailSection = document.getElementById('fbDetailEmailSection');
    const emailEl      = document.getElementById('fbDetailEmail');
    if (f.contactEmail) {
        emailEl.innerHTML = `<a href="mailto:${esc(f.contactEmail)}" style="color:#a5b4fc">${esc(f.contactEmail)}</a>`;
        emailSection.style.display = 'block';
    } else {
        emailSection.style.display = 'none';
    }

    // Attachments
    const attachSection   = document.getElementById('fbDetailAttachSection');
    const attachContainer = document.getElementById('fbDetailAttachments');
    if (f.attachments && f.attachments.length) {
        attachContainer.innerHTML = f.attachments.map(a => `
            <a href="${a.data}" target="_blank" rel="noopener"
               style="display:block;width:100px;height:100px;border-radius:8px;overflow:hidden;border:1px solid rgba(255,255,255,.1)">
                <img src="${a.data}" alt="${esc(a.name || 'attachment')}" style="width:100%;height:100%;object-fit:cover">
            </a>`).join('');
        attachSection.style.display = 'block';
    } else {
        attachSection.style.display = 'none';
    }

    // Device Info
    const deviceSection   = document.getElementById('fbDetailDeviceSection');
    const deviceContainer = document.getElementById('fbDetailDevice');
    if (f.deviceInfo) {
        const d = f.deviceInfo;
        const rows = [
            ['Browser', d.browser], ['OS', d.os], ['Screen', d.screen],
            ['Timezone', d.timezone], ['Language', d.language], ['IP', d.ip],
        ];
        deviceContainer.innerHTML = rows.map(([label, val]) => `
            <div>
                <span style="color:rgba(255,255,255,.4);font-size:.72rem;text-transform:uppercase;letter-spacing:.04em">${label}</span>
                <div style="color:rgba(255,255,255,.8);margin-top:2px">${esc(val || '—')}</div>
            </div>`).join('');
        deviceSection.style.display = 'block';
    } else {
        deviceSection.style.display = 'none';
    }

    // ── Conversation tab: show/hide reply compose for anon/no-contact ──
    const canReply = !f.isAnonymous || !!f.contactEmail;
    const replyCompose = document.getElementById('fbReplyCompose');
    if (replyCompose) replyCompose.style.display = canReply ? 'block' : 'none';

    // Remove old anon notice if present
    const oldNotice = document.getElementById('fbAnonNotice');
    if (oldNotice) oldNotice.remove();

    if (!canReply) {
        const notice = document.createElement('div');
        notice.id = 'fbAnonNotice';
        notice.style.cssText = 'margin-top:14px;padding:12px 16px;border-radius:11px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.4);font-size:.84rem;display:flex;align-items:center;gap:10px';
        notice.innerHTML = '<i class="fa-solid fa-user-secret" style="font-size:1rem;flex-shrink:0;opacity:.5"></i><span>This ticket was submitted anonymously with no contact email — it is read-only for admin review.</span>';
        document.getElementById('fbPanelConversation').appendChild(notice);
    }

    // Render conversation
    renderReplies(f.replies || [], f.authorId);
    document.getElementById('fbReplyInput').value = '';

    // Render internal notes
    renderInternalNotes(f.internalNotes || []);
    document.getElementById('fbInternalNoteInput').value = '';
    const noteBadge = document.getElementById('fbInternalBadge');
    if (noteBadge) {
        const noteCount = (f.internalNotes || []).length;
        if (noteCount > 0) { noteBadge.textContent = noteCount; noteBadge.style.display = 'inline'; }
        else               { noteBadge.style.display = 'none'; }
    }

    // Reset to conversation tab
    switchTicketInnerTab('conversation');

    // Open modal
    document.getElementById('fbDetailModal').classList.add('active');

    // Auto-mark as 'open' when admin first views a 'new' ticket
    if (f.status === 'new') {
        apiFetch(`/api/admin/feedback/${currentFbId}/status`, 'PATCH', { status: 'open' }).then(res => {
            if (res?.success) {
                f.status = 'open';
                loadStats();
            }
        });
    }
}

// ── Inner tab switcher (Conversation / Internal Notes) ────────────────────
function switchTicketInnerTab(tab) {
    const convPanel   = document.getElementById('fbPanelConversation');
    const notesPanel  = document.getElementById('fbPanelInternalNotes');
    const tabConv     = document.getElementById('fbTabConversation');
    const tabNotes    = document.getElementById('fbTabInternalNotes');

    if (tab === 'conversation') {
        convPanel.style.display  = 'block';
        notesPanel.style.display = 'none';
        tabConv.classList.add('active');
        tabNotes.classList.remove('active');
    } else {
        convPanel.style.display  = 'none';
        notesPanel.style.display = 'block';
        tabConv.classList.remove('active');
        tabNotes.classList.add('active');
    }
}

// ── Conversation replies (admin + user bubbles) ───────────────────────────
function renderReplies(replies, ticketAuthorId) {
    const list = document.getElementById('fbRepliesList');
    if (!replies || !replies.length) {
        list.innerHTML = '<div class="ticket-no-replies">No replies yet. Use the box below to respond.</div>';
        return;
    }
    list.innerHTML = replies.map(r => {
        // Determine if this is from a user or admin
        // type='user' → user reply; type='admin' or no type → admin reply
        const isUser  = r.type === 'user';
        const isAdmin = !isUser;
        return `
        <div class="ticket-reply-bubble ${isUser ? 'user-side' : 'admin-side'}">
            <div class="ticket-reply-avatar ${isUser ? 'user-avatar' : 'admin-avatar'}">
                <i class="fa-solid ${isUser ? 'fa-user' : 'fa-shield-halved'}"></i>
            </div>
            <div class="ticket-reply-content">
                <div class="ticket-reply-header">
                    <span class="ticket-reply-author ${isUser ? 'user-name' : 'admin-name'}">
                        ${isUser ? `<i class="fa-solid fa-user" style="font-size:.75em"></i> ${esc(r.authorId || 'User')}` : `<i class="fa-solid fa-shield-halved" style="font-size:.75em"></i> ${esc(r.authorId || 'Admin')}`}
                    </span>
                    <span class="ticket-reply-time">${new Date(r.createdAt).toLocaleString()}</span>
                </div>
                <div class="ticket-reply-body">${esc(r.message)}</div>
            </div>
        </div>`;
    }).join('');
}

// ── Internal notes ─────────────────────────────────────────────────────────
function renderInternalNotes(notes) {
    const list = document.getElementById('fbInternalNotesList');
    if (!notes || !notes.length) {
        list.innerHTML = '<div class="ticket-no-replies">No internal notes yet. Post one below.</div>';
        return;
    }
    list.innerHTML = notes.map(n => `
        <div class="ticket-internal-note">
            <div class="ticket-reply-header">
                <span class="ticket-reply-author" style="color:#fbbf24">
                    <i class="fa-solid fa-shield-halved" style="font-size:.75em"></i>
                    ${esc(n.authorId || 'Admin')}
                    <span style="font-size:.7rem;opacity:.5;margin-left:4px">(internal)</span>
                </span>
                <span class="ticket-reply-time">${new Date(n.createdAt).toLocaleString()}</span>
            </div>
            <div class="ticket-reply-body">${esc(n.message)}</div>
        </div>`).join('');
}

async function sendFbReply() {
    const message = document.getElementById('fbReplyInput').value.trim();
    if (!message || !currentFbId) return;

    const sendBtn = document.querySelector('#fbReplyCompose .btn-admin-primary');
    if (sendBtn) { sendBtn.disabled = true; sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending…'; }

    const result = await apiFetch(`/api/admin/feedback/${currentFbId}/reply`, 'POST', { message });

    if (sendBtn) { sendBtn.disabled = false; sendBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send Reply'; }

    if (result?.success) {
        document.getElementById('fbReplyInput').value = '';
        if (!currentFbData.replies) currentFbData.replies = [];
        currentFbData.replies.push(result.reply);
        renderReplies(currentFbData.replies, currentFbData.authorId);
        loadFeedback(feedbackPage);
        loadStats();
    } else {
        alert(result?.error || 'Failed to send reply. Please try again.');
    }
}

async function sendInternalNote() {
    const message = document.getElementById('fbInternalNoteInput').value.trim();
    if (!message || !currentFbId) return;

    const sendBtn = document.querySelector('#fbPanelInternalNotes .btn-admin-warn');
    if (sendBtn) { sendBtn.disabled = true; sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Posting…'; }

    const result = await apiFetch(`/api/admin/feedback/${currentFbId}/internal-note`, 'POST', { message });

    if (sendBtn) { sendBtn.disabled = false; sendBtn.innerHTML = '<i class="fa-solid fa-note-sticky"></i> Post Note'; }

    if (result?.success) {
        document.getElementById('fbInternalNoteInput').value = '';
        if (!currentFbData.internalNotes) currentFbData.internalNotes = [];
        currentFbData.internalNotes.push(result.note);
        renderInternalNotes(currentFbData.internalNotes);
        _fbCache[currentFbId] = currentFbData;
        // Update badge
        const badge = document.getElementById('fbInternalBadge');
        if (badge) {
            badge.textContent   = currentFbData.internalNotes.length;
            badge.style.display = 'inline';
        }
    } else {
        alert(result?.error || 'Failed to post note. Please try again.');
    }
}

function closeFbModal(e) {
    if (!e || e.target === document.getElementById('fbDetailModal'))
        document.getElementById('fbDetailModal').classList.remove('active');
}

async function setFbStatus(id, status) {
    if (!id) return;
    const result = await apiFetch(`/api/admin/feedback/${id}/status`, 'PATCH', { status });
    if (result?.success && _fbCache[id]) {
        _fbCache[id].status = status;
    }
    closeFbModal();
    loadFeedback(feedbackPage);
    loadStats();
}

async function deleteFeedback(id) {
    if (!confirm('Delete this ticket permanently?')) return;
    await apiFetch(`/api/admin/feedback/${id}`, 'DELETE');
    delete _fbCache[id];
    closeFbModal();
    loadFeedback(feedbackPage);
    loadStats();
}

// ═══════════════════════════════════════════════════════════════════════════
//  REPORTS TAB
// ═══════════════════════════════════════════════════════════════════════════

function setReportTypeFilter(type, btn) {
    reportTypeFilter = type;
    document.querySelectorAll('.report-type-filter').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    loadReports(1);
}

async function loadReports(page) {
    reportsPage = page;
    let qs = `?page=${page}&reported=true`;
    if (reportTypeFilter) qs += `&reportType=${encodeURIComponent(reportTypeFilter)}`;
    const d = await apiFetch(`/api/admin/posts${qs}`);
    if (!d) return;

    const tbody  = document.getElementById('reportsBody');
    const label  = document.getElementById('reportsTotalLabel');
    if (label) label.textContent = `${d.total || 0} reported post${d.total !== 1 ? 's' : ''}`;

    if (!d.posts || !d.posts.length) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;opacity:.5;padding:32px 0"><i class="fa-solid fa-shield-check" style="margin-right:8px;color:#4ade80"></i>No reported posts found.</td></tr>';
        renderPagination('reportsPagination', page, 0, loadReports);
        return;
    }

    d.posts.forEach(p => { _postCache[String(p._id)] = p; });

    tbody.innerHTML = d.posts.map(p => {
        const reports    = p.reports || [];
        const latestAt   = reports.length ? new Date(Math.max(...reports.map(r => new Date(r.reportedAt)))).toLocaleDateString() : '—';
        // Tally reasons
        const reasonMap  = {};
        reports.forEach(r => { const k = r.reason || 'Unknown'; reasonMap[k] = (reasonMap[k] || 0) + 1; });
        const topReason  = Object.entries(reasonMap).sort((a,b) => b[1]-a[1])[0];
        const topStr     = topReason ? `${topReason[0]}${topReason[1] > 1 ? ` ×${topReason[1]}` : ''}` : '—';
        // Report types breakdown
        const postReps   = reports.filter(r => !r.reportType || r.reportType === 'post').length;
        const userReps   = reports.filter(r => r.reportType === 'user').length;
        const typeStr    = [postReps && `<span style="color:#a5b4fc">${postReps} post</span>`, userReps && `<span style="color:#fbbf24">${userReps} user</span>`].filter(Boolean).join(', ');

        return `<tr>
            <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.content||'').substring(0,60) || '<em style="opacity:.4">No text</em>'}</td>
            <td><a href="/profile/${esc(p.userId)}" target="_blank" class="admin-link">${esc(p.userId)}</a></td>
            <td style="font-size:.78rem">${typeStr || '—'}</td>
            <td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.82rem">${esc(topStr)}</td>
            <td><span class="badge-warn">${reports.length}</span></td>
            <td style="font-size:.8rem;color:rgba(255,255,255,.45)">${latestAt}</td>
            <td>
                <button class="btn-admin-sm" style="background:rgba(248,113,113,.12);border-color:rgba(248,113,113,.25);color:#fca5a5"
                    onclick="openReportDetailModal('post','${p._id}')">
                    <i class="fa-solid fa-eye"></i> View
                </button>
                <button class="btn-admin-sm btn-danger" onclick="deletePost('${p._id}')">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </td>
        </tr>`;
    }).join('');

    renderPagination('reportsPagination', page, d.pages, loadReports);
}

// ── Report Detail Modal ────────────────────────────────────────────────────
function openReportDetailModal(type, id) {
    const p = _postCache[String(id)];
    if (!p) { alert('Post data not loaded yet. Please refresh the tab.'); return; }
    currentReportTarget = { type, id: String(id), data: p };

    const reports = p.reports || [];

    // Title & badge
    document.getElementById('reportDetailTitle').textContent =
        type === 'user' ? `Reports on @${p.userId}` : 'Post Report Details';
    document.getElementById('reportDetailBadge').textContent =
        `${reports.length} report${reports.length !== 1 ? 's' : ''}`;

    // Post preview
    const mediaBadge = (p.media || []).length
        ? `<span class="report-post-meta-chip"><i class="fa-solid fa-photo-film"></i> ${p.media.length} media</span>` : '';
    document.getElementById('reportDetailPreview').innerHTML = `
        <div class="report-post-preview-author">
            <i class="fa-solid fa-user" style="font-size:.75rem;opacity:.5"></i>
            <a href="/profile/${esc(p.userId)}" target="_blank">${esc(p.userId)}</a>
            <span style="opacity:.35">·</span>
            <span>${new Date(p.createdAt).toLocaleString()}</span>
        </div>
        ${p.content ? `<div class="report-post-preview-content">${esc(p.content.substring(0, 300))}${p.content.length > 300 ? '…' : ''}</div>` : ''}
        <div class="report-post-preview-meta">
            <span class="report-post-meta-chip"><i class="fa-solid fa-heart"></i> ${(p.likes||[]).length} likes</span>
            <span class="report-post-meta-chip"><i class="fa-solid fa-comment"></i> ${(p.comments||[]).length} comments</span>
            ${mediaBadge}
        </div>`;

    // Subtitle
    document.getElementById('reportDetailSubtitle').textContent =
        `${reports.length} submission${reports.length !== 1 ? 's' : ''} — sorted newest first`;

    // Report entries
    const entries = document.getElementById('reportDetailEntries');
    if (!reports.length) {
        entries.innerHTML = '<div class="report-empty-state"><i class="fa-solid fa-shield-check" style="font-size:1.8rem;margin-bottom:8px;opacity:.3"></i><br>No reports found for this post.</div>';
    } else {
        // Sort newest first
        const sorted = [...reports].sort((a, b) => new Date(b.reportedAt) - new Date(a.reportedAt));
        entries.innerHTML = sorted.map(r => {
            const isUserReport = r.reportType === 'user';
            const typeChip = isUserReport
                ? `<span class="report-type-chip user-report"><i class="fa-solid fa-user-slash"></i> User Report</span>`
                : `<span class="report-type-chip post-report"><i class="fa-solid fa-newspaper"></i> Post Report</span>`;
            const reporter = r.userId || r.reportedBy || '—';
            return `
            <div class="report-entry">
                <div class="report-entry-reason">${esc(r.reason || 'No reason given')}</div>
                <div class="report-entry-time">${r.reportedAt ? new Date(r.reportedAt).toLocaleString() : '—'}</div>
                <div class="report-entry-meta">
                    ${typeChip}
                    <span class="report-reporter-chip"><i class="fa-solid fa-user" style="font-size:.65rem"></i>${esc(reporter)}</span>
                </div>
            </div>`;
        }).join('');
    }

    // Delete label
    document.getElementById('reportDeleteLabel').textContent = type === 'user' ? 'Ban User' : 'Delete Post';

    document.getElementById('reportDetailModal').classList.add('active');
}

function closeReportDetailModal(e) {
    if (!e || e.target === document.getElementById('reportDetailModal'))
        document.getElementById('reportDetailModal').classList.remove('active');
}

async function clearTargetReports() {
    if (!currentReportTarget) return;
    const { type, id } = currentReportTarget;
    if (!confirm(`Clear all reports for this ${type}? The content will remain.`)) return;

    const btn = document.getElementById('reportClearBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Clearing…';

    const result = await apiFetch(`/api/admin/posts/${id}/reports`, 'DELETE');

    btn.disabled = false;
    btn.innerHTML = '<i class="fa-solid fa-eraser"></i> Clear All Reports';

    if (result?.success) {
        // Update cache
        if (_postCache[id]) _postCache[id].reports = [];
        closeReportDetailModal();
        loadPosts(postsPage);
        loadReports(reportsPage);
        loadStats();
    } else {
        alert(result?.error || 'Failed to clear reports.');
    }
}

async function deleteReportTarget() {
    if (!currentReportTarget) return;
    const { type, id, data } = currentReportTarget;
    if (type === 'user') {
        if (!confirm(`Ban user "${data.userId}"?`)) return;
        await apiFetch(`/api/admin/users/${encodeURIComponent(data.userId)}/ban`, 'POST', { reason: 'Reported by users' });
    } else {
        if (!confirm('Delete this post permanently?')) return;
        await apiFetch(`/api/admin/posts/${id}`, 'DELETE');
    }
    closeReportDetailModal();
    loadPosts(postsPage);
    loadReports(reportsPage);
    loadStats();
}

// ── Helpers ────────────────────────────────────────────────────────────────
async function apiFetch(url, method = 'GET', body = null) {
    try {
        const opts = { method, headers: { 'Content-Type': 'application/json' } };
        if (body) opts.body = JSON.stringify(body);
        const res = await fetch(url, opts);
        return await res.json();
    } catch (e) { console.error('API error:', e); return null; }
}

function renderPagination(containerId, current, total, loadFn) {
    const el = document.getElementById(containerId);
    if (total <= 1) { el.innerHTML = ''; return; }
    let html = '';
    if (current > 1) html += `<button class="page-btn" onclick="${loadFn.name}(${current-1})">‹</button>`;
    for (let i = Math.max(1,current-2); i <= Math.min(total,current+2); i++) {
        html += `<button class="page-btn${i===current?' active':''}" onclick="${loadFn.name}(${i})">${i}</button>`;
    }
    if (current < total) html += `<button class="page-btn" onclick="${loadFn.name}(${current+1})">›</button>`;
    el.innerHTML = html;
}

function esc(str) {
    return String(str||'')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;')
        .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function safeJson(obj) {
    return JSON.stringify(obj)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/'/g, '\\u0027');
}