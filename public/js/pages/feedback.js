// ── feedback.js  (/public/js/pages/feedback.js) ───────────────────────────

// ── State ──────────────────────────────────────────────────────────────────
let fbAttachments = [];
const FB_MAX_FILES = 3;
const FB_MAX_SIZE  = 5 * 1024 * 1024; // 5 MB
let myTicketsLoaded = false;

// Status display helpers (shared with My Tickets view)
const FB_STATUS_COLORS = {
    new: '#f87171', open: '#f87171',
    in_progress: '#60a5fa',
    on_hold: '#fbbf24',
    resolved: '#4ade80',
    closed: '#9ca3af',
};
const FB_STATUS_LABELS = {
    new: 'Open', open: 'Open',
    in_progress: 'In Progress',
    on_hold: 'On Hold',
    resolved: 'Resolved',
    closed: 'Closed',
};
const FB_CATEGORY_LABELS = {
    general: 'General', bug: 'Bug Report', feature: 'Feature Request',
    ui: 'UI / Design', performance: 'Performance', other: 'Other',
};
const FB_CATEGORY_ICONS = {
    general: 'fa-comment', bug: 'fa-bug', feature: 'fa-lightbulb',
    ui: 'fa-palette', performance: 'fa-gauge-high', other: 'fa-ellipsis',
};

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    // Category pill clicks
    document.querySelectorAll('.fb-cat-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.fb-cat-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });

    // Privacy consent gates the submit button
    const consentEl = document.getElementById('fbPrivacyConsent');
    const submitBtn = document.getElementById('fbSubmitBtn');
    if (consentEl && submitBtn) {
        submitBtn.disabled = true;
        consentEl.addEventListener('change', () => {
            submitBtn.disabled = !consentEl.checked;
        });
    }

    // Anon toggle hides/shows contact email row
    const anonEl   = document.getElementById('fbAnon');
    const emailRow = document.getElementById('fbEmailRow');
    if (anonEl && emailRow) {
        emailRow.style.display = anonEl.checked ? 'none' : 'flex';
        anonEl.addEventListener('change', () => {
            emailRow.style.display = anonEl.checked ? 'none' : 'flex';
        });
    }
});

// ── Tab switching ──────────────────────────────────────────────────────────
function switchFbTab(tab) {
    const submit    = document.getElementById('fbPanelSubmit');
    const myTickets = document.getElementById('fbPanelMyTickets');
    const tabSubmit = document.getElementById('tabSubmit');
    const tabMT     = document.getElementById('tabMyTickets');

    if (tab === 'submit') {
        if (submit)    submit.style.display    = '';
        if (myTickets) myTickets.style.display = 'none';
        if (tabSubmit) tabSubmit.classList.add('active');
        if (tabMT)     tabMT.classList.remove('active');
    } else {
        if (submit)    submit.style.display    = 'none';
        if (myTickets) myTickets.style.display = '';
        if (tabSubmit) tabSubmit.classList.remove('active');
        if (tabMT)     tabMT.classList.add('active');
        if (!myTicketsLoaded) loadMyTickets();
    }

    // Clear alert when switching tabs
    const alertEl = document.getElementById('fbAlert');
    if (alertEl) alertEl.style.display = 'none';
}

// ═══════════════════════════════════════════════════════════════════════════
//  MY TICKETS
// ═══════════════════════════════════════════════════════════════════════════

async function loadMyTickets() {
    myTicketsLoaded = true;
    const loading = document.getElementById('myTicketsLoading');
    const empty   = document.getElementById('myTicketsEmpty');
    const list    = document.getElementById('myTicketsList');
    if (!list) return;

    if (loading) loading.style.display = 'flex';
    if (empty)   empty.style.display   = 'none';
    list.innerHTML = '';

    try {
        const res  = await fetch('/api/feedback/my-tickets');
        const data = await res.json();
        if (loading) loading.style.display = 'none';

        if (!data.tickets || !data.tickets.length) {
            if (empty) empty.style.display = 'flex';
            return;
        }

        // Update badge
        const badge = document.getElementById('myTicketsBadge');
        if (badge) {
            badge.textContent   = data.tickets.length;
            badge.style.display = 'inline';
        }

        list.innerHTML = data.tickets.map(t => renderTicketCard(t)).join('');

        // Wire up expand toggles
        list.querySelectorAll('.my-ticket-card-header').forEach(header => {
            header.addEventListener('click', () => toggleTicket(header.dataset.id, header));
        });
    } catch (err) {
        if (loading) loading.style.display = 'none';
        list.innerHTML = `<div class="fb-empty"><i class="fa-solid fa-circle-exclamation"></i><p>Failed to load tickets. Please try again.</p></div>`;
    }
}

