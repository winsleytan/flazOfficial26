// ═══════════════════════════════════════════════════════════════
//  FlazAI — Frontend Controller  (Redesigned)
// ═══════════════════════════════════════════════════════════════

// ── State ──────────────────────────────────────────────────────
const tabs = new Map();       // tabId → { title, messages, conversationId }
let activeTabId  = null;
let attachedFiles = [];       // [{ name, type, isImage, dataUrl }]  — max 10
let isLoading    = false;
let allConversations = [];

const MAX_FILES      = 10;
const MAX_FILE_BYTES = 5 * 1024 * 1024;   // 5 MB per file
const MAX_TOTAL_BYTES = 25 * 1024 * 1024; // 25 MB total
const ACCEPTED_TYPES = [
    'image/', 'application/pdf',
    'text/plain', 'text/markdown', 'text/csv',
    'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
];

// ── Rate-limit config (must mirror server constants) ────────────
const RL_KEY      = 'flazai_rl_v2';
const RL_GUEST_LIMIT = 3;
const RL_USER_LIMIT  = 50;
const RL_WINDOW_MS   = 2 * 60 * 60 * 1000; // 2 hours

// ── marked.js config ──────────────────────────────────────────
marked.setOptions({ breaks: true, gfm: true });

const renderer = new marked.Renderer();
renderer.code = (code, lang) => {
    const highlighted = lang && hljs.getLanguage(lang)
        ? hljs.highlight(code, { language: lang }).value
        : hljs.highlightAuto(code).value;
    return `<div class="code-block">
        <div class="code-header">
            <span class="code-lang">${lang || 'code'}</span>
            <button class="code-copy-btn" onclick="copyCode(this)">
                <i class="fa-solid fa-copy"></i> Copy
            </button>
        </div>
        <pre><code class="hljs language-${lang || ''}">${highlighted}</code></pre>
    </div>`;
};
marked.use({ renderer });

// ═══════════════════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
    createTab();
    loadHistory();
    initSpeech();
    initRateLimit();

    document.getElementById('user-input').addEventListener('input', refreshSendBtn);
});

