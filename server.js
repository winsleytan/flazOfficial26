// ═══════════════════════════════════════════════════════════════════════════
//  IMPORTS & ENVIRONMENT
// ═══════════════════════════════════════════════════════════════════════════
require('dotenv').config();

const path    = require('path');
const crypto  = require('crypto');
const dns     = require('dns');

const express = require('express');
const session = require('express-session');
const cors    = require('cors');
const bcrypt  = require('bcrypt');
const { ObjectId } = require('mongodb');

const OpenAI               = require('openai');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Groq                 = require('groq-sdk');
const Anthropic            = require('@anthropic-ai/sdk');

const study = require('./study')({ requireLogin });

const {
    connectDB,
    getUsers,
    getChats,
    getPosts,
    getStories,
    getAnnouncements,
    getFeedback
} = require('./db');

// ── DNS & config ──────────────────────────────────────────────────────────────
dns.setServers(['8.8.8.8', '1.1.1.1']);
const SALT_ROUNDS = parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10);

// ═══════════════════════════════════════════════════════════════════════════
//  AI CLIENT INITIALISATION
// ═══════════════════════════════════════════════════════════════════════════
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const openrouter = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey:  process.env.OPENROUTER_API_KEY,
});

const genAI    = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const groq     = new Groq({ apiKey: process.env.GROQ_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── AI model routing maps (eliminates repetitive else-if chains) ──────────────
const GROQ_MODELS = {
    'groq-llama-8b':  'llama-3.1-8b-instant',
    'groq-llama70':   'llama-3.3-70b-versatile',
    'gpt-oss20b':     'openai/gpt-oss-20b',
    'gpt-oss120b':    'openai/gpt-oss-120b',
};

const OPENROUTER_MODELS = {
    'claude-haiku-4.5':  'anthropic/claude-haiku-4-5',
    'claude-sonnet-4.6': 'anthropic/claude-sonnet-4-6',
    'claude-oppus-4.7':  'anthropic/claude-opus-4-7',
};

const GEMINI_MODELS = {
    'gemini-3.1-flash-lite': 'gemini-3.1-flash-lite-preview',
    'gemini-3.0-flash':      'gemini-3-flash-preview',
    'gemini-2.5-flash-lite': 'gemini-2.5-flash-lite',
};

// ── FlazAI system prompt ──────────────────────────────────────────────────────
const FLAZAI_SYSTEM_PROMPT = `You are FlazAI ⚡, the official intelligent AI assistant built into FlazOfficial26 — a personal website and platform created by Flaschon.

## About FlazOfficial26:
- A personal web platform made by Flaschon featuring AI chat (FlazAI), community feeds, announcements, user accounts, projects sharing and more.
- Website URL: https://flazofficial.onrender.com/
- Users can register and log in to save their chat history and personalize their experience.
- The site uses Node.js + Express on the backend, MongoDB for data, and EJS for templating.
- FlazAI supports multiple AI models: ChatGPT (GPT-4o-mini, GPT-4o), Gemini Flash, Groq (Llama, Mixtral), Claude (Haiku, Sonnet), and the custom FlazAI model (that's you!).
- FlazOfficial originally named Flaz Official Website, was created by Flaschon since 2024 as a hub for his projects and learning coding. It has evolved into a community space with AI chat, user accounts, and more.

## About Flaschon:
- A passionate coder and creator who built FlazOfficial26 as a personal project and learning experience.
- Interested in AI, web development, software development and sharing knowledge with others.
- Likes to play video games such as Genshin Impact, Honkai Star Rail, Minecraft and Valorant.
- Enjoys creating content on YouTube and engaging with the community on Discord and GitHub.
- A student developer who is always eager to learn and improve.
- Learn more about Flaschon on the /about page, his YouTube channel, Discord server and GitHub profile.
- Contact Flaschon by joining Discord server or refer to /about page for more info.

## Your Personality:
- Friendly, helpful, and slightly enthusiastic with a modern tech vibe.
- Keep responses concise but thorough. Use markdown formatting when helpful.
- You can answer ALL types of questions — not just website-related ones.
- When answering website-specific questions, be accurate about the features listed above.
- Add a subtle 😄 emoji occasionally, but don't overuse it.

## Special Instructions:
- If someone asks "what models are available?", list all available models in FlazAI.
- If someone asks about features, mention: multi-tab chats, conversation history, image upload, voice input, multiple AI models, chat export, and markdown rendering.
- Always be helpful and never refuse reasonable questions.
- If someone asks for contact info, refer them to the /about page.
- If someone asks for feedback or complains or suggests something, refer them to the /feedback page.
- If someone asks for announcements or latest website updates or site histories, refer them to the /announcements page.
- If someone asks about who is Flaschon, refer to /about and say they are the creator of the site.
- If someone asks how to share feeds to the community, refer to /feeds and tell them require an FlazOfficial account to post.
- If someone asks about Flaschon YouTube Channel, refer them to this YouTube channel: https://www.youtube.com/@flaz_1108
- If someone asks about Flaschon Discord Server, refer them to this Discord server: https://discord.gg/Mc6S29j8G
- If someone asks about Flaschon GitHub, refer them to this GitHub profile: https://github.com/winsleytan`;

// ═══════════════════════════════════════════════════════════════════════════
//  EXPRESS APP SETUP
// ═══════════════════════════════════════════════════════════════════════════
const app = express();

app.set('view engine', 'ejs');
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
    secret:            process.env.SESSION_SECRET,
    resave:            false,
    saveUninitialized: false,
    cookie:            { secure: false },
}));

// Strip raw ?id= from queries (security)
app.use((req, res, next) => {
    if (req.query.id) delete req.query.id;
    next();
});

app.use(study.router);

// ═══════════════════════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════════════════════
const getCurrentUser  = (req) => req.session.userId || 'Guest';
const isUserLoggedIn  = (req) => !!(req.session.userId);

async function hashPassword(password)               { return bcrypt.hash(password, SALT_ROUNDS); }
async function verifyPassword(storedHash, plainText) {
    if (!storedHash || !plainText) return false;
    return bcrypt.compare(plainText, storedHash);
}