function ticketNumShort(id) {
    return String(id).slice(-6).toUpperCase();
}

function renderTicketCard(t) {
    const statusColor = FB_STATUS_COLORS[t.status] || '#93c5fd';
    const statusLabel = FB_STATUS_LABELS[t.status] || t.status;
    const catLabel    = FB_CATEGORY_LABELS[t.category] || t.category;
    const catIcon     = FB_CATEGORY_ICONS[t.category]  || 'fa-comment';
    const replyCount  = (t.replies || []).length;
    const subject     = t.subject || t.message.substring(0, 60) + (t.message.length > 60 ? '…' : '');
    const preview     = t.message.substring(0, 80) + (t.message.length > 80 ? '…' : '');
    const date        = new Date(t.updatedAt || t.createdAt).toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' });
    const isClosed    = t.status === 'closed';

    return `
    <div class="my-ticket-card" id="tcard-${escHtml(String(t._id))}">
        <div class="my-ticket-card-header"
             data-id="${escHtml(String(t._id))}">
            <div class="my-ticket-num">#${ticketNumShort(t._id)}</div>
            <div class="my-ticket-info">
                <div class="my-ticket-subject">${escHtml(subject)}</div>
                <div class="my-ticket-preview">
                    <i class="fa-solid ${catIcon}" style="font-size:.75em;opacity:.6;margin-right:4px"></i>${escHtml(catLabel)}
                    ${replyCount ? `<span style="margin-left:8px;opacity:.55"><i class="fa-solid fa-reply" style="font-size:.75em"></i> ${replyCount} repl${replyCount===1?'y':'ies'}</span>` : ''}
                </div>
            </div>
            <div class="my-ticket-right">
                <span class="my-ticket-status" style="color:${statusColor};border-color:${statusColor}30;background:${statusColor}12">
                    ${escHtml(statusLabel)}
                </span>
                <span class="my-ticket-date">${date}</span>
            </div>
            <i class="fa-solid fa-chevron-down my-ticket-chevron"></i>
        </div>
        <div class="my-ticket-thread" id="tthread-${escHtml(String(t._id))}">
            <div style="padding:16px 0 4px; color:rgba(255,255,255,.25); font-size:.8rem; text-align:center">
                <i class="fa-solid fa-spinner fa-spin"></i> Loading thread…
            </div>
        </div>
    </div>`;
}