// ═══════════════════════════════════════════════════════════════
//  RATE LIMIT — client-side tracking
// ═══════════════════════════════════════════════════════════════
function getRLData() {
    try {
        const raw = localStorage.getItem(RL_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch { return null; }
}
function setRLData(data) {
    try { localStorage.setItem(RL_KEY, JSON.stringify(data)); } catch {}
}

function initRateLimit() {
    const loggedIn = isUserLoggedIn === 'true';
    const now = Date.now();
    let data = getRLData();

    if (!data || now > data.resetAt || data.loggedIn !== loggedIn) {
        data = {
            used: 0,
            limit: loggedIn ? RL_USER_LIMIT : RL_GUEST_LIMIT,
            resetAt: now + RL_WINDOW_MS,
            loggedIn
        };
        setRLData(data);
    }
    updateRateLimitBar();
    startRLTimer();
}

function incrementRateLimit() {
    const data = getRLData();
    if (!data) return;
    const now = Date.now();
    if (now > data.resetAt) {
        data.used = 0;
        data.resetAt = now + RL_WINDOW_MS;
    }
    data.used = Math.min(data.used + 1, data.limit);
    setRLData(data);
    updateRateLimitBar();
    checkRLToast(data);
}

function updateRateLimitBar() {
    const data = getRLData();
    const barWrap  = document.getElementById('rl-bar-wrap');
    const barFill  = document.getElementById('rl-bar-fill');
    const barLabel = document.getElementById('rl-bar-label');
    if (!barWrap || !barFill || !barLabel || !data) return;

    const now = Date.now();
    // Reset expired window silently
    if (now > data.resetAt) {
        data.used = 0;
        data.resetAt = now + RL_WINDOW_MS;
        setRLData(data);
    }

    const { used, limit, resetAt } = data;
    const pct = Math.min(100, (used / limit) * 100);

    // Show bar only after first message is sent
    barWrap.style.display = used > 0 ? 'flex' : 'none';

    barFill.style.width = pct + '%';

    // Colour tier
    let tier = '';
    if (pct >= 95)      tier = 'danger';
    else if (pct >= 80) tier = 'alert';
    else if (pct >= 60) tier = 'warn';

    barFill.className  = 'rl-bar-fill'  + (tier ? ' ' + tier : '');
    barLabel.className = 'rl-bar-label' + (tier ? ' ' + tier : '');

    // Reset countdown
    const diff = Math.max(0, resetAt - now);
    const hrs  = Math.floor(diff / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const resetStr = hrs > 0 ? `${hrs}h ${mins}m` : mins > 0 ? `${mins}m` : 'soon';

    barLabel.textContent = `${used}/${limit} msgs · resets in ${resetStr}`;
}

// Keep the reset countdown live
function startRLTimer() {
    setInterval(() => updateRateLimitBar(), 30_000);
}

// Toast throttle — show once per tier crossing per session
const shownToasts = new Set();

function checkRLToast(data) {
    if (!data) return;
    const pct = (data.used / data.limit) * 100;
    const remaining = data.limit - data.used;

    if (pct >= 100 && !shownToasts.has('danger')) {
        shownToasts.add('danger');
        showRLToast(
            'fa-ban', 'toast-danger',
            'Message limit reached',
            `You've used all ${data.limit} messages. The limit resets automatically.`
        );
    } else if (pct >= 90 && !shownToasts.has('alert')) {
        shownToasts.add('alert');
        showRLToast(
            'fa-triangle-exclamation', 'toast-alert',
            'Almost at the limit',
            `Only <strong>${remaining}</strong> message${remaining === 1 ? '' : 's'} remaining before cooldown.`
        );
    } else if (pct >= 75 && !shownToasts.has('warn')) {
        shownToasts.add('warn');
        showRLToast(
            'fa-circle-info', 'toast-warn',
            'Approaching message limit',
            `${remaining} messages left in this window.`
        );
    }
}

function showRLToast(icon, cls, title, bodyHtml) {
    // Remove any existing toast
    document.querySelectorAll('.rl-toast').forEach(t => t.remove());

    const toast = document.createElement('div');
    toast.className = `rl-toast ${cls}`;
    toast.innerHTML = `
        <i class="fa-solid ${icon}"></i>
        <div>
            <strong>${title}</strong>
            <div class="rl-toast-body">${bodyHtml}</div>
        </div>`;
    document.body.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('visible'));
    setTimeout(() => {
        toast.classList.remove('visible');
        setTimeout(() => toast.remove(), 350);
    }, 5000);
}

// ═══════════════════════════════════════════════════════════════
//  TABS
// ═══════════════════════════════════════════════════════════════
function createTab(conversationId = null, title = 'New Chat', messages = []) {
    const id = conversationId || ('tab_' + Date.now());
    tabs.set(id, { title, messages: [...messages], conversationId });
    renderTabsBar();
    switchTab(id);
    return id;
}

function renderTabsBar() {
    const bar = document.getElementById('tabs-bar');
    bar.innerHTML = '';
    tabs.forEach((tab, id) => {
        const el = document.createElement('div');
        el.className = 'chat-tab' + (id === activeTabId ? ' active' : '');
        el.dataset.tabId = id;
        el.innerHTML = `
            <i class="fa-regular fa-comment tab-icon"></i>
            <span class="tab-title" title="${escapeHtml(tab.title)}">${escapeHtml(tab.title)}</span>
            <button class="tab-close" onclick="event.stopPropagation();closeTab('${id}')" title="Close">
                <i class="fa-solid fa-xmark"></i>
            </button>`;
        el.addEventListener('click', () => switchTab(id));
        bar.appendChild(el);
    });
}

function switchTab(id) {
    if (!tabs.has(id)) return;
    activeTabId = id;
    renderTabsBar();
    const tab = tabs.get(id);
    const chatWindow = document.getElementById('chat-window');
    chatWindow.innerHTML = '';

    if (tab.messages.length === 0) {
        showWelcome();
    } else {
        tab.messages.forEach(msg => appendMessage(msg.role, msg.content, msg.attachments || [], msg.image, false));
        chatWindow.scrollTop = chatWindow.scrollHeight;
    }
}

function closeTab(id) {
    tabs.delete(id);
    if (activeTabId === id) {
        const remaining = [...tabs.keys()];
        remaining.length > 0 ? switchTab(remaining[remaining.length - 1]) : createTab();
    } else {
        renderTabsBar();
    }
}

function showWelcome() {
    const welcomeName = isUserLoggedIn === 'true'
        ? `, <span class="welcome-name">${escapeHtml(currentUserName)}</span>`
        : '';
    document.getElementById('chat-window').innerHTML = `
    <div class="welcome-screen" id="welcome-screen">
        <div class="welcome-glow"></div>
        <div class="welcome-orb"></div>
        <div class="welcome-badge">⚡ FlazAI</div>
        <h2 class="welcome-title">How can I help you${welcomeName}?</h2>
        <p class="welcome-sub">Pick a model below, attach files, or dive straight in.</p>
        <div class="quick-actions">
            <button onclick="quickPrompt('What features does FlazOfficial26 have?')"><i class="fa-solid fa-globe"></i> About this site</button>
            <button onclick="quickPrompt('I want to do a complain or suggest something.')"><i class="fa-solid fa-comment"></i> How to feedback?</button>
            <button onclick="quickPrompt('I want to join Discord server')"><i class="fa-brands fa-discord"></i> Join Discord</button>
            <button onclick="quickPrompt('Tell me a joke')"><i class="fa-solid fa-face-grin-squint"></i> Tell me a joke</button>
            <button onclick="quickPrompt('Help me debug some code')"><i class="fa-solid fa-code"></i> Help with code</button>
        </div>
    </div>`;
}

function quickPrompt(text) {
    document.getElementById('user-input').value = text;
    autoResize(document.getElementById('user-input'));
    updateCharCount();
    refreshSendBtn();
    sendMessage();
}

// ═══════════════════════════════════════════════════════════════
//  SEND MESSAGE
// ═══════════════════════════════════════════════════════════════
async function sendMessage() {
    if (isLoading) return;
    const input   = document.getElementById('user-input');
    const message = input.value.trim();
    const model   = document.getElementById('model-select').value;
    if (!message && attachedFiles.length === 0) return;

    isLoading = true;
    document.getElementById('send-btn').disabled = true;
    input.value = '';
    autoResize(input);
    updateCharCount();

    const welcome = document.getElementById('welcome-screen');
    if (welcome) welcome.remove();

    const currentTab   = tabs.get(activeTabId);
    const filesToSend  = [...attachedFiles];
    const firstImage   = filesToSend.find(f => f.isImage)?.dataUrl || null;

    currentTab.messages.push({ role: 'user', content: message, attachments: filesToSend, image: firstImage });
    appendMessage('user', message, filesToSend, firstImage);

    // Clear attachments
    clearAttachments();

    if (currentTab.title === 'New Chat' && message) {
        currentTab.title = message.length > 28 ? message.slice(0, 28) + '…' : message;
        renderTabsBar();
    }

    const typingId = showTyping();

    try {
        const convoId = currentTab.conversationId;

        // Send all images (array) + first image (backward compat with server)
        const resp = await fetch('/flazai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message,
                model,
                image: firstImage,                          // backward compat
                images: filesToSend.map(f => f.dataUrl),    // multi-file (for future server support)
                conversationId: convoId
            })
        });

        const data = await resp.json();
        removeTyping(typingId);

        currentTab.conversationId = data.conversationId;
        currentTab.messages.push({ role: 'ai', content: data.reply });
        appendMessage('ai', data.reply, []);

        // Count this message against the rate limit
        incrementRateLimit();

        loadHistory();

    } catch (err) {
        removeTyping(typingId);
        appendMessage('ai', '⚡ Network error. Please check your connection and try again.', []);
    }

    isLoading = false;
    refreshSendBtn();
    input.focus();
}

