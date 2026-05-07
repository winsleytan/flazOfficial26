// ═══════════════════════════════════════════════════════════════
    //  FlazAI — Frontend Controller
    // ═══════════════════════════════════════════════════════════════

    // ── State ──────────────────────────────────────────────────────
    const tabs = new Map();      // tabId → { title, messages, conversationId }
    let activeTabId = null;
    let attachedImage = null;
    let isLoading = false;
    let allConversations = [];   // cache for history drawer
    let currentUtterance = null;
    let speechInstance = window.speechSynthesis;

    // ── marked.js config ──────────────────────────────────────────
    marked.setOptions({
        highlight: (code, lang) => {
            if (lang && hljs.getLanguage(lang)) {
                return hljs.highlight(code, { language: lang }).value;
            }
            return hljs.highlightAuto(code).value;
        },
        breaks: true,
        gfm: true
    });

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

        // Enable send btn on input
        document.getElementById('user-input').addEventListener('input', () => {
            const val = document.getElementById('user-input').value.trim();
            document.getElementById('send-btn').disabled = val.length === 0 && !attachedImage;
        });
    });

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
                <button class="tab-close" onclick="event.stopPropagation(); closeTab('${id}')" title="Close tab">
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
            tab.messages.forEach(msg => {
                appendMessage(msg.role, msg.content, msg.image, false);
            });
            chatWindow.scrollTop = chatWindow.scrollHeight;
        }
    }

    function closeTab(id) {
        tabs.delete(id);
        if (activeTabId === id) {
            const remaining = [...tabs.keys()];
            if (remaining.length > 0) {
                switchTab(remaining[remaining.length - 1]);
            } else {
                createTab();
            }
        } else {
            renderTabsBar();
        }
    }

    function showWelcome() {
    // Generate the name string using standard JavaScript logic
    const welcomeName = isUserLoggedIn ? `, <span class="welcome-name">${currentUserName}</span>` : '';

    document.getElementById('chat-window').innerHTML = `
    <div class="welcome-screen" id="welcome-screen">
        <div class="welcome-glow"></div>
        <div class="welcome-badge">⚡ FlazAI</div>
        <h2 class="welcome-title">How can I help you${welcomeName}?</h2>
        <p class="welcome-sub">Choose a model below or dive straight in.</p>
        <div class="quick-actions">
            <button onclick="quickPrompt('What features does FlazOfficial26 have?')"><i class="fa-solid fa-globe"></i> About this site</button>
            <button onclick="quickPrompt('I want to do a complain or suggest something.')"><i class="fa-solid fa-comment"></i> How to feedback?</button>
            <button onclick="quickPrompt('I want to join Discord server')"><i class="fa-brands fa-discord"></i> Join Discord server</button>
            <button onclick="quickPrompt('Tell me a joke')"><i class="fa-solid fa-face-grin-squint"></i> Tell me a joke</button>
            <button onclick="quickPrompt('Help me debug some code')"><i class="fa-solid fa-code"></i> Help with code</button>
        </div>
    </div>`;
}

    function quickPrompt(text) {
        document.getElementById('user-input').value = text;
        autoResize(document.getElementById('user-input'));
        updateCharCount();
        document.getElementById('send-btn').disabled = false;
        sendMessage();
    }

    // ═══════════════════════════════════════════════════════════════
    //  SEND MESSAGE
    // ═══════════════════════════════════════════════════════════════
    async function sendMessage() {
        if (isLoading) return;
        const input = document.getElementById('user-input');
        const message = input.value.trim();
        const model = document.getElementById('model-select').value;
        if (!message && !attachedImage) return;

        isLoading = true;
        document.getElementById('send-btn').disabled = true;
        input.value = '';
        autoResize(input);
        updateCharCount();

        // Remove welcome screen
        const welcome = document.getElementById('welcome-screen');
        if (welcome) welcome.remove();

        // Track message in current tab
        const currentTab = tabs.get(activeTabId);
        const imageToSend = attachedImage;
        currentTab.messages.push({ role: 'user', content: message, image: imageToSend });
        appendMessage('user', message, imageToSend);

        // Clear image
        if (attachedImage) removeImage();

        // Update tab title from first message
        if (currentTab.title === 'New Chat' && message) {
            currentTab.title = message.length > 28 ? message.slice(0, 28) + '…' : message;
            renderTabsBar();
        }

        // Typing indicator
        const typingId = showTyping();

        try {
            const convoId = currentTab.conversationId;
            const resp = await fetch('/flazai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, model, image: imageToSend, conversationId: convoId })
            });
            const data = await resp.json();

            removeTyping(typingId);

            currentTab.conversationId = data.conversationId;
            currentTab.messages.push({ role: 'ai', content: data.reply });
            appendMessage('ai', data.reply);

            // Refresh history
            loadHistory();

        } catch (err) {
            removeTyping(typingId);
            appendMessage('ai', '⚡ Network error. Please check your connection and try again.');
        }

        isLoading = false;
        document.getElementById('send-btn').disabled = false;
        input.focus();
    }

    // ═══════════════════════════════════════════════════════════════
    //  RENDER MESSAGES
    // ═══════════════════════════════════════════════════════════════
    function appendMessage(role, content, image = null, scroll = true) {
        const chatWindow = document.getElementById('chat-window');
        const isUser = role === 'user';

        const el = document.createElement('div');
        el.className = `message ${isUser ? 'user' : 'ai'}`;

        const now = new Date();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        let contentHtml = '';
        if (isUser) {
            contentHtml = `<div class="msg-text user-text">${escapeHtml(content)}</div>`;
        } else {
            contentHtml = `<div class="msg-text ai-text">${marked.parse(content || '')}</div>`;
        }

        if (role === 'assistant') {
        // Escaping content for the onclick attribute
        const safeContent = content.replace(/['"`]/g, '\\$&').replace(/\n/g, ' ');
        msgDiv.innerHTML += `
        <button class="speak-btn" onclick="speakResponse('${safeContent}', this)">
            <i class="fa-solid fa-volume-high"></i>
        </button>
        `;
        }

        const imageHtml = image
            ? `<img src="${image}" class="msg-image" alt="Attached" onclick="openImageFull(this.src)">`
            : '';

        el.innerHTML = `
            <div class="avatar ${isUser ? 'user-avatar' : 'ai-avatar'}">
                ${isUser ? '<i class="fa-solid fa-user"></i>' : 'AI'}
            </div>
            <div class="message-body">
                ${imageHtml}
                ${contentHtml}
                <div class="msg-meta">
                    <span class="msg-time">${timeStr}</span>
                    <button class="msg-copy-btn" onclick="copyMessage(this)" title="Copy">
                        <i class="fa-regular fa-copy"></i>
                    </button>
                    ${!isUser ? `<button class="msg-copy-btn" onclick="regenerate()" title="Regenerate">
                        <i class="fa-solid fa-rotate-right"></i>
                    </button>` : ''}
                </div>
            </div>`;

        chatWindow.appendChild(el);
        if (scroll) chatWindow.scrollTop = chatWindow.scrollHeight;

        // Re-run highlight for any code blocks
        el.querySelectorAll('pre code').forEach(block => hljs.highlightElement(block));

    }

    function showTyping() {
        const chatWindow = document.getElementById('chat-window');
        const id = 'typing_' + Date.now();
        const el = document.createElement('div');
        el.className = 'message ai';
        el.id = id;
        el.innerHTML = `
            <div class="avatar ai-avatar">AI</div>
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
        } catch (e) {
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
            const id = c._id;
            const title = c.firstMessage
                ? (c.firstMessage.length > 40 ? c.firstMessage.slice(0, 40) + '…' : c.firstMessage)
                : 'Conversation';
            const date = new Date(c.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });

            const item = document.createElement('div');
            item.className = 'history-item';
            item.dataset.id = id;
            item.innerHTML = `
                <div class="history-item-body" onclick="loadConversation('${id}', '${escapeHtml(title).replace(/'/g, "\\'")}')">
                    <span class="history-item-title">${escapeHtml(title)}</span>
                    <span class="history-item-date">${date}</span>
                </div>
                <button class="history-delete-btn" onclick="deleteConversation('${id}', event)" title="Delete">
                    <i class="fa-solid fa-trash-can"></i>
                </button>`;
            listEl.appendChild(item);
        });
    }

    function filterHistory(query) {
        const q = query.toLowerCase();
        const filtered = allConversations.filter(c =>
            (c.firstMessage || '').toLowerCase().includes(q)
        );
        renderHistoryList(filtered);
    }

    async function loadConversation(conversationId, title) {
        // Check if already open in a tab
        for (const [id, tab] of tabs) {
            if (tab.conversationId === conversationId) {
                switchTab(id);
                closeHistory();
                return;
            }
        }

        // Load messages from server
        try {
            const resp = await fetch(`/flazai/conversations/${conversationId}/messages`);
            const data = await resp.json();
            createTab(conversationId, title, data.messages || []);
            closeHistory();
        } catch (e) {
            alert('Failed to load conversation.');
        }
    }

    async function deleteConversation(conversationId, event) {
        event.stopPropagation();
        if (!confirm('Delete this conversation? This cannot be undone.')) return;

        try {
            await fetch(`/flazai/conversations/${conversationId}`, { method: 'DELETE' });

            // Close any matching tab
            for (const [id, tab] of tabs) {
                if (tab.conversationId === conversationId) closeTab(id);
            }

            // Refresh history
            await loadHistory();
        } catch (e) {
            alert('Failed to delete conversation.');
        }
    }

    function toggleHistory() {
        const drawer = document.getElementById('history-drawer');
        const overlay = document.getElementById('history-overlay');
        drawer.classList.toggle('open');
        overlay.classList.toggle('open');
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
            if (micBtn) {
                micBtn.title = 'Voice input not supported in this browser';
                micBtn.style.opacity = '0.4';
                micBtn.disabled = true;
            }
            return;
        }

        recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'zh-CN'; // Default to Chinese, can be changed dynamically if needed

        recognition.onstart = () => {
            isRecording = true;
            document.getElementById('mic-btn').classList.add('recording');
            document.getElementById('mic-icon').className = 'fa-solid fa-stop';
            document.getElementById('user-input').placeholder = '🎙 Listening…';
        };

        recognition.onresult = (e) => {
            const transcript = Array.from(e.results)
                .map(r => r[0].transcript)
                .join('');
            document.getElementById('user-input').value = transcript;
            autoResize(document.getElementById('user-input'));
            updateCharCount();
            document.getElementById('send-btn').disabled = transcript.trim().length === 0;
        };

        recognition.onend = () => {
            isRecording = false;
            document.getElementById('mic-btn').classList.remove('recording');
            document.getElementById('mic-icon').className = 'fa-solid fa-microphone';
            document.getElementById('user-input').placeholder = 'Message FlazAI… (Shift+Enter for new line)';
        };

        recognition.onerror = (e) => {
            console.warn('Speech error:', e.error);
            isRecording = false;
            document.getElementById('mic-btn').classList.remove('recording');
            document.getElementById('mic-icon').className = 'fa-solid fa-microphone';
            document.getElementById('user-input').placeholder = 'Message FlazAI… (Shift+Enter for new line)';
        };
    }

    function toggleMic() {
        if (!recognition) return;
        if (isRecording) {
            recognition.stop();
        } else {
            recognition.start();
        }
    }

    // ═══════════════════════════════════════════════════════════════
    //  FILE / IMAGE HANDLING
    // ═══════════════════════════════════════════════════════════════
    function handleFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            attachedImage = e.target.result;
            document.getElementById('image-preview').src = attachedImage;
            document.getElementById('image-preview-container').style.display = 'flex';
            document.getElementById('send-btn').disabled = false;
        };
        reader.readAsDataURL(file);
    }

    function removeImage() {
        attachedImage = null;
        document.getElementById('image-preview-container').style.display = 'none';
        document.getElementById('image-preview').src = '';
        document.getElementById('file-upload').value = '';
        const val = document.getElementById('user-input').value.trim();
        document.getElementById('send-btn').disabled = val.length === 0;
    }

    function openImageFull(src) {
        const overlay = document.createElement('div');
        overlay.className = 'image-full-overlay';
        overlay.innerHTML = `<img src="${src}" alt="Full size"><button onclick="this.parentElement.remove()"><i class="fa-solid fa-xmark"></i></button>`;
        overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    }

    // ═══════════════════════════════════════════════════════════════
    //  UTILITIES
    // ═══════════════════════════════════════════════════════════════
    function handleKey(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    }

    function autoResize(el) {
        el.style.height = 'auto';
        el.style.height = Math.min(el.scrollHeight, 160) + 'px';
    }

    function updateCharCount() {
        const len = document.getElementById('user-input').value.length;
        const el = document.getElementById('char-count');
        el.textContent = `${len} / 4000`;
        el.style.color = len > 3800 ? '#f87171' : len > 3500 ? '#fbbf24' : 'rgba(255,255,255,0.35)';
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

        // Find last user message
        const lastUser = [...tab.messages].reverse().find(m => m.role === 'user');
        if (!lastUser) return;

        // Remove last AI reply from state
        if (tab.messages[tab.messages.length - 1].role === 'ai') tab.messages.pop();

        // Re-render tab without last AI message
        switchTab(activeTabId);

        // Re-send
        const input = document.getElementById('user-input');
        input.value = lastUser.content;
        attachedImage = lastUser.image || null;
        sendMessage();
    }

    function clearChat() {
        if (!confirm('Clear this chat? This only removes messages from this tab.')) return;
        const tab = tabs.get(activeTabId);
        if (tab) {
            tab.messages = [];
            tab.title = 'New Chat';
        }
        switchTab(activeTabId);
        renderTabsBar();
    }

    function exportChat() {
        const tab = tabs.get(activeTabId);
        if (!tab || tab.messages.length === 0) {
            alert('Nothing to export in this chat.');
            return;
        }

        const model = document.getElementById('model-select').value;
        let txt = `FlazAI Chat Export\nModel: ${model}\nDate: ${new Date().toLocaleString()}\n${'─'.repeat(40)}\n\n`;
        tab.messages.forEach(m => {
            txt += `[${m.role === 'user' ? 'You' : 'FlazAI'}]\n${m.content}\n\n`;
        });

        const blob = new Blob([txt], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `flazai-chat-${Date.now()}.txt`;
        a.click();
    }

    function escapeHtml(str) {
        if (!str) return '';
        return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }

    // ═══════════════════════════════════════════════════════════════
    //  LIVE COUNTDOWN TIMER
    // ═══════════════════════════════════════════════════════════════
    setInterval(() => {
        document.querySelectorAll('.countdown-timer').forEach(el => {
            const resetTime = parseInt(el.getAttribute('data-reset'), 10);
            const now = Date.now();
            const diff = resetTime - now;

            if (diff <= 0) {
                el.innerHTML = '<i class="fa-solid fa-check"></i> Ready! You can send messages now.';
                el.style.color = "#4ade80"; // Green success color
                el.style.background = "rgba(74, 222, 128, 0.1)";
            } else {
                const hours = Math.floor(diff / (1000 * 60 * 60)).toString().padStart(2, '0');
                const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)).toString().padStart(2, '0');
                const secs = Math.floor((diff % (1000 * 60)) / 1000).toString().padStart(2, '0');
                el.innerHTML = `<i class="fa-regular fa-clock"></i> ⏳ ${hours}:${mins}:${secs}`;
            }
        });
    }, 1000);

// ═══════════════════════════════════════════════════════════════
//  TEXT-TO-SPEECH (TTS) ADD-ON
// ═══════════════════════════════════════════════════════════════
(function () {

    const style = document.createElement('style');

    style.textContent = `
        .msg-tts-btn {
            margin-left: 4px;
        }

        .msg-tts-btn.speaking i,
        .speak-btn.speaking i {
            color: #60a5fa !important;
            animation: ttsPulse 1.5s infinite;
        }

        @keyframes ttsPulse {
            0% { opacity: 1; }
            50% { opacity: 0.4; }
            100% { opacity: 1; }
        }
    `;

    document.head.appendChild(style);

    let currentUtterance = null;
    let currentButton = null;
    let flazVoices = [];

    function loadVoices() {
        flazVoices = window.speechSynthesis.getVoices();
    }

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

        // STOP BUTTON
        if (
            speech.speaking &&
            currentButton === btn
        ) {

            speech.cancel();

            resetButton(btn);

            currentUtterance = null;
            currentButton = null;

            return;
        }

        // STOP OLD SPEECH
        if (speech.speaking) {
            speech.cancel();

            resetButton(currentButton);
        }

        const utterance = new SpeechSynthesisUtterance(text);

        currentUtterance = utterance;
        currentButton = btn;

        const isChinese = /[\u4E00-\u9FFF]/.test(text);

        let selectedVoice = null;

        if (isChinese) {

            selectedVoice =
                flazVoices.find(v => v.lang === 'zh-CN') ||
                flazVoices.find(v => v.lang === 'zh-SG') ||
                flazVoices.find(v => v.lang === 'zh-TW') ||
                flazVoices.find(v => v.lang.includes('zh')) ||
                flazVoices.find(v => v.name.toLowerCase().includes('chinese')) ||
                flazVoices.find(v => v.name.includes('Google 普通话')) ||
                flazVoices.find(v => v.name.includes('Microsoft Huihui'));

            utterance.lang = 'zh-CN';

        } else {

            selectedVoice =
                flazVoices.find(v => v.lang === 'en-US') ||
                flazVoices.find(v => v.lang.startsWith('en'));

            utterance.lang = 'en-US';
        }

        if (selectedVoice) {
            utterance.voice = selectedVoice;
        }

        utterance.rate = 1;
        utterance.pitch = 1;

        utterance.onstart = () => {
            setSpeakingButton(btn);
        };

        utterance.onend = () => {

            resetButton(btn);

            if (currentUtterance === utterance) {
                currentUtterance = null;
                currentButton = null;
            }
        };

        utterance.onerror = () => {

            resetButton(btn);

            if (currentUtterance === utterance) {
                currentUtterance = null;
                currentButton = null;
            }
        };

        speech.speak(utterance);
    }

    function injectTTSButton(messageEl) {

        if (messageEl.querySelector('.msg-tts-btn')) return;

        const meta = messageEl.querySelector('.msg-meta');

        if (!meta) return;

        const btn = document.createElement('button');

        btn.className = 'msg-copy-btn msg-tts-btn';
        btn.title = 'Speak Aloud';

        btn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';

        btn.onclick = (e) => {

            e.stopPropagation();

            const msgTextEl = messageEl.querySelector('.msg-text');

            if (!msgTextEl) return;

            const text = msgTextEl.innerText || msgTextEl.textContent;

            speakResponse(text, btn);
        };

        const copyBtn = meta.querySelector('.fa-copy')?.parentElement;

        if (copyBtn) {
            meta.insertBefore(btn, copyBtn.nextSibling);
        } else {
            meta.appendChild(btn);
        }
    }

    function stopAllSpeech() {

        window.speechSynthesis.cancel();

        resetButton(currentButton);

        currentUtterance = null;
        currentButton = null;
    }

    const observer = new MutationObserver((mutations) => {

        for (const mutation of mutations) {

            for (const node of mutation.addedNodes) {

                if (
                    node.nodeType === 1 &&
                    node.classList.contains('message') &&
                    node.classList.contains('ai')
                ) {

                    if (node.id && node.id.startsWith('typing_')) continue;

                    setTimeout(() => injectTTSButton(node), 50);
                }
            }
        }
    });

    function init() {

        const chatWindow = document.getElementById('chat-window');

        if (!chatWindow) {
            setTimeout(init, 500);
            return;
        }

        observer.observe(chatWindow, {
            childList: true
        });

        chatWindow
            .querySelectorAll('.message.ai')
            .forEach(injectTTSButton);
    }

    window.addEventListener('beforeunload', stopAllSpeech);

    document.addEventListener('visibilitychange', () => {

        if (document.visibilityState === 'hidden') {
            stopAllSpeech();
        }
    });

    window.speakResponse = speakResponse;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();