async function toggleTicket(ticketId, header) {
    const card   = document.getElementById(`tcard-${ticketId}`);
    const thread = document.getElementById(`tthread-${ticketId}`);
    if (!card || !thread) return;

    const isExpanded = card.classList.contains('expanded');
    if (isExpanded) {
        card.classList.remove('expanded');
        return;
    }

    card.classList.add('expanded');

    // Fetch full ticket detail if not already loaded
    if (!thread.dataset.loaded) {
        try {
            const res  = await fetch(`/api/feedback/${ticketId}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to load');
            thread.dataset.loaded = '1';
            renderTicketThread(thread, data.ticket);
        } catch (err) {
            thread.innerHTML = `<div class="thread-closed-notice" style="margin-top:16px">
                <i class="fa-solid fa-circle-exclamation"></i> Failed to load thread.
            </div>`;
        }
    }
}

function renderTicketThread(threadEl, t) {
    const isClosed  = t.status === 'closed';
    const canReply  = !isClosed;
    const catLabel  = FB_CATEGORY_LABELS[t.category] || t.category;
    const created   = new Date(t.createdAt).toLocaleString('en-GB', { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });

    // Separate admin replies from user replies
    const allReplies = (t.replies || []).filter(r => r.type !== 'internal'); // never show internal

    // Attachments
    const attachHtml = t.attachments && t.attachments.length
        ? `<div class="thread-attachments">
            ${t.attachments.map(a =>
                `<a class="thread-attach-img" href="${a.data}" target="_blank" rel="noopener">
                    <img src="${a.data}" alt="${escHtml(a.name || 'attachment')}">
                </a>`).join('')}
           </div>`
        : '';

    // All conversation messages
    const messagesHtml = `
        <div class="thread-messages" id="tmsgs-${escHtml(String(t._id))}">
            <!-- Original message -->
            <div class="thread-original">
                <div class="thread-original-label"><i class="fa-solid fa-ticket" style="margin-right:5px"></i>Original Ticket · ${escHtml(created)}</div>
                <div class="thread-original-body">${escHtml(t.message)}</div>
                ${attachHtml}
            </div>

            <!-- Replies -->
            ${allReplies.map(r => renderReplyBubble(r, t.authorId)).join('')}

            ${allReplies.length === 0
                ? '<div style="text-align:center;font-size:.82rem;color:rgba(255,255,255,.25);padding:12px 0">No replies yet</div>'
                : ''}
        </div>`;

    // Reply compose or closed notice
    let replyHtml = '';
    if (isClosed) {
        replyHtml = `
            <div class="thread-closed-notice">
                <i class="fa-solid fa-lock"></i>
                This ticket is closed and cannot receive new replies.
            </div>`;
    } else {
        replyHtml = `
            <div class="thread-reply-compose" id="tcompose-${escHtml(String(t._id))}">
                <textarea
                    id="treply-${escHtml(String(t._id))}"
                    placeholder="Write a reply…"
                    maxlength="2000"
                ></textarea>
                <button class="thread-reply-send" onclick="sendUserReply('${escHtml(String(t._id))}')">
                    <i class="fa-solid fa-paper-plane"></i> Send Reply
                </button>
            </div>`;
    }

    // Status / meta pills
    const statusColor = FB_STATUS_COLORS[t.status] || '#93c5fd';
    const statusLabel = FB_STATUS_LABELS[t.status] || t.status;
    threadEl.innerHTML = `
        <div class="ticket-thread-meta">
            <span class="ticket-thread-pill" style="color:${statusColor}">
                <i class="fa-solid fa-circle" style="font-size:.5rem"></i> ${escHtml(statusLabel)}
            </span>
            <span class="ticket-thread-pill">${escHtml(catLabel)}</span>
            ${t.isAnonymous
                ? '<span class="ticket-thread-pill"><i class="fa-solid fa-user-secret"></i> Anonymous</span>'
                : ''}
        </div>
        ${messagesHtml}
        ${replyHtml}`;
}

function renderReplyBubble(reply, authorId) {
    const isAdmin = reply.type === 'admin' || (!reply.type && reply.authorId !== authorId);
    const isUser  = reply.type === 'user'  || (!reply.type && reply.authorId === authorId);
    const cls     = isAdmin ? 'admin-reply' : 'user-reply';
    const icon    = isAdmin ? 'fa-shield-halved' : 'fa-user';
    const name    = isAdmin ? `Admin · ${escHtml(reply.authorId || 'Support')}` : 'You';
    const time    = new Date(reply.createdAt).toLocaleString('en-GB', {
        day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'
    });

    return `
    <div class="thread-bubble ${cls}">
        <div class="thread-bubble-avatar">
            <i class="fa-solid ${icon}"></i>
        </div>
        <div class="thread-bubble-content">
            <div class="thread-bubble-meta">
                <span class="thread-bubble-name">${name}</span>
                <span>${time}</span>
            </div>
            <div class="thread-bubble-body">${escHtml(reply.message)}</div>
        </div>
    </div>`;
}

async function sendUserReply(ticketId) {
    const textarea = document.getElementById(`treply-${ticketId}`);
    const btn      = document.querySelector(`#tcompose-${ticketId} .thread-reply-send`);
    if (!textarea || !btn) return;

    const message = textarea.value.trim();
    if (!message) return;

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending…';

    try {
        const res  = await fetch(`/api/feedback/${ticketId}/reply`, {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ message }),
        });
        const data = await res.json();

        if (res.ok && data.success) {
            textarea.value = '';
            // Append new bubble to thread
            const msgs = document.getElementById(`tmsgs-${ticketId}`);
            if (msgs) {
                // Remove "no replies" text if present
                msgs.querySelectorAll('[style*="No replies yet"]').forEach(el => el.remove());
                msgs.insertAdjacentHTML('beforeend', renderReplyBubble(data.reply, data.reply.authorId));
                msgs.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        } else {
            alert(data.error || 'Failed to send reply. Please try again.');
        }
    } catch (err) {
        alert('Network error. Please check your connection and try again.');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Send Reply';
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  SUBMIT NEW TICKET
// ═══════════════════════════════════════════════════════════════════════════

// ── Character counter ──────────────────────────────────────────────────────
function updateHint(inputId, hintId, max) {
    const el   = document.getElementById(inputId);
    const hint = document.getElementById(hintId);
    if (!el || !hint) return;
    const len = el.value.length;
    hint.textContent = `${len} / ${max}`;
    hint.style.color = len >= max ? '#f87171' : 'rgba(255,255,255,.28)';
}

// ── File handling ──────────────────────────────────────────────────────────
function handleFbFiles(files) {
    const remaining = FB_MAX_FILES - fbAttachments.length;
    if (remaining <= 0) { showAlert('You can attach up to 3 images.', 'error'); return; }

    Array.from(files).slice(0, remaining).forEach(file => {
        if (!file.type.startsWith('image/')) {
            showAlert(`"${file.name}" is not an image.`, 'error');
            return;
        }
        if (file.size > FB_MAX_SIZE) {
            showAlert(`"${file.name}" exceeds 5 MB.`, 'error');
            return;
        }
        const reader = new FileReader();
        reader.onload = e => {
            fbAttachments.push({ name: file.name, data: e.target.result });
            renderAttachPreview();
        };
        reader.readAsDataURL(file);
    });
    document.getElementById('fbFiles').value = '';
}

function removeAttach(idx) {
    fbAttachments.splice(idx, 1);
    renderAttachPreview();
}

function renderAttachPreview() {
    const container = document.getElementById('fbAttachPreview');
    if (!container) return;
    container.innerHTML = fbAttachments.map((a, i) => `
        <div class="fb-attach-item">
            <img src="${a.data}" alt="${escHtml(a.name)}" class="fb-attach-thumb">
            <button class="fb-attach-remove" onclick="removeAttach(${i})" title="Remove">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>`).join('');
}

// ── Device info ────────────────────────────────────────────────────────────
function collectDeviceInfo() {
    const ua = navigator.userAgent;
    return {
        browser:  detectBrowser(ua),
        os:       detectOS(ua),
        screen:   `${window.screen.width}×${window.screen.height}`,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
        language: navigator.language || 'unknown',
    };
}
function detectBrowser(ua) {
    if (/Edg\//.test(ua))       return 'Microsoft Edge';
    if (/OPR\/|Opera/.test(ua)) return 'Opera';
    if (/Chrome\//.test(ua))    return 'Chrome';
    if (/Firefox\//.test(ua))   return 'Firefox';
    if (/Safari\//.test(ua))    return 'Safari';
    return 'Unknown Browser';
}
function detectOS(ua) {
    if (/Windows NT 10/.test(ua)) return 'Windows 10/11';
    if (/Windows NT/.test(ua))    return 'Windows';
    if (/Mac OS X/.test(ua))      return 'macOS';
    if (/Android/.test(ua))       return 'Android';
    if (/iPhone|iPad/.test(ua))   return 'iOS';
    if (/Linux/.test(ua))         return 'Linux';
    return 'Unknown OS';
}

// ── Submit ─────────────────────────────────────────────────────────────────
async function submitFeedback() {
    const message        = document.getElementById('fbMessage')?.value.trim();
    const subject        = document.getElementById('fbSubject')?.value.trim();
    const contactEmail   = document.getElementById('fbContactEmail')?.value.trim() || '';
    const category       = document.querySelector('.fb-cat-btn.active')?.dataset.value || 'general';
    const isAnon         = document.getElementById('fbAnon')?.checked ?? true;
    const deviceConsent  = document.getElementById('fbDeviceConsent')?.checked ?? false;
    const privacyConsent = document.getElementById('fbPrivacyConsent')?.checked ?? false;

    if (!privacyConsent) { showAlert('You must agree to the privacy policy before submitting.', 'error'); return; }
    if (!message)        { showAlert('Please enter a message before submitting.', 'error'); return; }
    if (message.length < 10) { showAlert('Message is too short (minimum 10 characters).', 'error'); return; }
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        showAlert('Please enter a valid email address, or leave it blank.', 'error');
        return;
    }

    const btn = document.getElementById('fbSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Submitting…</span>';

    const payload = {
        category,
        subject,
        message,
        contactEmail: !isAnon && contactEmail ? contactEmail : '',
        isAnonymous:  isAnon,
        attachments:  fbAttachments.length ? fbAttachments : [],
        deviceInfo:   deviceConsent ? collectDeviceInfo() : null,
        privacyConsent: true,
    };

    try {
        const res  = await fetch('/api/feedback', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify(payload),
        });
        const data = await res.json();

        if (res.ok && data.success) {
            const ticketId = data.ticketId || '';
            showAlert(
                `Ticket submitted${ticketId ? ` (Ticket #${ticketId})` : ''}! We'll get back to you soon.`,
                'success'
            );
            // Reset form
            document.getElementById('fbMessage').value = '';
            if (document.getElementById('fbSubject'))       document.getElementById('fbSubject').value = '';
            if (document.getElementById('fbContactEmail'))  document.getElementById('fbContactEmail').value = '';
            document.querySelectorAll('.fb-cat-btn').forEach(b => b.classList.remove('active'));
            document.querySelector('.fb-cat-btn[data-value="general"]')?.classList.add('active');
            if (document.getElementById('fbAnon'))          document.getElementById('fbAnon').checked = false;
            if (document.getElementById('fbDeviceConsent')) document.getElementById('fbDeviceConsent').checked = false;
            if (document.getElementById('fbPrivacyConsent')) {
                document.getElementById('fbPrivacyConsent').checked = false;
                document.getElementById('fbPrivacyBox').classList.remove('consented');
                btn.disabled = true;
            }
            const emailRow = document.getElementById('fbEmailRow');
            if (emailRow) emailRow.style.display = 'flex';
            fbAttachments = [];
            renderAttachPreview();
            updateHint('fbMessage', 'messageHint', 2000);
            updateHint('fbSubject', 'subjectHint', 120);

            // Invalidate my-tickets cache so it reloads when visited
            myTicketsLoaded = false;

            // Offer to switch to My Tickets if logged in
            const tabMT = document.getElementById('tabMyTickets');
            if (tabMT) {
                setTimeout(() => {
                    showAlert(
                        `Ticket submitted! <button class="fb-link" style="background:none;border:none;cursor:pointer;font:inherit;padding:0" onclick="switchFbTab('my-tickets')">View it in My Tickets →</button>`,
                        'success'
                    );
                }, 1500);
            }
        } else {
            showAlert(data.error || 'Something went wrong. Please try again.', 'error');
            btn.disabled = false;
        }
    } catch (err) {
        console.error('Feedback submit error:', err);
        showAlert('Network error. Please check your connection and try again.', 'error');
        btn.disabled = false;
    } finally {
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> <span>Submit Ticket</span>';
    }
}

// ── UI Helpers ─────────────────────────────────────────────────────────────
function showAlert(msg, type) {
    const el = document.getElementById('fbAlert');
    if (!el) return;
    el.innerHTML     = msg;
    el.className     = `fb-alert fb-alert-${type}`;
    el.style.display = 'block';
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (type === 'success') setTimeout(() => { el.style.display = 'none'; }, 12000);
}

function escHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}