// ═══════════════════════════════════════════════════════════════
//  RENDER MESSAGES
// ═══════════════════════════════════════════════════════════════
function appendMessage(role, content, attachments = [], legacyImage = null, scroll = true) {
    const chatWindow = document.getElementById('chat-window');
    const isUser     = role === 'user';

    const el  = document.createElement('div');
    el.className = `message ${isUser ? 'user' : 'ai'}`;

    const now     = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Build attachments HTML
    let attachHtml = '';
    const files = attachments && attachments.length ? attachments : [];
    if (files.length > 0) {
        const chips = files.map(f => {
            if (f.isImage) {
                return `<img src="${f.dataUrl}" class="msg-image" alt="${escapeHtml(f.name)}" onclick="openImageFull(this.src)">`;
            }
            const iconInfo = getFileIcon(f.type || '');
            return `<div class="msg-file-chip"><i class="fa-solid ${iconInfo.icon} ${iconInfo.cls}"></i><span>${escapeHtml(f.name)}</span></div>`;
        }).join('');
        attachHtml = `<div class="msg-attachments">${chips}</div>`;
    } else if (legacyImage) {
        // backward compat: single image stored as dataUrl
        attachHtml = `<div class="msg-attachments"><img src="${legacyImage}" class="msg-image" alt="Attached" onclick="openImageFull(this.src)"></div>`;
    }

    const contentHtml = isUser
        ? `<div class="msg-text user-text">${escapeHtml(content)}</div>`
        : `<div class="msg-text ai-text">${marked.parse(content || '')}</div>`;

    const regenerateBtn = !isUser
        ? `<button class="msg-copy-btn" onclick="regenerate()" title="Regenerate">
               <i class="fa-solid fa-rotate-right"></i>
           </button>`
        : '';

    el.innerHTML = `
        <div class="avatar ${isUser ? 'user-avatar' : 'ai-avatar'}">
            ${isUser ? '<i class="fa-solid fa-user"></i>' : '⚡'}
        </div>
        <div class="message-body">
            ${attachHtml}
            ${contentHtml}
            <div class="msg-meta">
                <span class="msg-time">${timeStr}</span>
                <button class="msg-copy-btn" onclick="copyMessage(this)" title="Copy">
                    <i class="fa-regular fa-copy"></i>
                </button>
                ${regenerateBtn}
            </div>
        </div>`;

    chatWindow.appendChild(el);
    if (scroll) chatWindow.scrollTop = chatWindow.scrollHeight;
    el.querySelectorAll('pre code').forEach(b => hljs.highlightElement(b));
}

