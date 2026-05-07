// ── State ──────────────────────────────────────────────────────────────────
let usersPage = 1, postsPage = 1;
let userSearchTimer;

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    loadStats();
    loadUsers(1);
});

// ── Tab switching ──────────────────────────────────────────────────────────
function switchTab(name) {
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.getElementById(`tab-${name}`).classList.remove('hidden');
    event.currentTarget.classList.add('active');
    if (name === 'users')         loadUsers(1);
    if (name === 'posts')         loadPosts(1);
    if (name === 'announcements') loadAnnouncements();
}

// ── Stats ──────────────────────────────────────────────────────────────────
async function loadStats() {
    const d = await apiFetch('/api/admin/stats');
    if (!d) return;
    document.getElementById('statUsers').textContent       = d.userCount;
    document.getElementById('statPosts').textContent       = d.postCount;
    document.getElementById('statStories').textContent     = d.storyCount;
    document.getElementById('statAnnouncements').textContent = d.announcementCount;
    document.getElementById('statBanned').textContent      = d.bannedCount;
    document.getElementById('statReported').textContent    = d.reportedCount;
    document.getElementById('statUptime').textContent      = fmtUptime(d.uptime);
    document.getElementById('statMemory').textContent      = `${d.memory.used}/${d.memory.total}`;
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
                    ${['user','moderator','admin'].map(r => `<option value="${r}"${u.role===r?' selected':''}>${r}</option>`).join('')}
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
    if (!e || e.target === document.getElementById('banModal')) document.getElementById('banModal').classList.remove('active');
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
    if (!e || e.target === document.getElementById('muteModal')) document.getElementById('muteModal').classList.remove('active');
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
    tbody.innerHTML = d.posts.map(p => `
        <tr>
            <td><a href="/profile/${esc(p.userId)}" target="_blank" class="admin-link">${esc(p.userId)}</a></td>
            <td class="post-content-cell">${esc(p.content || '').substring(0, 100)}${(p.media||[]).length ? ` <span class="media-badge">[${p.media.length} media]</span>` : ''}</td>
            <td>${(p.likes||[]).length}</td>
            <td><button class="admin-link" onclick="expandComments('${p._id}', this)">${(p.comments||[]).length} 💬</button></td>
            <td>${(p.reports||[]).length ? `<span class="badge-warn">${p.reports.length}</span>` : '0'}</td>
            <td>${new Date(p.createdAt).toLocaleDateString()}</td>
            <td><button class="btn-admin-sm btn-danger" onclick="deletePost('${p._id}')"><i class="fa-solid fa-trash"></i></button></td>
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
        </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;opacity:.5">No posts found.</td></tr>';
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
    const d = await apiFetch('/api/admin/announcements?page=1&limit=50');
    // fallback: the admin API returns paginated posts; announcements use different endpoint
    const anns = d?.posts || (await apiFetch('/api/announcements'))?.announcements || [];
    const list = document.getElementById('annList');
    list.innerHTML = anns.length ? anns.map(a => `
        <div class="ann-card">
            <div class="ann-card-header">
                <div>
                    <strong>${esc(a.title)}</strong>
                    ${a.version ? `<span class="ann-version">${esc(a.version)}</span>` : ''}
                    ${(a.tags||[]).map(t=>`<span class="ann-tag">${esc(t)}</span>`).join('')}
                </div>
                <div style="display:flex;gap:6px">
                    <button class="btn-admin-sm btn-warn" onclick="editAnnouncement(${JSON.stringify(a).replace(/</g,'&lt;')})"><i class="fa-solid fa-pen"></i></button>
                    <button class="btn-admin-sm btn-danger" onclick="deleteAnnouncement('${a._id}')"><i class="fa-solid fa-trash"></i></button>
                </div>
            </div>
            <p class="ann-body-preview">${esc(a.body).substring(0, 200)}${a.body.length > 200 ? '…' : ''}</p>
            <small style="opacity:.4">${new Date(a.createdAt).toLocaleString()}</small>
        </div>`).join('') : '<p style="opacity:.4;text-align:center">No announcements yet.</p>';
}

function openAnnModal(edit = false) {
    if (!edit) {
        document.getElementById('annEditId').value = '';
        document.getElementById('annModalTitle').textContent = 'New Announcement';
        document.getElementById('annTitle').value = '';
        document.getElementById('annBody').value = '';
        document.getElementById('annVersion').value = '';
        document.getElementById('annTags').value = '';
    }
    document.getElementById('annError').style.display = 'none';
    document.getElementById('annModal').classList.add('active');
}
function closeAnnModal(e) {
    if (!e || e.target === document.getElementById('annModal')) document.getElementById('annModal').classList.remove('active');
}
function editAnnouncement(a) {
    document.getElementById('annEditId').value = a._id;
    document.getElementById('annModalTitle').textContent = 'Edit Announcement';
    document.getElementById('annTitle').value = a.title || '';
    document.getElementById('annBody').value = a.body || '';
    document.getElementById('annVersion').value = a.version || '';
    document.getElementById('annTags').value = (a.tags || []).join(', ');
    openAnnModal(true);
}
async function submitAnnouncement() {
    const id    = document.getElementById('annEditId').value;
    const title = document.getElementById('annTitle').value.trim();
    const body  = document.getElementById('annBody').value.trim();
    const version = document.getElementById('annVersion').value.trim();
    const tags  = document.getElementById('annTags').value.split(',').map(t=>t.trim()).filter(Boolean);
    const errEl = document.getElementById('annError');
    if (!title || !body) { errEl.textContent = 'Title and body are required.'; errEl.style.display = 'block'; return; }
    errEl.style.display = 'none';
    const url    = id ? `/api/admin/announcements/${id}` : '/api/admin/announcements';
    const method = id ? 'PUT' : 'POST';
    const result = await apiFetch(url, method, { title, body, version, tags });
    if (result?.success || result?.id) { closeAnnModal(); loadAnnouncements(); loadStats(); }
    else { errEl.textContent = result?.error || 'Failed to save.'; errEl.style.display = 'block'; }
}
async function deleteAnnouncement(id) {
    if (!confirm('Delete this announcement?')) return;
    await apiFetch(`/api/admin/announcements/${id}`, 'DELETE');
    loadAnnouncements();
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
    for (let i = Math.max(1,current-2); i <= Math.min(total, current+2); i++) {
        html += `<button class="page-btn${i===current?' active':''}" onclick="${loadFn.name}(${i})">${i}</button>`;
    }
    if (current < total) html += `<button class="page-btn" onclick="${loadFn.name}(${current+1})">›</button>`;
    el.innerHTML = html;
}

function esc(str) {
    return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}