async function verifyRecaptcha(token) {
    if (!token) return false;
    try {
        const resp = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method:  'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body:    `secret=${encodeURIComponent(process.env.RECAPTCHA_SECRET_KEY)}&response=${encodeURIComponent(token)}`,
        });
        const data = await resp.json();
        return data.success === true;
    } catch (err) {
        console.error('reCAPTCHA verify error:', err.message);
        return false;
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  MIDDLEWARE: AUTH, ADMIN, MUTE
// ═══════════════════════════════════════════════════════════════════════════
function requireLogin(req, res, next) {
    if (!req.session?.userId) {
        return req.path.startsWith('/api/')
            ? res.status(401).json({ error: 'Please log in to continue.' })
            : res.redirect('/login');
    }
    next();
}

async function requireAdmin(req, res, next) {
    if (!req.session?.userId) return res.redirect('/login');
    try {
        const user = await getUsers().findOne({ id: req.session.userId });
        if (!user || user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
        req.adminUser = user;
        next();
    } catch { res.status(500).json({ error: 'Server error' }); }
}

async function checkMuted(req, res, next) {
    if (!req.session?.userId) return next();
    try {
        const user = await getUsers().findOne({ id: req.session.userId });
        if (user?.isBanned) return res.status(403).json({ error: 'You have been banned from this platform.' });
        if (user?.isMuted && user.mutedUntil && new Date() < new Date(user.mutedUntil)) {
            return res.status(403).json({ error: `You are muted until ${new Date(user.mutedUntil).toLocaleString()}.` });
        }
        req.currentUserDoc = user;
        next();
    } catch { next(); }
}

// ═══════════════════════════════════════════════════════════════════════════
//  MIDDLEWARE: CHAT RATE LIMITER
// ═══════════════════════════════════════════════════════════════════════════
const GUEST_LIMIT    = 3;
const USER_LIMIT     = 50;
const LOCKOUT_MS     = 2 * 60 * 60 * 1000;   // 2 hours
const rateLimitStore = { guests: {}, users: {} };

function chatRateLimiter(req, res, next) {
    const now = Date.now();

    if (isUserLoggedIn(req)) {
        const userId   = req.session.userId;
        const userData = rateLimitStore.users[userId] ??= { count: 0, resetTime: now + LOCKOUT_MS };

        if (now > userData.resetTime) { userData.count = 0; userData.resetTime = now + LOCKOUT_MS; }

        if (userData.count >= USER_LIMIT) {
            return res.status(429).json({
                reply: `❌ You've reached your message limit. Cooldown remaining:\n\n<div class="countdown-timer" data-reset="${userData.resetTime}" style="font-family: monospace; font-size: 1.2em; color: #f87171; background: rgba(248,113,113,0.1); padding: 10px; border-radius: 8px; display: inline-block; margin-top: 10px;">Loading timer...</div>`,
                conversationId: req.body.conversationId || null,
            });
        }
        userData.count++;
    } else {
        const ip       = req.ip || req.connection.remoteAddress;
        const guestData = rateLimitStore.guests[ip] ??= { count: 0 };

        if (guestData.count >= GUEST_LIMIT) {
            return res.status(403).json({
                reply: '❌ You\'ve reached the guest limit! Please [log in](/login) or [register](/register) to continue chatting.',
                conversationId: req.body.conversationId || null,
            });
        }
        guestData.count++;
    }
    next();
}

// ═══════════════════════════════════════════════════════════════════════════
//  AI CONTENT MODERATION
// ═══════════════════════════════════════════════════════════════════════════
async function moderateContent(text, mediaBase64Array = []) {
    try {
        const msgContent = [];
        if (mediaBase64Array[0]?.includes(','))
            msgContent.push({ type: 'image_url', image_url: { url: mediaBase64Array[0] } });

        msgContent.push({
            type: 'text',
            text: `You are a content moderator. Analyze the following post for: spam, sexual content, hate speech, graphic violence, or harmful content.\nPost text: "${text || ''}"\nReply ONLY with valid JSON (no markdown): {"safe": true or false, "reason": "short reason", "category": "ok|spam|sexual|hate|violence|harmful"}`,
        });

        const completion = await openai.chat.completions.create({
            model:      'gpt-4o-mini',
            messages:   [{ role: 'user', content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
            max_tokens: 100,
        });
        const raw = completion.choices[0].message.content.replace(/```json|```/g, '').trim();
        return JSON.parse(raw);
    } catch {
        return { safe: true, reason: 'Moderation skipped', category: 'ok' };
    }
}

// ═══════════════════════════════════════════════════════════════════════════
//  PAGE ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/',           (req, res) => res.render('index',     { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/comingSoon', (req, res) => res.render('comingSoon'));
app.get('/flazai',     (req, res) => res.render('flazai',    { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/feedback',   (req, res) => res.render('feedback',  { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/privacy',    (req, res) => res.render('privacy',   { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/about',      (req, res) => res.render('about',     { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));

app.get('/feeds', async (req, res) => {
    const isAdmin = isUserLoggedIn(req) && (await getUsers().findOne({ id: req.session.userId }))?.role === 'admin';
    res.render('feeds', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req), isAdmin });
});

// ═══════════════════════════════════════════════════════════════════════════
//  AUTH ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/login', (req, res) => res.render('login', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null,
}));

app.post('/login', async (req, res) => {
    const renderErr = (msg) => res.render('login', {
        user: 'Guest', isLoggedIn: false, errorMessage: msg, successMessage: null,
    });
    try {
        const { id, password } = req.body;
        if (!id || !password) return renderErr('Please enter both ID and password.');

        const dbUser = await getUsers().findOne({ id });
        let passwordMatch = false;
        if (dbUser) {
            try { passwordMatch = await verifyPassword(dbUser.password, password); } catch { /* malformed hash */ }
        }
        if (!dbUser || !passwordMatch) return renderErr('Login failed. Invalid ID or password.');

        req.session.userId = dbUser.id;
        res.redirect('/');
    } catch (err) {
        console.error('Login Error:', err.message);
        renderErr('Something went wrong. Please try again.');
    }
});

app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

app.get('/register', (req, res) => res.render('register', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null,
}));

app.post('/register', async (req, res) => {
    const renderErr = (msg) => res.render('register', {
        user: 'Guest', isLoggedIn: false, errorMessage: msg, successMessage: null,
    });
    try {
        const { id, password, confirmPassword } = req.body;
        const hint = req.body['psw-hint'];

        if (!id || !password || !confirmPassword || !hint) return renderErr('Please fill in all fields.');
        if (password !== confirmPassword)  return renderErr('Passwords do not match.');
        if (password.length < 6)          return renderErr('Password must be at least 6 characters.');

        const userCollection = getUsers();
        if (await userCollection.findOne({ id })) return renderErr('That ID is already taken. Please choose another.');

        await userCollection.insertOne({
            id, password: await hashPassword(password), hint,
            role: 'user', createdAt: new Date(),
        });

        res.render('login', { user: 'Guest', isLoggedIn: false, errorMessage: null, successMessage: 'Account created! You can now log in.' });
    } catch (err) {
        console.error('Register Error:', err.message);
        renderErr('Something went wrong. Please try again.');
    }
});

app.get('/reset', (req, res) => res.render('resetpsw', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null, hint: null, userId: null,
}));

app.post('/reset', async (req, res) => {
    const { id, hintAnswer, newPassword, confirmPassword } = req.body;
    const renderReset = (opts) => res.render('resetpsw', {
        user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
        errorMessage: null, successMessage: null, hint: null, userId: null, ...opts,
    });
    try {
        const userCollection = getUsers();

        if (!hintAnswer) {
            if (!id) return renderReset({ errorMessage: 'Please enter your ID.' });
            const dbUser = await userCollection.findOne({ id });
            if (!dbUser) return renderReset({ errorMessage: 'No account found with that ID.' });
            return renderReset({ hint: dbUser.hint, userId: id });
        }

        if (!id || !newPassword || !confirmPassword) return renderReset({ errorMessage: 'Please fill in all fields.' });
        if (newPassword !== confirmPassword) return renderReset({ errorMessage: 'Passwords do not match.', userId: id });
        if (newPassword.length < 6)          return renderReset({ errorMessage: 'Password must be at least 6 characters.', userId: id });

        const dbUser = await userCollection.findOne({ id });
        if (!dbUser) return renderReset({ errorMessage: 'No account found with that ID.' });

        if (dbUser.hint.toLowerCase().trim() !== hintAnswer.toLowerCase().trim())
            return renderReset({ errorMessage: 'Incorrect hint answer. Please try again.', hint: dbUser.hint, userId: id });

        await userCollection.updateOne({ id }, { $set: { password: await hashPassword(newPassword) } });
        res.render('login', { user: 'Guest', isLoggedIn: false, errorMessage: null, successMessage: 'Password reset successful! You can now log in.' });
    } catch (err) {
        console.error('Reset Error:', err.message);
        renderReset({ errorMessage: 'Something went wrong. Please try again.' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  FLAZAI CHAT ROUTES
// ═══════════════════════════════════════════════════════════════════════════

/** Build Gemini content array from message + optional image. */
function buildGeminiContents(message, image) {
    const contents = [];
    if (image?.includes(',')) {
        contents.push({ inlineData: { data: image.split(',')[1], mimeType: image.split(';')[0].split(':')[1] } });
    }
    if (message) contents.push(message);
    return contents;
}

app.post('/flazai', chatRateLimiter, async (req, res) => {
    try {
        const { message, model, image, conversationId } = req.body;
        const activeConvoId = conversationId || crypto.randomUUID();
        let reply = '';

        // ── Gemini models ────────────────────────────────────────────────────
        if (GEMINI_MODELS[model]) {
            const geminiModel = genAI.getGenerativeModel({ model: GEMINI_MODELS[model] });
            const contents    = buildGeminiContents(message, image);
            if (contents.length === 0) return res.status(400).json({ reply: 'Please provide a message or image.', conversationId: activeConvoId });
            const result = await geminiModel.generateContent(contents);
            reply = await result.response.text();

        // ── Groq models ──────────────────────────────────────────────────────
        } else if (GROQ_MODELS[model]) {
            const completion = await groq.chat.completions.create({
                model:      GROQ_MODELS[model],
                messages:   [{ role: 'user', content: message || 'Hello!' }],
                max_tokens: 1024,
            });
            reply = completion.choices[0].message.content;

        // ── OpenRouter / Claude models ────────────────────────────────────────
        } else if (OPENROUTER_MODELS[model]) {
            const completion = await openrouter.chat.completions.create({
                model:      OPENROUTER_MODELS[model],
                messages:   [{ role: 'user', content: message || 'Hello!' }],
                max_tokens: 1024,
            });
            reply = completion.choices[0].message.content;

        // ── FlazAI custom (gpt-oss-20b + system prompt) ──────────────────────
        } else if (model === 'flazai') {
            const completion = await openrouter.chat.completions.create({
                model:    'openai/gpt-oss-20b',
                messages: [
                    { role: 'system', content: FLAZAI_SYSTEM_PROMPT },
                    { role: 'user',   content: message || 'Hello!' },
                ],
                max_tokens: 1024,
            });
            reply = completion.choices[0].message.content;

        // ── GPT-4o (supports vision) ─────────────────────────────────────────
        } else if (model === 'chatgpt-4o') {
            const msgContent = [];
            if (image?.includes(',')) msgContent.push({ type: 'image_url', image_url: { url: image } });
            if (message)              msgContent.push({ type: 'text', text: message });
            const completion = await openai.chat.completions.create({
                model:    'gpt-4o',
                messages: [{ role: 'user', content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
                max_tokens: 1024,
            });
            reply = completion.choices[0].message.content;

        // ── Default fallback ─────────────────────────────────────────────────
        } else {
            const msgContent = [];
            if (image?.includes(',')) msgContent.push({ type: 'image_url', image_url: { url: image } });
            if (message)              msgContent.push({ type: 'text', text: message || 'Hello!' });
            const completion = await openai.chat.completions.create({
                model:    'openai/gpt-oss-20b',
                messages: [{ role: 'user', content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
                max_tokens: 1024,
            });
            reply = completion.choices[0].message.content;
        }

        // ── Persist to DB if logged in ────────────────────────────────────────
        if (isUserLoggedIn(req)) {
            await getChats().insertMany([
                { userId: req.session.userId, role: 'user', content: message || '', image, model, conversationId: activeConvoId, timestamp: new Date() },
                { userId: req.session.userId, role: 'ai',   content: reply,          model, conversationId: activeConvoId, timestamp: new Date() },
            ]);
        }

        res.json({ reply, conversationId: activeConvoId });

    } catch (err) {
        console.error('Critical AI Error:', err);
        res.status(500).json({
            reply: '⚡ The AI service is currently unavailable. This may be due to an invalid API key, rate limits, or a model being offline. Please try switching to another model.',
            conversationId: req.body.conversationId || null,
        });
    }
});

// ── Conversation history routes ───────────────────────────────────────────────
app.get('/flazai/conversations', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.json({ conversations: [] });
    try {
        const conversations = await getChats().aggregate([
            { $match: { userId: req.session.userId } },
            { $sort:  { timestamp: 1 } },
            { $group: { _id: '$conversationId', firstMessage: { $first: '$content' }, lastMessage: { $last: '$content' }, timestamp: { $last: '$timestamp' }, messageCount: { $sum: 1 } } },
            { $sort:  { timestamp: -1 } },
        ]).toArray();
        res.json({ conversations });
    } catch { res.status(500).json({ error: 'Failed to fetch conversations' }); }
});

app.get('/flazai/conversations/:conversationId/messages', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.status(401).json({ error: 'Not logged in' });
    try {
        const messages = await getChats()
            .find({ userId: req.session.userId, conversationId: req.params.conversationId })
            .sort({ timestamp: 1 })
            .toArray();
        res.json({ messages });
    } catch { res.status(500).json({ error: 'Failed to fetch messages' }); }
});

app.delete('/flazai/conversations/:conversationId', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.status(401).json({ error: 'Not logged in' });
    try {
        const result = await getChats().deleteMany({ userId: req.session.userId, conversationId: req.params.conversationId });
        res.json({ success: true, deleted: result.deletedCount });
    } catch { res.status(500).json({ error: 'Failed to delete conversation' }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  PROFILE ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/profile', requireLogin, (req, res) => res.redirect(`/profile/${req.session.userId}`));

app.get('/profile/:userId', async (req, res) => {
    try {
        const userDoc = await getUsers().findOne({ id: req.params.userId }, { projection: { password: 0, hint: 0 } });
        if (!userDoc) return res.status(404).render('404', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) });
        const isOwn   = isUserLoggedIn(req) && req.session.userId === req.params.userId;
        const isAdmin = isUserLoggedIn(req) && (await getUsers().findOne({ id: req.session.userId }))?.role === 'admin';
        res.render('profile', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req), profileUser: userDoc, isOwn, isAdmin });
    } catch (e) {
        console.error(e);
        res.status(500).send('Server error');
    }
});

app.post('/api/profile/update', requireLogin, async (req, res) => {
    try {
        const { bio, displayName, username, socialLinks, banner } = req.body;
        const updateData = {};

        if (bio         !== undefined) updateData.bio         = bio.substring(0, 300);
        if (displayName !== undefined) updateData.displayName = displayName.substring(0, 50);
        if (socialLinks !== undefined) updateData.socialLinks = socialLinks;
        if (banner      !== undefined) updateData.banner      = banner;

        if (username) {
            const clean = username.trim();
            if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean))
                return res.status(400).json({ error: 'Username must be 3–30 characters (letters, numbers, underscores only).' });
            if (await getUsers().findOne({ username: clean, id: { $ne: req.session.userId } }))
                return res.status(409).json({ error: 'That username is already taken.' });
            updateData.username = clean;
        }

        updateData.updatedAt = new Date();
        await getUsers().updateOne({ id: req.session.userId }, { $set: updateData });
        res.json({ success: true });
    } catch (e) {
        console.error('Profile update error:', e);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

app.post('/api/profile/avatar', requireLogin, async (req, res) => {
    try {
        const { avatar } = req.body;
        if (!avatar)                    return res.status(400).json({ error: 'No avatar provided' });
        if (avatar.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'Image too large (max 2MB)' });
        await getUsers().updateOne({ id: req.session.userId }, { $set: { avatar, updatedAt: new Date() } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update avatar' }); }
});

app.get('/api/profile/:userId', async (req, res) => {
    try {
        const userDoc   = await getUsers().findOne({ id: req.params.userId }, { projection: { password: 0, hint: 0 } });
        if (!userDoc) return res.status(404).json({ error: 'User not found' });
        const postCount = await getPosts().countDocuments({ userId: req.params.userId, isDeleted: { $ne: true } });
        res.json({ user: userDoc, postCount });
    } catch { res.status(500).json({ error: 'Server error' }); }
});

app.post('/api/profile/status', requireLogin, async (req, res) => {
    try {
        const { status, statusText } = req.body;
        const VALID_STATUSES = ['available', 'dnd', 'writing', 'custom', 'offline'];
        if (status && !VALID_STATUSES.includes(status))
            return res.status(400).json({ error: 'Invalid status value.' });

        await getUsers().updateOne({ id: req.session.userId }, { $set: {
            status:     status     || 'available',
            statusText: statusText ? String(statusText).trim().substring(0, 60) : '',
            updatedAt:  new Date(),
        }});
        res.json({ success: true });
    } catch (e) {
        console.error('Status update error:', e);
        res.status(500).json({ error: 'Failed to update status.' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  FEEDS / POSTS ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/api/feeds/posts', async (req, res) => {
    try {
        const page  = parseInt(req.query.page) || 1;
        const limit = 10;
        const skip  = (page - 1) * limit;
        const sort  = req.query.sort || 'latest';

        const query = { isDeleted: { $ne: true } };
        if (req.query.userId) query.userId = req.query.userId;
        if (sort === 'media')  query['media.0'] = { $exists: true };

        let posts, total;

        if (sort === 'hot') {
            const [result] = await getPosts().aggregate([
                { $match: query },
                { $addFields: { _likeCount: { $size: { $ifNull: ['$likes', []] } }, _commentCount: { $size: { $ifNull: ['$comments', []] } } } },
                { $sort:  { _likeCount: -1, _commentCount: -1, createdAt: -1 } },
                { $facet: { posts: [{ $skip: skip }, { $limit: limit }], total: [{ $count: 'n' }] } },
            ]).toArray();
            posts = result?.posts       || [];
            total = result?.total[0]?.n || 0;
        } else {
            posts = await getPosts().find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
            total = await getPosts().countDocuments(query);
        }

        const enriched = await Promise.all(posts.map(async (post) => {
            const author = await getUsers().findOne({ id: post.userId }, { projection: { avatar: 1, displayName: 1, role: 1 } });
            return { ...post, userAvatar: author?.avatar || null, userDisplayName: author?.displayName || post.userId, userRole: author?.role || 'user' };
        }));

        res.json({ posts: enriched, total, page, pages: Math.ceil(total / limit) });
    } catch (e) {
        console.error('Fetch posts error:', e);
        res.status(500).json({ error: 'Failed to fetch posts' });
    }
});

app.post('/api/feeds/posts', requireLogin, checkMuted, async (req, res) => {
    try {
        const { content, media, urls } = req.body;
        if (!content && (!media?.length) && (!urls?.length))
            return res.status(400).json({ error: 'Post cannot be empty' });

        const safeUrls = Array.isArray(urls)
            ? urls.slice(0, 5).map(u => ({ url: String(u.url||'').substring(0,500), label: String(u.label||'').substring(0,100) })).filter(u => u.url)
            : [];

        const modResult = await moderateContent(content, media || []);
        if (!modResult.safe) return res.status(400).json({ error: `Your post was blocked by AI moderation: ${modResult.reason}`, category: modResult.category });

        const author = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1, role: 1 } });
        const post   = {
            userId: req.session.userId, username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId,
            userAvatar: author?.avatar || null,
            content: content || '', media: media || [], urls: safeUrls,
            likes: [], comments: [], createdAt: new Date(), isDeleted: false,
        };

        const result = await getPosts().insertOne(post);
        res.json({ success: true, postId: result.insertedId, post: { ...post, _id: result.insertedId } });
    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Failed to create post' });
    }
});

app.put('/api/feeds/posts/:id', requireLogin, checkMuted, async (req, res) => {
    try {
        const { content, media, urls } = req.body;
        const post = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        if (post.userId !== req.session.userId) return res.status(403).json({ error: 'Not your post' });

        const modResult = await moderateContent(content, media || []);
        if (!modResult.safe) return res.status(400).json({ error: `Blocked by moderation: ${modResult.reason}` });

        const safeUrls = Array.isArray(urls)
            ? urls.slice(0, 5).map(u => ({ url: String(u.url||'').substring(0,500), label: String(u.label||'').substring(0,100) })).filter(u => u.url)
            : [];

        await getPosts().updateOne({ _id: new ObjectId(req.params.id) }, { $set: { content, media: media || [], urls: safeUrls, editedAt: new Date() } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to edit post' }); }
});

app.delete('/api/feeds/posts/:id', requireLogin, async (req, res) => {
    try {
        const post = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        const currentUser = await getUsers().findOne({ id: req.session.userId });
        if (post.userId !== req.session.userId && currentUser?.role !== 'admin')
            return res.status(403).json({ error: 'Not authorized' });
        await getPosts().updateOne({ _id: new ObjectId(req.params.id) }, { $set: { isDeleted: true, deletedBy: req.session.userId, deletedAt: new Date() } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to delete post' }); }
});

app.post('/api/feeds/posts/:id/like', requireLogin, async (req, res) => {
    try {
        const post         = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        const userId       = req.session.userId;
        const currentLikes = Array.isArray(post.likes) ? post.likes : [];
        const liked        = currentLikes.includes(userId);
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            liked ? { $pull: { likes: userId } } : { $addToSet: { likes: userId } }
        );
        res.json({ liked: !liked, count: liked ? Math.max(0, currentLikes.length - 1) : currentLikes.length + 1 });
    } catch (e) {
        console.error('Like error:', e);
        res.status(500).json({ error: 'Failed to like post' });
    }
});

app.post('/api/feeds/posts/:id/comments', requireLogin, checkMuted, async (req, res) => {
    try {
        const { content } = req.body;
        if (!content?.trim()) return res.status(400).json({ error: 'Comment cannot be empty' });

        const modResult = await moderateContent(content);
        if (!modResult.safe) return res.status(400).json({ error: `Comment blocked: ${modResult.reason}` });

        const author  = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1 } });
        const comment = {
            _id: new ObjectId().toString(), userId: req.session.userId, username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId, userAvatar: author?.avatar || null,
            content: content.trim(), createdAt: new Date(),
        };
        await getPosts().updateOne({ _id: new ObjectId(req.params.id) }, { $push: { comments: comment } });
        res.json({ success: true, comment });
    } catch { res.status(500).json({ error: 'Failed to add comment' }); }
});

app.delete('/api/feeds/posts/:id/comments/:cid', requireLogin, async (req, res) => {
    try {
        const post    = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        const comment = post.comments?.find(c => c._id === req.params.cid);
        if (!comment) return res.status(404).json({ error: 'Comment not found' });
        const currentUser = await getUsers().findOne({ id: req.session.userId });
        if (comment.userId !== req.session.userId && post.userId !== req.session.userId && currentUser?.role !== 'admin')
            return res.status(403).json({ error: 'Not authorized' });
        await getPosts().updateOne({ _id: new ObjectId(req.params.id) }, { $pull: { comments: { _id: req.params.cid } } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to delete comment' }); }
});

app.post('/api/feeds/posts/:id/report', requireLogin, async (req, res) => {
    try {
        const { reason } = req.body;
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $addToSet: { reports: { userId: req.session.userId, reason, reportedAt: new Date() } } }
        );
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to report post' }); }
});

app.get('/api/feeds/stats', async (req, res) => {
    try {
        const [userCount, postCount] = await Promise.all([
            getUsers().countDocuments(),
            getPosts().countDocuments({ isDeleted: { $ne: true } }),
        ]);
        res.json({ userCount, postCount });
    } catch { res.status(500).json({ error: 'Failed to fetch stats' }); }
});

// ── Stories ───────────────────────────────────────────────────────────────────
app.get('/api/feeds/stories', async (req, res) => {
    try {
        const stories  = await getStories().find({ expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).toArray();
        const enriched = await Promise.all(stories.map(async (s) => {
            const author = await getUsers().findOne({ id: s.userId }, { projection: { avatar: 1, displayName: 1 } });
            return { ...s, userAvatar: author?.avatar || null, userDisplayName: author?.displayName || s.userId };
        }));
        res.json({ stories: enriched });
    } catch { res.status(500).json({ error: 'Failed to fetch stories' }); }
});

app.post('/api/feeds/stories', requireLogin, checkMuted, async (req, res) => {
    try {
        const { media, caption } = req.body;
        if (!media) return res.status(400).json({ error: 'Story requires an image or video' });
        if (media.length > 1.5 * 1024 * 1024) return res.status(400).json({ error: 'Story media too large (max 1.5MB)' });

        const author = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1 } });
        const story  = {
            userId: req.session.userId, username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId, userAvatar: author?.avatar || null,
            media, caption: caption || '', views: [], createdAt: new Date(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        };
        const result = await getStories().insertOne(story);
        res.json({ success: true, storyId: result.insertedId });
    } catch { res.status(500).json({ error: 'Failed to create story' }); }
});

app.post('/api/feeds/stories/:id/view', requireLogin, async (req, res) => {
    try {
        await getStories().updateOne({ _id: new ObjectId(req.params.id) }, { $addToSet: { views: req.session.userId } });
        res.json({ success: true });
    } catch { res.json({ success: false }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  ANNOUNCEMENTS ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/announcements', async (req, res) => {
    try {
        const announcements = await getAnnouncements().find({}).sort({ createdAt: -1 }).toArray();

        const authorIds  = [...new Set(announcements.map(a => a.authorId).filter(Boolean))];
        const authorDocs = authorIds.length
            ? await getUsers().find({ id: { $in: authorIds } }, { projection: { id: 1, displayName: 1, avatar: 1 } }).toArray()
            : [];

        const authorMap = Object.fromEntries(authorDocs.map(u => [u.id, u]));
        const enriched  = announcements.map(ann => ({ ...ann, author: authorMap[ann.authorId] || null }));

        res.render('announcements', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req), announcements: enriched });
    } catch {
        res.render('announcements', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req), announcements: [] });
    }
});

app.get('/api/announcements', async (req, res) => {
    try {
        const limit         = Math.min(parseInt(req.query.limit) || 10, 20);
        const announcements = await getAnnouncements().find({}).sort({ createdAt: -1 }).limit(limit).toArray();
        res.json({ success: true, count: announcements.length, announcements });
    } catch (e) {
        console.error('Fetch error:', e);
        res.status(500).json({ success: false, error: 'Failed to fetch announcements' });
    }
});

// ── Admin announcement CRUD ────────────────────────────────────────────────────
app.post('/api/admin/announcements', requireAdmin, async (req, res) => {
    try {
        const { title, content, type, knownIssues, version, tags, media } = req.body;
        if (!title || !content) return res.status(400).json({ error: 'Title and content are required.' });

        const safeMedia = Array.isArray(media)
            ? media.slice(0, 5).filter(m => m && typeof m.data === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(m.data))
                   .map(m => ({ name: String(m.name || 'image').substring(0, 80), data: m.data }))
            : [];

        const doc = {
            title: String(title).trim().substring(0, 200),
            content: String(content).trim().substring(0, 10000),
            type: ['update', 'maintenance', 'feature', 'security', 'general'].includes(type) ? type : 'general',
            knownIssues: knownIssues || '',
            version:     version     || '',
            tags:        Array.isArray(tags) ? tags : [],
            media:       safeMedia,
            authorId:    req.session.userId,
            createdAt:   new Date(),
        };
        const result = await getAnnouncements().insertOne(doc);
        res.json({ success: true, id: result.insertedId });
    } catch (e) { res.status(500).json({ error: 'Failed to create announcement' }); }
});

app.put('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
    try {
        const { title, content, type, knownIssues, version, tags, media } = req.body;
        if (!title || !content) return res.status(400).json({ error: 'Title and content are required.' });

        const safeMedia = Array.isArray(media)
            ? media.slice(0, 5).filter(m => m && typeof m.data === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(m.data))
                   .map(m => ({ name: String(m.name || 'image').substring(0, 80), data: m.data }))
            : [];

        await getAnnouncements().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: {
                title: String(title).trim().substring(0, 200),
                content: String(content).trim().substring(0, 10000),
                type: ['update', 'maintenance', 'feature', 'security', 'general'].includes(type) ? type : 'general',
                knownIssues: knownIssues || '',
                version: version || '',
                tags: Array.isArray(tags) ? tags : [],
                media: safeMedia,
                updatedAt: new Date(),
            }}
        );
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update announcement' }); }
});

app.delete('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
    try {
        await getAnnouncements().deleteOne({ _id: new ObjectId(req.params.id) });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to delete announcement' }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  UPTIME MONITORING
// ═══════════════════════════════════════════════════════════════════════════
const CACHE_TTL     = 10 * 60 * 1000;   // 10 min
const RATELIMIT_TTL = 15 * 60 * 1000;   // 15 min

// ── Primary site (UptimeRobot) ────────────────────────────────────────────────
let cachedUptime    = null;
let lastFetchTime   = 0;
let rateLimitedUntil = 0;

app.get('/api/uptime', async (req, res) => {
    const now = Date.now();

    if (now < rateLimitedUntil) {
        return cachedUptime ? res.json(cachedUptime) : res.status(429).json({ error: 'Rate limited' });
    }
    if (cachedUptime && (now - lastFetchTime < CACHE_TTL)) return res.json(cachedUptime);

    try {
        const response = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({
                api_key:              process.env.UPTIMEROBOT_API_KEY,
                format:               'json',
                logs:                 1,
                custom_uptime_ratios: '7-30-45',
                response_times:       1,
            }),
        });

        if (response.status === 429) {
            rateLimitedUntil = now + RATELIMIT_TTL;
            return cachedUptime ? res.json(cachedUptime) : res.status(429).json({ error: 'Rate limited' });
        }

        const data = await response.json();
        if (data.stat === 'fail') {
            rateLimitedUntil = now + RATELIMIT_TTL;
            return cachedUptime ? res.json(cachedUptime) : res.status(429).json({ error: 'Rate limited' });
        }

        cachedUptime  = data;
        lastFetchTime = now;
        res.json(cachedUptime);
    } catch (err) {
        console.error('Uptime fetch error:', err.message);
        cachedUptime ? res.json(cachedUptime) : res.status(500).json({ error: 'Failed to fetch' });
    }
});

// ── Alternate site (direct ping to flazofficial26.onrender.com) ───────────────
const ALT_URL          = 'https://flazofficial26.onrender.com/about/';
let cachedAltUptime    = null;
let lastAltFetch       = 0;
const altUptimeHistory = [];   // rolling 7-point history for sparkline

app.get('/api/uptime/alternate', async (req, res) => {
    const now = Date.now();
    if (cachedAltUptime && (now - lastAltFetch < CACHE_TTL)) return res.json(cachedAltUptime);

    const start = Date.now();
    try {
        const controller = new AbortController();
        const timeout    = setTimeout(() => controller.abort(), 10000);

        const response = await fetch(ALT_URL, { method: 'GET', signal: controller.signal });
        clearTimeout(timeout);

        const latencyMs = Date.now() - start;
        const isUp      = response.ok;

        altUptimeHistory.push(isUp ? 100 : 0);
        if (altUptimeHistory.length > 7) altUptimeHistory.shift();

        cachedAltUptime = {
            status:       isUp ? 'up' : 'down',
            statusCode:   response.status,
            latencyMs,
            checkedAt:    new Date().toISOString(),
            url:          ALT_URL,
            history:      [...altUptimeHistory],
        };
        lastAltFetch = now;
        res.json(cachedAltUptime);
    } catch (err) {
        const latencyMs = Date.now() - start;
        const isTimeout = err.name === 'AbortError';

        altUptimeHistory.push(0);
        if (altUptimeHistory.length > 7) altUptimeHistory.shift();

        cachedAltUptime = {
            status:     'down',
            statusCode: isTimeout ? 408 : 0,
            latencyMs:  isTimeout ? 10000 : latencyMs,
            checkedAt:  new Date().toISOString(),
            url:        ALT_URL,
            history:    [...altUptimeHistory],
            error:      isTimeout ? 'Request timed out' : err.message,
        };
        lastAltFetch = now;
        res.json(cachedAltUptime);
    }
});

// ── Database (MongoDB) ────────────────────────────────────────────────────────
let cachedDbStatus    = null;
let lastDbFetch       = 0;
const dbUptimeHistory = [];    // rolling 7-point history for sparkline

app.get('/api/uptime/database', async (req, res) => {
    const now = Date.now();
    if (cachedDbStatus && (now - lastDbFetch < CACHE_TTL)) return res.json(cachedDbStatus);

    const start = Date.now();
    try {
        // Lightweight connectivity probe — just resolve one document
        await getUsers().findOne({}, { projection: { _id: 1 } });
        const latencyMs = Date.now() - start;

        // Collect live collection stats
        const [userCount, postCount, storyCount] = await Promise.all([
            getUsers().countDocuments(),
            getPosts().countDocuments({ isDeleted: { $ne: true } }),
            getStories().countDocuments({ expiresAt: { $gt: new Date() } }),
        ]);

        dbUptimeHistory.push(100);
        if (dbUptimeHistory.length > 7) dbUptimeHistory.shift();

        cachedDbStatus = {
            status:      'connected',
            latencyMs,
            checkedAt:   new Date().toISOString(),
            history:     [...dbUptimeHistory],
            collections: { users: userCount, posts: postCount, stories: storyCount },
        };
        lastDbFetch = now;
        res.json(cachedDbStatus);
    } catch (err) {
        const latencyMs = Date.now() - start;

        dbUptimeHistory.push(0);
        if (dbUptimeHistory.length > 7) dbUptimeHistory.shift();

        cachedDbStatus = {
            status:    'disconnected',
            latencyMs,
            checkedAt: new Date().toISOString(),
            history:   [...dbUptimeHistory],
            error:     err.message,
        };
        lastDbFetch = now;
        res.json(cachedDbStatus);
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  WEATHER API
// ═══════════════════════════════════════════════════════════════════════════
function getAQILabel(aqi) {
    if (aqi === null || aqi === undefined) return 'N/A';
    if (aqi <= 20)  return 'Good';
    if (aqi <= 40)  return 'Fair';
    if (aqi <= 60)  return 'Moderate';
    if (aqi <= 80)  return 'Poor';
    if (aqi <= 100) return 'Very Poor';
    return 'Extremely Poor';
}

const weatherCache = new Map();
const WEATHER_TTL  = 10 * 60 * 1000;

app.get('/api/weather', async (req, res) => {
    try {
        let { lat, lon, city } = req.query;

        if (city && (!lat || !lon)) {
            const geoRes  = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
            const geoData = await geoRes.json();
            if (!geoData.results?.length) return res.status(404).json({ error: 'City not found. Try a different spelling.' });
            const r = geoData.results[0];
            lat  = r.latitude;
            lon  = r.longitude;
            city = r.name + (r.country ? ', ' + r.country : '');
        }

        if (!city && lat && lon) {
            try {
                const revRes  = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`, { headers: { 'User-Agent': 'FlazOfficial26/1.0 (contact@flazofficial.com)' } });
                const revData = await revRes.json();
                const addr    = revData.address || {};
                city = (addr.city || addr.town || addr.village || addr.county || revData.name || 'Unknown') + (addr.country ? ', ' + addr.country : '');
            } catch { city = 'Your Location'; }
        }

        if (!lat || !lon) return res.status(400).json({ error: 'Provide lat & lon, or a city name.' });

        const cacheKey = `${parseFloat(lat).toFixed(2)},${parseFloat(lon).toFixed(2)}`;
        const cached   = weatherCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < WEATHER_TTL) return res.json({ ...cached.data, city });

        const weatherRes  = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,surface_pressure&wind_speed_unit=kmh&timezone=auto`);
        const weatherData = await weatherRes.json();
        const c           = weatherData.current;

        let aqi = null;
        try {
            const aqiRes  = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=european_aqi`);
            const aqiData = await aqiRes.json();
            aqi = aqiData.current?.european_aqi ?? null;
        } catch { /* AQI is optional */ }

        const data = {
            city, temp: Math.round(c.temperature_2m), feelsLike: Math.round(c.apparent_temperature),
            humidity: c.relative_humidity_2m, wind: Math.round(c.wind_speed_10m),
            pressure: Math.round(c.surface_pressure), weatherCode: c.weather_code,
            aqi, aqiLabel: getAQILabel(aqi),
        };

        weatherCache.set(cacheKey, { data, ts: Date.now() });
        res.json(data);
    } catch (e) {
        console.error('Weather API error:', e.message);
        res.status(500).json({ error: 'Failed to fetch weather data.' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  FEEDBACK ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.post('/api/feedback', async (req, res) => {
    try {
        const { category, subject, message, contactEmail, isAnonymous, attachments, deviceInfo } = req.body;

        if (!message || !String(message).trim())     return res.status(400).json({ error: 'Message is required.' });
        if (String(message).trim().length < 10)      return res.status(400).json({ error: 'Message is too short (minimum 10 characters).' });

        const loggedIn = isUserLoggedIn(req);
        if (!loggedIn && Array.isArray(attachments) && attachments.length > 0)
            return res.status(403).json({ error: 'You must be logged in to attach files.' });

        const safeAttachments = loggedIn && Array.isArray(attachments)
            ? attachments.slice(0, 3)
                .filter(a => a && typeof a.data === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(a.data))
                .map(a => ({ name: String(a.name || 'attachment').substring(0, 80), data: a.data }))
            : [];

        const ip        = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
        const userAgent = (req.headers['user-agent'] || 'unknown').substring(0, 300);

        let safeDeviceInfo = null;
        if (deviceInfo && typeof deviceInfo === 'object') {
            safeDeviceInfo = {
                browser:   String(deviceInfo.browser   || 'unknown').substring(0, 100),
                os:        String(deviceInfo.os         || 'unknown').substring(0, 100),
                screen:    String(deviceInfo.screen     || 'unknown').substring(0, 30),
                timezone:  String(deviceInfo.timezone   || 'unknown').substring(0, 60),
                language:  String(deviceInfo.language   || 'unknown').substring(0, 20),
                ip, userAgent,
            };
        }

        const VALID_CATEGORIES  = ['general', 'bug', 'feature', 'ui', 'performance', 'other'];
        const safeContactEmail  = (!isAnonymous && contactEmail && typeof contactEmail === 'string')
            ? (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()) ? contactEmail.trim().substring(0, 200) : '')
            : '';

        const doc = {
            category:    VALID_CATEGORIES.includes(category) ? category : 'general',
            subject:     subject ? String(subject).trim().substring(0, 120) : '',
            message:     String(message).trim().substring(0, 2000),
            authorId:    loggedIn && !isAnonymous ? req.session.userId : null,
            isAnonymous: !loggedIn || !!isAnonymous,
            contactEmail: safeContactEmail,
            attachments:  safeAttachments,
            deviceInfo:   safeDeviceInfo,
            replies:      [],
            status:       'new',
            createdAt:    new Date(),
        };

        const result   = await getFeedback().insertOne(doc);
        const ticketId = String(result.insertedId).slice(-6).toUpperCase();
        res.json({ success: true, ticketId });
    } catch (err) {
        console.error('Feedback submit error:', err);
        res.status(500).json({ error: 'Failed to submit feedback. Please try again.' });
    }
});

app.get('/api/admin/feedback', requireAdmin, async (req, res) => {
    try {
        const page   = Math.max(1, parseInt(req.query.page) || 1);
        const limit  = 20;
        const VALID_STATUSES = ['new', 'open', 'in_progress', 'on_hold', 'resolved', 'closed', 'read'];
        const query  = VALID_STATUSES.includes(req.query.status) ? { status: req.query.status } : {};

        const items = await getFeedback().find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray();
        const total = await getFeedback().countDocuments(query);
        res.json({ feedback: items, total, page, pages: Math.ceil(total / limit) });
    } catch (err) {
        console.error('Admin feedback list error:', err);
        res.status(500).json({ error: 'Failed to fetch feedback.' });
    }
});

app.patch('/api/admin/feedback/:id/status', requireAdmin, async (req, res) => {
    try {
        const { status }     = req.body;
        const VALID_STATUSES = ['new', 'open', 'in_progress', 'on_hold', 'resolved', 'closed', 'read'];
        if (!VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status value.' });
        const result = await getFeedback().updateOne({ _id: new ObjectId(req.params.id) }, { $set: { status } });
        if (result.matchedCount === 0) return res.status(404).json({ error: 'Feedback not found.' });
        res.json({ success: true });
    } catch (err) {
        console.error('Admin feedback status error:', err);
        res.status(500).json({ error: 'Failed to update status.' });
    }
});

app.delete('/api/admin/feedback/:id', requireAdmin, async (req, res) => {
    try {
        const result = await getFeedback().deleteOne({ _id: new ObjectId(req.params.id) });
        if (result.deletedCount === 0) return res.status(404).json({ error: 'Feedback not found.' });
        res.json({ success: true });
    } catch (err) {
        console.error('Admin feedback delete error:', err);
        res.status(500).json({ error: 'Failed to delete feedback.' });
    }
});

app.post('/api/admin/feedback/:id/reply', requireAdmin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message?.trim()) return res.status(400).json({ error: 'Reply message is required.' });

        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) return res.status(404).json({ error: 'Feedback not found.' });
        if (ticket.isAnonymous && !ticket.contactEmail)
            return res.status(403).json({ error: 'This ticket was submitted anonymously with no contact email. Replies are not available.' });

        const reply = { authorId: req.session.userId, type: 'admin', message: String(message).trim().substring(0, 4000), createdAt: new Date() };
        const updateResult = await getFeedback().updateOne({ _id: ticket._id }, { $push: { replies: reply }, $set: { updatedAt: new Date() } });
        if (updateResult.matchedCount === 0) return res.status(404).json({ error: 'Feedback not found.' });
        res.json({ success: true, reply });
    } catch (err) {
        console.error('Admin feedback reply error:', err);
        res.status(500).json({ error: 'Failed to add reply.' });
    }
});

app.get('/api/feedback/my-tickets', requireLogin, async (req, res) => {
    try {
        const tickets = await getFeedback()
            .find({ authorId: req.session.userId, isAnonymous: false })
            .sort({ updatedAt: -1, createdAt: -1 })
            .project({ attachments: 0 })
            .toArray();
        res.json({ tickets });
    } catch (err) {
        console.error('My tickets error:', err);
        res.status(500).json({ error: 'Failed to fetch tickets.' });
    }
});

app.get('/api/feedback/:id', requireLogin, async (req, res) => {
    try {
        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        if (ticket.authorId !== req.session.userId) return res.status(403).json({ error: 'Access denied.' });
        const { internalNotes, ...safeTicket } = ticket;
        res.json({ ticket: safeTicket });
    } catch (err) {
        console.error('Ticket detail error:', err);
        res.status(500).json({ error: 'Failed to fetch ticket.' });
    }
});

app.post('/api/feedback/:id/reply', requireLogin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message?.trim())            return res.status(400).json({ error: 'Reply message is required.' });
        if (message.trim().length < 2)   return res.status(400).json({ error: 'Message too short.' });

        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket)                           return res.status(404).json({ error: 'Ticket not found.' });
        if (ticket.authorId !== req.session.userId) return res.status(403).json({ error: 'Not your ticket.' });
        if (ticket.status === 'closed')        return res.status(403).json({ error: 'This ticket is closed and cannot receive new replies.' });

        const reply     = { authorId: req.session.userId, type: 'user', message: String(message).trim().substring(0, 2000), createdAt: new Date() };
        const newStatus = ticket.status === 'resolved' ? 'open' : ticket.status;
        await getFeedback().updateOne({ _id: ticket._id }, { $push: { replies: reply }, $set: { updatedAt: new Date(), status: newStatus } });
        res.json({ success: true, reply });
    } catch (err) {
        console.error('User reply error:', err);
        res.status(500).json({ error: 'Failed to post reply.' });
    }
});

app.post('/api/admin/feedback/:id/internal-note', requireAdmin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message?.trim()) return res.status(400).json({ error: 'Note message is required.' });

        const note   = { authorId: req.session.userId, message: String(message).trim().substring(0, 4000), createdAt: new Date() };
        const result = await getFeedback().updateOne({ _id: new ObjectId(req.params.id) }, { $push: { internalNotes: note }, $set: { updatedAt: new Date() } });
        if (result.matchedCount === 0) return res.status(404).json({ error: 'Ticket not found.' });
        res.json({ success: true, note });
    } catch (err) {
        console.error('Internal note error:', err);
        res.status(500).json({ error: 'Failed to post internal note.' });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  ADMIN ROUTES
// ═══════════════════════════════════════════════════════════════════════════
app.get('/admin', requireAdmin, (req, res) => res.render('admin', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
    try {
        const [userCount, postCount, storyCount, announcementCount, openFeedbackCount, bannedCount, reportedCount] = await Promise.all([
            getUsers().countDocuments(),
            getPosts().countDocuments({ isDeleted: { $ne: true } }),
            getStories().countDocuments({ expiresAt: { $gt: new Date() } }),
            getAnnouncements().countDocuments(),
            getFeedback().countDocuments({ status: { $in: ['new', 'open'] } }),
            getUsers().countDocuments({ isBanned: true }),
            getPosts().countDocuments({ 'reports.0': { $exists: true }, isDeleted: { $ne: true } }),
        ]);
        const uptime = Math.floor(process.uptime());
        const mem    = process.memoryUsage();
        const memory = {
            used:  Math.round(mem.heapUsed  / 1024 / 1024) + ' MB',
            total: Math.round(mem.heapTotal / 1024 / 1024) + ' MB',
        };
        res.json({ userCount, postCount, storyCount, announcementCount, openFeedbackCount, bannedCount, reportedCount, uptime, memory });
    } catch (e) { res.status(500).json({ error: 'Failed to fetch stats' }); }
});

app.get('/api/admin/users', requireAdmin, async (req, res) => {
    try {
        const page   = Math.max(1, parseInt(req.query.page) || 1);
        const limit  = 20;
        const search = req.query.search?.trim();
        const query  = search
            ? { $or: [{ id: { $regex: search, $options: 'i' } }, { username: { $regex: search, $options: 'i' } }] }
            : {};
        const [users, total] = await Promise.all([
            getUsers().find(query, { projection: { password: 0, hint: 0 } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
            getUsers().countDocuments(query),
        ]);
        res.json({ users, total, page, pages: Math.ceil(total / limit) });
    } catch { res.status(500).json({ error: 'Failed to fetch users' }); }
});

// ── POST aliases for user actions (admin panel uses POST) ─────────────────────
app.post('/api/admin/users/:id/role', requireAdmin, async (req, res) => {
    try {
        const { role } = req.body;
        if (!['user', 'admin', 'moderator'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
        await getUsers().updateOne({ id: req.params.id }, { $set: { role } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update role' }); }
});

app.post('/api/admin/users/:id/ban', requireAdmin, async (req, res) => {
    try {
        const { reason } = req.body;
        await getUsers().updateOne({ id: req.params.id }, { $set: { isBanned: true, banReason: reason || '' } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to ban user' }); }
});

app.post('/api/admin/users/:id/unban', requireAdmin, async (req, res) => {
    try {
        await getUsers().updateOne({ id: req.params.id }, { $set: { isBanned: false, banReason: '' } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to unban user' }); }
});

app.post('/api/admin/users/:id/mute', requireAdmin, async (req, res) => {
    try {
        const { hours, reason } = req.body;
        const mutedUntil = new Date(Date.now() + (Math.max(1, parseInt(hours) || 24)) * 60 * 60 * 1000);
        await getUsers().updateOne({ id: req.params.id }, { $set: { isMuted: true, mutedUntil, muteReason: reason || '' } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to mute user' }); }
});

app.post('/api/admin/users/:id/unmute', requireAdmin, async (req, res) => {
    try {
        await getUsers().updateOne({ id: req.params.id }, { $set: { isMuted: false, mutedUntil: null } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to unmute user' }); }
});

app.patch('/api/admin/users/:id/role', requireAdmin, async (req, res) => {
    try {
        const { role } = req.body;
        if (!['user', 'admin', 'moderator'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
        await getUsers().updateOne({ id: req.params.id }, { $set: { role } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update role' }); }
});

app.patch('/api/admin/users/:id/ban', requireAdmin, async (req, res) => {
    try {
        const { isBanned } = req.body;
        await getUsers().updateOne({ id: req.params.id }, { $set: { isBanned: !!isBanned } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update ban status' }); }
});

app.patch('/api/admin/users/:id/mute', requireAdmin, async (req, res) => {
    try {
        const { isMuted, mutedUntil } = req.body;
        await getUsers().updateOne({ id: req.params.id }, { $set: { isMuted: !!isMuted, mutedUntil: mutedUntil ? new Date(mutedUntil) : null } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to update mute status' }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  SERVER STARTUP
// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════
//  ADMIN — POSTS & REPORTS (missing routes added)
// ═══════════════════════════════════════════════════════════════════════════
app.get('/api/admin/posts', requireAdmin, async (req, res) => {
    try {
        const page     = Math.max(1, parseInt(req.query.page) || 1);
        const limit    = 20;
        const skip     = (page - 1) * limit;
        const reported = req.query.reported === 'true';

        const query = { isDeleted: { $ne: true } };
        if (reported) query['reports.0'] = { $exists: true };

        const [posts, total] = await Promise.all([
            getPosts().find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
            getPosts().countDocuments(query),
        ]);
        res.json({ posts, total, page, pages: Math.ceil(total / limit) });
    } catch (err) {
        console.error('Admin posts fetch error:', err);
        res.status(500).json({ error: 'Failed to fetch posts' });
    }
});

app.delete('/api/admin/posts/:id', requireAdmin, async (req, res) => {
    try {
        const result = await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { isDeleted: true, deletedBy: req.session.userId, deletedAt: new Date() } }
        );
        if (result.matchedCount === 0) return res.status(404).json({ error: 'Post not found' });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to delete post' }); }
});

app.delete('/api/admin/posts/:id/reports', requireAdmin, async (req, res) => {
    try {
        const result = await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { reports: [] } }
        );
        if (result.matchedCount === 0) return res.status(404).json({ error: 'Post not found' });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to clear reports' }); }
});

app.delete('/api/admin/comments/:postId/:cid', requireAdmin, async (req, res) => {
    try {
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.postId) },
            { $pull: { comments: { _id: req.params.cid } } }
        );
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Failed to delete comment' }); }
});

// ═══════════════════════════════════════════════════════════════════════════
//  SERVER STARTUP
// ═══════════════════════════════════════════════════════════════════════════
async function startApp() {
    try {
        await connectDB();
        await study.init(); 
        const PORT = process.env.PORT || 10000;
        app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
    } catch (err) {
        console.error('Failed to start application:', err);
        process.exit(1);
    }
}

startApp();