function showTyping() {
    const chatWindow = document.getElementById('chat-window');
    const id = 'typing_' + Date.now();
    const el = document.createElement('div');
    el.className = 'message ai';
    el.id = id;
    el.innerHTML = `
        <div class="avatar ai-avatar">⚡</div>
        <div class="message-body">
            <div class="typing-dots">
                <span></span><span></span><span></span>
            </div>
        </div>`;
    chatWindow.appendChild(el);
    chatWindow.scrollTop = chatWindow.scrollHeight;
    return id;
}

function removeTyping(id) {
    const el = document.getElementById(id);
    if (el) el.remove();
}

// ═══════════════════════════════════════════════════════════════
//  MULTI-FILE ATTACHMENT
// ═══════════════════════════════════════════════════════════════
function handleFileUpload(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = ''; // reset input so same file can be re-added

    if (files.length === 0) return;

    let errors = [];

    for (const file of files) {
        if (attachedFiles.length >= MAX_FILES) {
            errors.push(`Max ${MAX_FILES} files allowed.`);
            break;
        }
        // Type check
        const allowed = ACCEPTED_TYPES.some(t => file.type.startsWith(t));
        if (!allowed) {
            errors.push(`"${file.name}" — unsupported file type.`);
            continue;
        }
        // Per-file size
        if (file.size > MAX_FILE_BYTES) {
            errors.push(`"${file.name}" exceeds 5 MB limit.`);
            continue;
        }
        // Total size
        const currentTotal = attachedFiles.reduce((s, f) => s + (f.size || 0), 0);
        if (currentTotal + file.size > MAX_TOTAL_BYTES) {
            errors.push(`Total attachment size exceeds 25 MB.`);
            break;
        }
        // Duplicate name check
        if (attachedFiles.some(f => f.name === file.name)) continue;

        // All good — read file
        const reader = new FileReader();
        reader.onload = (e) => {
            attachedFiles.push({
                name:    file.name,
                type:    file.type,
                size:    file.size,
                isImage: file.type.startsWith('image/'),
                dataUrl: e.target.result
            });
            renderAttachmentPreview();
            refreshSendBtn();
        };
        reader.readAsDataURL(file);
    }

    if (errors.length > 0) {
        // Show first error as a brief toast
        showRLToast('fa-circle-exclamation', 'toast-alert', 'Attachment error', errors[0]);
    }
}

function removeFile(index) {
    attachedFiles.splice(index, 1);
    renderAttachmentPreview();
    refreshSendBtn();
}

function clearAttachments() {
    attachedFiles = [];
    renderAttachmentPreview();
    refreshSendBtn();
}

function renderAttachmentPreview() {
    const wrap   = document.getElementById('attachment-strip-wrap');
    const list   = document.getElementById('attachment-list');
    const badge  = document.getElementById('attach-badge');
    const label  = document.getElementById('attachment-count-label');
    if (!wrap || !list) return;

    if (attachedFiles.length === 0) {
        wrap.style.display = 'none';
        if (badge) badge.style.display = 'none';
        return;
    }

    wrap.style.display = 'flex';
    if (badge) { badge.textContent = attachedFiles.length; badge.style.display = 'flex'; }
    if (label) label.textContent = `${attachedFiles.length} / ${MAX_FILES}`;

    list.innerHTML = '';
    attachedFiles.forEach((f, i) => {
        const chip = document.createElement('div');
        chip.className = 'attachment-chip ' + (f.isImage ? 'is-image' : 'is-file');

        if (f.isImage) {
            chip.innerHTML = `
                <div class="chip-inner">
                    <img src="${f.dataUrl}" alt="${escapeHtml(f.name)}">
                </div>
                <button class="chip-remove-btn" onclick="removeFile(${i})" title="Remove">
                    <i class="fa-solid fa-xmark"></i>
                </button>`;
        } else {
            const icon = getFileIcon(f.type);
            chip.innerHTML = `
                <div class="chip-inner">
                    <i class="fa-solid ${icon.icon} chip-file-icon ${icon.cls}"></i>
                    <span class="chip-file-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
                </div>
                <button class="chip-remove-btn" onclick="removeFile(${i})" title="Remove">
                    <i class="fa-solid fa-xmark"></i>
                </button>`;
        }
        list.appendChild(chip);
    });
}

function getFileIcon(mimeType) {
    if (mimeType.includes('pdf'))  return { icon: 'fa-file-pdf',  cls: 'pdf' };
    if (mimeType.includes('word')) return { icon: 'fa-file-word', cls: 'doc' };
    if (mimeType.includes('json')) return { icon: 'fa-file-code', cls: 'data' };
    if (mimeType.includes('csv'))  return { icon: 'fa-file-csv',  cls: 'data' };
    return { icon: 'fa-file-lines', cls: 'text' };
}

function openImageFull(src) {
    const overlay = document.createElement('div');
    overlay.className = 'image-full-overlay';
    overlay.innerHTML = `<img src="${src}" alt="Full size"><button onclick="this.parentElement.remove()"><i class="fa-solid fa-xmark"></i></button>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
}

// ═══════════════════════════════════════════════════════════════
//  HISTORY DRAWER
// ═══════════════════════════════════════════════════════════════
async function loadHistory() {
    const listEl = document.getElementById('history-list');
    if (!listEl) return;
    try {
        const resp = await fetch('/flazai/conversations');
        const data = await resp.json();
        allConversations = data.conversations || [];
        renderHistoryList(allConversations);
    } catch {
        if (listEl) listEl.innerHTML = '<div class="history-empty">Failed to load history.</div>';
    }
}

function renderHistoryList(conversations) {
    const listEl = document.getElementById('history-list');
    if (!listEl) return;
    if (conversations.length === 0) {
        listEl.innerHTML = '<div class="history-empty"><i class="fa-regular fa-comment-dots"></i><br>No conversations yet.</div>';
        return;
    }
    listEl.innerHTML = '';
    conversations.forEach(c => {
        const id    = c._id;
        const title = c.firstMessage
            ? (c.firstMessage.length > 40 ? c.firstMessage.slice(0, 40) + '…' : c.firstMessage)
            : 'Conversation';
        const date = new Date(c.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });
        const item = document.createElement('div');
        item.className = 'history-item';
        item.dataset.id = id;
        item.innerHTML = `
            <div class="history-item-body" onclick="loadConversation('${id}','${escapeHtml(title).replace(/'/g,"\\'")}')">
                <span class="history-item-title">${escapeHtml(title)}</span>
                <span class="history-item-date">${date}</span>
            </div>
            <button class="history-delete-btn" onclick="deleteConversation('${id}',event)" title="Delete">
                <i class="fa-solid fa-trash-can"></i>
            </button>`;
        listEl.appendChild(item);
    });
}

function filterHistory(query) {
    const q = query.toLowerCase();
    renderHistoryList(allConversations.filter(c => (c.firstMessage||'').toLowerCase().includes(q)));
}

async function loadConversation(conversationId, title) {
    for (const [id, tab] of tabs) {
        if (tab.conversationId === conversationId) { switchTab(id); closeHistory(); return; }
    }
    try {
        const resp = await fetch(`/flazai/conversations/${conversationId}/messages`);
        const data = await resp.json();
        createTab(conversationId, title, data.messages || []);
        closeHistory();
    } catch { alert('Failed to load conversation.'); }
}

async function deleteConversation(conversationId, event) {
    event.stopPropagation();
    if (!confirm('Delete this conversation? This cannot be undone.')) return;
    try {
        await fetch(`/flazai/conversations/${conversationId}`, { method: 'DELETE' });
        for (const [id, tab] of tabs) {
            if (tab.conversationId === conversationId) closeTab(id);
        }
        await loadHistory();
    } catch { alert('Failed to delete conversation.'); }
}

function toggleHistory() {
    document.getElementById('history-drawer').classList.toggle('open');
    document.getElementById('history-overlay').classList.toggle('open');
}
function closeHistory() {
    document.getElementById('history-drawer').classList.remove('open');
    document.getElementById('history-overlay').classList.remove('open');
}

// ═══════════════════════════════════════════════════════════════
//  SPEECH-TO-TEXT
// ═══════════════════════════════════════════════════════════════
let recognition = null;
let isRecording = false;

function initSpeech() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        const micBtn = document.getElementById('mic-btn');
        if (micBtn) { micBtn.title = 'Voice input not supported'; micBtn.style.opacity = '0.3'; micBtn.disabled = true; }
        return;
    }
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'zh-CN';

    recognition.onstart = () => {
        isRecording = true;
        document.getElementById('mic-btn').classList.add('recording');
        document.getElementById('mic-icon').className = 'fa-solid fa-stop';
        document.getElementById('user-input').placeholder = '🎙 Listening…';
    };
    recognition.onresult = (e) => {
        const transcript = Array.from(e.results).map(r => r[0].transcript).join('');
        document.getElementById('user-input').value = transcript;
        autoResize(document.getElementById('user-input'));
        updateCharCount();
        refreshSendBtn();
    };
    const endSpeech = () => {
        isRecording = false;
        document.getElementById('mic-btn').classList.remove('recording');
        document.getElementById('mic-icon').className = 'fa-solid fa-microphone';
        document.getElementById('user-input').placeholder = 'Message FlazAI… (Shift+Enter for new line)';
    };
    recognition.onend   = endSpeech;
    recognition.onerror = (e) => { console.warn('Speech error:', e.error); endSpeech(); };
}

function toggleMic() {
    if (!recognition) return;
    isRecording ? recognition.stop() : recognition.start();
}

// ═══════════════════════════════════════════════════════════════
//  UTILITIES
// ═══════════════════════════════════════════════════════════════
function handleKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
}

function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
}

function updateCharCount() {
    const len = document.getElementById('user-input').value.length;
    const el  = document.getElementById('char-count');
    el.textContent = `${len} / 4000`;
    el.style.color = len > 3800 ? '#f87171' : len > 3500 ? '#fbbf24' : 'rgba(255,255,255,0.3)';
}

function refreshSendBtn() {
    const val = document.getElementById('user-input').value.trim();
    document.getElementById('send-btn').disabled = val.length === 0 && attachedFiles.length === 0;
}

function copyMessage(btn) {
    const msgText = btn.closest('.message-body').querySelector('.msg-text');
    if (!msgText) return;
    navigator.clipboard.writeText(msgText.innerText || msgText.textContent).then(() => {
        btn.innerHTML = '<i class="fa-solid fa-check"></i>';
        setTimeout(() => btn.innerHTML = '<i class="fa-regular fa-copy"></i>', 1500);
    });
}

function copyCode(btn) {
    const code = btn.closest('.code-block').querySelector('code');
    navigator.clipboard.writeText(code.innerText).then(() => {
        btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => btn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy', 1500);
    });
}

function regenerate() {
    const tab = tabs.get(activeTabId);
    if (!tab || tab.messages.length === 0) return;
    const lastUser = [...tab.messages].reverse().find(m => m.role === 'user');
    if (!lastUser) return;
    if (tab.messages[tab.messages.length - 1].role === 'ai') tab.messages.pop();
    switchTab(activeTabId);
    const input = document.getElementById('user-input');
    input.value = lastUser.content;
    attachedFiles = lastUser.attachments ? [...lastUser.attachments] : [];
    renderAttachmentPreview();
    refreshSendBtn();
    sendMessage();
}

function clearChat() {
    if (!confirm('Clear this chat? This only removes messages from this tab.')) return;
    const tab = tabs.get(activeTabId);
    if (tab) { tab.messages = []; tab.title = 'New Chat'; }
    clearAttachments();
    switchTab(activeTabId);
    renderTabsBar();
}

function exportChat() {
    const tab = tabs.get(activeTabId);
    if (!tab || tab.messages.length === 0) { alert('Nothing to export.'); return; }
    const model = document.getElementById('model-select').value;
    let txt = `FlazAI Chat Export\nModel: ${model}\nDate: ${new Date().toLocaleString()}\n${'─'.repeat(40)}\n\n`;
    tab.messages.forEach(m => {
        txt += `[${m.role === 'user' ? 'You' : 'FlazAI'}]\n${m.content || ''}\n\n`;
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
    a.download = `flazai-chat-${Date.now()}.txt`;
    a.click();
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
              .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ═══════════════════════════════════════════════════════════════
//  LIVE COUNTDOWN TIMERS (for server-side rate-limit messages)
// ═══════════════════════════════════════════════════════════════
setInterval(() => {
    document.querySelectorAll('.countdown-timer').forEach(el => {
        const resetTime = parseInt(el.getAttribute('data-reset'), 10);
        const diff = resetTime - Date.now();
        if (diff <= 0) {
            el.innerHTML = '<i class="fa-solid fa-check"></i> Ready! You can send messages now.';
            el.style.color = '#4ade80';
        } else {
            const h = Math.floor(diff / 3600000).toString().padStart(2,'0');
            const m = Math.floor((diff % 3600000) / 60000).toString().padStart(2,'0');
            const s = Math.floor((diff % 60000) / 1000).toString().padStart(2,'0');
            el.innerHTML = `<i class="fa-regular fa-clock"></i> ⏳ ${h}:${m}:${s}`;
        }
    });
}, 1000);

// ═══════════════════════════════════════════════════════════════
//  TEXT-TO-SPEECH (TTS) ADD-ON
// ═══════════════════════════════════════════════════════════════
(function () {
    const style = document.createElement('style');
    style.textContent = `
        .msg-tts-btn { margin-left: 2px; }
        .msg-tts-btn.speaking i, .speak-btn.speaking i {
            color: #60a5fa !important;
            animation: ttsPulse 1.5s infinite;
        }
        @keyframes ttsPulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
    `;
    document.head.appendChild(style);

    let currentUtterance = null;
    let currentButton    = null;
    let flazVoices       = [];

    function loadVoices() { flazVoices = window.speechSynthesis.getVoices(); }
    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    function resetButton(btn) {
        if (!btn) return;
        btn.classList.remove('speaking');
        btn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
    }
    function setSpeakingButton(btn) {
        if (!btn) return;
        btn.classList.add('speaking');
        btn.innerHTML = '<i class="fa-solid fa-pause"></i>';
    }

    function speakResponse(text, btn) {
        const speech = window.speechSynthesis;
        if (speech.speaking && currentButton === btn) {
            speech.cancel(); resetButton(btn);
            currentUtterance = null; currentButton = null;
            return;
        }
        if (speech.speaking) { speech.cancel(); resetButton(currentButton); }

        const utterance  = new SpeechSynthesisUtterance(text);
        currentUtterance = utterance;
        currentButton    = btn;

        const isChinese  = /[\u4E00-\u9FFF]/.test(text);
        let selectedVoice = null;
        if (isChinese) {
            selectedVoice = flazVoices.find(v => v.lang === 'zh-CN') ||
                            flazVoices.find(v => v.lang.includes('zh'));
            utterance.lang = 'zh-CN';
        } else {
            selectedVoice = flazVoices.find(v => v.lang === 'en-US') ||
                            flazVoices.find(v => v.lang.startsWith('en'));
            utterance.lang = 'en-US';
        }
        if (selectedVoice) utterance.voice = selectedVoice;
        utterance.rate = 1; utterance.pitch = 1;

        utterance.onstart = () => setSpeakingButton(btn);
        utterance.onend = utterance.onerror = () => {
            resetButton(btn);
            if (currentUtterance === utterance) { currentUtterance = null; currentButton = null; }
        };
        speech.speak(utterance);
    }

    function injectTTSButton(messageEl) {
        if (messageEl.querySelector('.msg-tts-btn')) return;
        const meta = messageEl.querySelector('.msg-meta');
        if (!meta) return;
        const btn = document.createElement('button');
        btn.className = 'msg-copy-btn msg-tts-btn';
        btn.title = 'Speak aloud';
        btn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
        btn.onclick = (e) => {
            e.stopPropagation();
            const msgTextEl = messageEl.querySelector('.msg-text');
            if (!msgTextEl) return;
            speakResponse(msgTextEl.innerText || msgTextEl.textContent, btn);
        };
        const copyBtn = meta.querySelector('.fa-copy')?.parentElement;
        copyBtn ? meta.insertBefore(btn, copyBtn.nextSibling) : meta.appendChild(btn);
    }

    function stopAllSpeech() {
        window.speechSynthesis.cancel();
        resetButton(currentButton);
        currentUtterance = null; currentButton = null;
    }

    // Observe new AI messages and inject TTS button
    const observer = new MutationObserver(mutations => {
        for (const m of mutations) {
            for (const node of m.addedNodes) {
                if (node.nodeType === 1 && node.classList.contains('message') && node.classList.contains('ai')) {
                    if (node.id && node.id.startsWith('typing_')) continue;
                    setTimeout(() => injectTTSButton(node), 60);
                }
            }
        }
    });

    function init() {
        const chatWindow = document.getElementById('chat-window');
        if (!chatWindow) { setTimeout(init, 500); return; }
        observer.observe(chatWindow, { childList: true });
        chatWindow.querySelectorAll('.message.ai').forEach(injectTTSButton);
    }

    window.addEventListener('beforeunload', stopAllSpeech);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopAllSpeech(); });
    window.speakResponse = speakResponse;

    document.readyState === 'loading'
        ? document.addEventListener('DOMContentLoaded', init)
        : init();
})();