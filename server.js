require('dotenv').config();
const { ObjectId } = require('mongodb');
const session = require('express-session');
const crypto  = require('crypto');

const cors = require('cors');
const dns = require('dns');

const bcrypt = require('bcrypt');

// ── Password hashing configuration ───────────────────────────────────────────
const SALT_ROUNDS = parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10);

/**
 * Hash a plain-text password using bcrypt.
 * @param {string} password
 * @returns {Promise<string>} hashed password
 */
async function hashPassword(password) {
    return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Verify a plain-text password against a bcrypt hash.
 * @param {string} storedHash
 * @param {string} plainPassword
 * @returns {Promise<boolean>}
 */
async function verifyPassword(storedHash, plainPassword) {
    if (!storedHash || !plainPassword) return false;
    return bcrypt.compare(plainPassword, storedHash);
}

dns.setServers(['8.8.8.8', '1.1.1.1']);

const {
    connectDB,
    getUsers,
    getChats,
    getPosts,
    getStories,
    getAnnouncements,
    getFeedback
} = require('./db');

const express = require('express');
const app = express();
app.set('view engine', 'ejs');
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
const path = require('path');
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false }
}));

// ── AI Clients ────────────────────────────────────────────────────────────────
const OpenAI = require('openai');
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const openrouter = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY,
});

const { GoogleGenerativeAI } = require('@google/generative-ai');
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const Groq = require('groq-sdk');
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const Anthropic = require('@anthropic-ai/sdk');
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── FlazAI Custom System Prompt ───────────────────────────────────────────────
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


app.use(cors());

async function startApp() {
    try {
        await connectDB();
        const PORT = process.env.PORT || 10000;
        app.listen(PORT, () => {
            console.log(`Server running on http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error("Failed to start application:", err);
    }
}

startApp();

// SECURITY MIDDLEWARE
app.use((req, res, next) => {
    if (req.query.id) delete req.query.id;
    next();
});

// Helper functions
function getCurrentUser(req) {
    return req.session.userId || "Guest";
}

function isUserLoggedIn(req) {
    return req.session.userId !== undefined && req.session.userId !== null;
}

async function verifyRecaptcha(token) {
    if (!token) return false;
    try {
        const resp = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `secret=${encodeURIComponent(process.env.RECAPTCHA_SECRET_KEY)}&response=${encodeURIComponent(token)}`
        });
        const data = await resp.json();
        return data.success === true;
    } catch (err) {
        console.error('reCAPTCHA verify error:', err.message);
        return false;
    }
}

// ── Page Routes ───────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.render('index', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/comingSoon', (req, res) => res.render('comingSoon'));

app.get('/login', (req, res) => res.render('login', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null
}));

app.post('/login', async (req, res) => {
    try {
        const { id, password } = req.body;

        if (!id || !password) return res.render('login', {
            user: "Guest", isLoggedIn: false,
            errorMessage: "Please enter both ID and password.", successMessage: null
        });

        const userCollection = getUsers();
        const dbUser = await userCollection.findOne({ id });

        // --- Password verification ---
        // verifyPassword() uses bcrypt.compare() to check the stored hash.
        let passwordMatch = false;
        if (dbUser) {
            try {
                passwordMatch = await verifyPassword(dbUser.password, password);
            } catch {
                // Hash is malformed or unsupported – treat as failed login
                passwordMatch = false;
            }
        }

        if (!dbUser || !passwordMatch) return res.render('login', {
            user: "Guest", isLoggedIn: false,
            errorMessage: "Login failed. Invalid ID or password.", successMessage: null
        });

        req.session.userId = dbUser.id;
        res.redirect('/');
    } catch (error) {
        console.error("Login Error:", error.message);
        res.render('login', {
            user: "Guest", isLoggedIn: false,
            errorMessage: "Something went wrong. Please try again.", successMessage: null
        });
    }
});

app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

app.get('/register', (req, res) => res.render('register', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null
}));

app.post('/register', async (req, res) => {
    const renderError = (msg) => res.render('register', {
        user: "Guest", isLoggedIn: false, errorMessage: msg, successMessage: null
    });
    try {
        const { id, password, confirmPassword } = req.body;
        const hint = req.body['psw-hint'];

        if (!id || !password || !confirmPassword || !hint) return renderError("Please fill in all fields.");
        if (password !== confirmPassword) return renderError("Passwords do not match.");
        if (password.length < 6) return renderError("Password must be at least 6 characters.");

        const userCollection = getUsers();
        const existingUser = await userCollection.findOne({ id });
        if (existingUser) return renderError("That ID is already taken. Please choose another.");

        // --- Hash before storing ---
        const hashedPassword = await hashPassword(password);

        await userCollection.insertOne({
            id,
            password: hashedPassword, 
            hint,
            role: "user",
            createdAt: new Date()
        });

        res.render('login', {
            user: "Guest", isLoggedIn: false,
            errorMessage: null, successMessage: "Account created! You can now log in."
        });
    } catch (error) {
        console.error("Register Error:", error.message);
        renderError("Something went wrong. Please try again.");
    }
});

app.get('/reset', (req, res) => res.render('resetpsw', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null, hint: null, userId: null
}));

app.post('/reset', async (req, res) => {
    const { id, hintAnswer, newPassword, confirmPassword } = req.body;
    const renderReset = (opts) => res.render('resetpsw', {
        user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
        errorMessage: null, successMessage: null, hint: null, userId: null, ...opts
    });
    try {
        const userCollection = getUsers();

        if (!hintAnswer) {
            // Step 1: look up account and reveal the hint
            if (!id) return renderReset({ errorMessage: "Please enter your ID." });
            const dbUser = await userCollection.findOne({ id });
            if (!dbUser) return renderReset({ errorMessage: "No account found with that ID." });
            return renderReset({ hint: dbUser.hint, userId: id });
        }

        // Step 2: verify hint answer and set new password
        if (!id || !newPassword || !confirmPassword) return renderReset({ errorMessage: "Please fill in all fields." });
        if (newPassword !== confirmPassword) return renderReset({ errorMessage: "Passwords do not match.", userId: id });
        if (newPassword.length < 6) return renderReset({ errorMessage: "Password must be at least 6 characters.", userId: id });

        const dbUser = await userCollection.findOne({ id });
        if (!dbUser) return renderReset({ errorMessage: "No account found with that ID." });

        if (dbUser.hint.toLowerCase().trim() !== hintAnswer.toLowerCase().trim()) {
            return renderReset({ errorMessage: "Incorrect hint answer. Please try again.", hint: dbUser.hint, userId: id });
        }

        // --- Hash the new password before storing ---
        const hashedPassword = await hashPassword(newPassword);

        await userCollection.updateOne({ id }, { $set: { password: hashedPassword } });

        res.render('login', {
            user: "Guest", isLoggedIn: false,
            errorMessage: null, successMessage: "Password reset successful! You can now log in."
        });
    } catch (error) {
        console.error("Reset Error:", error.message);
        renderReset({ errorMessage: "Something went wrong. Please try again." });
    }
});
// ── Rate Limiting Store & Middleware ─────────────────────────────────────────
const rateLimitStore = {
    guests: {}, // Tracked by IP: { count }
    users: {}   // Tracked by User ID: { count, resetTime }
};

const GUEST_LIMIT = 3; // Max messages for guests before requiring login
const USER_LIMIT = 50; // Max messages for logged-in users before timeout
const LOCKOUT_HOURS = 2; // Hours to wait after user exceeds limit
const LOCKOUT_MS = LOCKOUT_HOURS * 60 * 60 * 1000;

function chatRateLimiter(req, res, next) {
    const now = Date.now();

    if (isUserLoggedIn(req)) {
        const userId = req.session.userId;

        // Initialize user tracking
        if (!rateLimitStore.users[userId]) {
            rateLimitStore.users[userId] = { count: 0, resetTime: now + LOCKOUT_MS };
        }

        const userData = rateLimitStore.users[userId];

        // Reset limit if the lockout period has passed
        if (now > userData.resetTime) {
            userData.count = 0;
            userData.resetTime = now + LOCKOUT_MS;
        }

        // Check user limit
        if (userData.count >= USER_LIMIT) {
            return res.status(429).json({
                reply: `❌ You've reached your message limit. Cooldown remaining:\n\n<div class="countdown-timer" data-reset="${userData.resetTime}" style="font-family: monospace; font-size: 1.2em; color: #f87171; background: rgba(248, 113, 113, 0.1); padding: 10px; border-radius: 8px; display: inline-block; margin-top: 10px;">Loading timer...</div>`,
                conversationId: req.body.conversationId || null
            });
        }

        userData.count++;
        next();
    } else {
        // Track guests by IP address
        const ip = req.ip || req.connection.remoteAddress;

        // Initialize guest tracking
        if (!rateLimitStore.guests[ip]) {
            rateLimitStore.guests[ip] = { count: 0 };
        }

        const guestData = rateLimitStore.guests[ip];

        // Check guest limit
        if (guestData.count >= GUEST_LIMIT) {
            return res.status(403).json({
                reply: "❌ You've reached the guest limit! Please [log in](/login) or [register](/register) to continue chatting.",
                conversationId: req.body.conversationId || null
            });
        }

        guestData.count++;
        next();
    }
}


// ── FlazAI POST: Main AI chat endpoint ────────────────────────────────────────
app.post('/flazai', chatRateLimiter, async (req, res) => {
    try {
        const { message, model, image, conversationId } = req.body;
        const activeConvoId = conversationId || crypto.randomUUID();
        let reply = "";

        // ── Gemini ──
        if (model === "gemini-3.1-flash-lite") {
            const geminiModel = genAI.getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" });
            let contents = [];
            if (image && image.includes(',')) {
                const base64Data = image.split(',')[1];
                const mimeType = image.split(';')[0].split(':')[1];
                contents.push({ inlineData: { data: base64Data, mimeType } });
            }
            if (message) contents.push(message);
            if (contents.length === 0) return res.status(400).json({ reply: "Please provide a message or image.", conversationId: activeConvoId });
            const result = await geminiModel.generateContent(contents);
            reply = await result.response.text();
        
        }else if (model === "gemini-3.0-flash") {
            const geminiModel = genAI.getGenerativeModel({ model: "gemini-3-flash-preview" });
            let contents = [];
            if (image && image.includes(',')) {
                const base64Data = image.split(',')[1];
                const mimeType = image.split(';')[0].split(':')[1];
                contents.push({ inlineData: { data: base64Data, mimeType } });
            }
            if (message) contents.push(message);
            if (contents.length === 0) return res.status(400).json({ reply: "Please provide a message or image.", conversationId: activeConvoId });
            const result = await geminiModel.generateContent(contents);
            reply = await result.response.text();

        }else if (model === "gemini-2.5-flash-lite") {
            const geminiModel = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });
            let contents = [];
            if (image && image.includes(',')) {
                const base64Data = image.split(',')[1];
                const mimeType = image.split(';')[0].split(':')[1];
                contents.push({ inlineData: { data: base64Data, mimeType } });
            }
            if (message) contents.push(message);
            if (contents.length === 0) return res.status(400).json({ reply: "Please provide a message or image.", conversationId: activeConvoId });
            const result = await geminiModel.generateContent(contents);
            reply = await result.response.text();
        // ── Groq ──
        } else if (model === "groq-llama-8b") {
            const completion = await groq.chat.completions.create({
                model: "llama-3.1-8b-instant",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        } else if (model === "groq-llama70") {
            const completion = await groq.chat.completions.create({
                model: "llama-3.3-70b-versatile",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        } else if (model === "gpt-oss20b") {
            const completion = await groq.chat.completions.create({
                model: "openai/gpt-oss-20b",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;
        
        }else if (model === "gpt-oss120b") {
            const completion = await groq.chat.completions.create({
                model: "openai/gpt-oss-120b",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        // ── Claude (via OpenRouter) ──
        } else if (model === "claude-haiku-4.5") {
            const completion = await openrouter.chat.completions.create({
                model: "anthropic/claude-haiku-4-5",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        }else if (model === "claude-sonnet-4.6") {
            const completion = await openrouter.chat.completions.create({
                model: "anthropic/claude-sonnet-4-6",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        } else if (model === "claude-oppus-4.7") {
            const completion = await openrouter.chat.completions.create({
                model: "anthropic/claude-opus-4-7",
                messages: [{ role: "user", content: message || "Hello!" }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

// ── FlazAI Custom Model ──
} else if (model === "flazai") {
    const msgContent = [];
    
    // Only add text to this model since gpt-oss-20b usually doesn't support vision
    if (message) {
        msgContent.push({ type: "text", text: message });
    }

    // Use the openrouter client instead of openai
    const completion = await openrouter.chat.completions.create({
        model: "openai/gpt-oss-20b", 
        messages: [
            { role: "system", content: FLAZAI_SYSTEM_PROMPT },
            { 
                role: "user", 
                content: msgContent.length === 1 && msgContent[0].type === "text" 
                    ? msgContent[0].text 
                    : msgContent 
            }
        ],
        max_tokens: 1024
    });
    reply = completion.choices[0].message.content;

        // ── GPT-4o ──
        } else if (model === "chatgpt-4o") {
            const msgContent = [];
            if (image && image.includes(',')) msgContent.push({ type: "image_url", image_url: { url: image } });
            if (message) msgContent.push({ type: "text", text: message });
            const completion = await openai.chat.completions.create({
                model: "gpt-4o",
                messages: [{ role: "user", content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;

        // ── Default: gpt-oss-20b──
        } else {
            const msgContent = [];
            if (image && image.includes(',')) msgContent.push({ type: "image_url", image_url: { url: image } });
            if (message) msgContent.push({ type: "text", text: message || "Hello!" });
            const completion = await openai.chat.completions.create({
                model: "openai/gpt-oss-20b",
                messages: [{ role: "user", content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
                max_tokens: 1024
            });
            reply = completion.choices[0].message.content;
        }

        // Save to DB if logged in
        if (isUserLoggedIn(req)) {
            const chatCollection = getChats();
            await chatCollection.insertMany([
                { userId: req.session.userId, role: 'user', content: message || '', image, model, conversationId: activeConvoId, timestamp: new Date() },
                { userId: req.session.userId, role: 'ai', content: reply, model, conversationId: activeConvoId, timestamp: new Date() }
            ]);
        }

        res.json({ reply, conversationId: activeConvoId });

    } catch (error) {
        console.error("Critical AI Error:", error);
        res.status(500).json({
            reply: "⚡ The AI service is currently unavailable. This may be due to an invalid API key, rate limits, or a model being offline. Please try switching to another model.",
            conversationId: req.body.conversationId || null
        });
    }
});

// ── Get all conversations (summary list) ─────────────────────────────────────
app.get('/flazai/conversations', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.json({ conversations: [] });
    try {
        const chatCollection = getChats();
        const conversations = await chatCollection.aggregate([
            { $match: { userId: req.session.userId } },
            { $sort:  { timestamp: 1 } },
            {
                $group: {
                    _id:          '$conversationId',
                    firstMessage: { $first: '$content' },
                    lastMessage:  { $last: '$content' },
                    timestamp:    { $last: '$timestamp' },
                    messageCount: { $sum: 1 }
                }
            },
            { $sort: { timestamp: -1 } }
        ]).toArray();
        res.json({ conversations });
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch conversations" });
    }
});

// ── Get messages for a specific conversation ──────────────────────────────────
app.get('/flazai/conversations/:conversationId/messages', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.status(401).json({ error: "Not logged in" });
    try {
        const { conversationId } = req.params;
        const chatCollection = getChats();
        const messages = await chatCollection
            .find({ userId: req.session.userId, conversationId })
            .sort({ timestamp: 1 })
            .toArray();
        res.json({ messages });
    } catch (error) {
        res.status(500).json({ error: "Failed to fetch messages" });
    }
});

// ── Delete a conversation ─────────────────────────────────────────────────────
app.delete('/flazai/conversations/:conversationId', async (req, res) => {
    if (!isUserLoggedIn(req)) return res.status(401).json({ error: "Not logged in" });
    try {
        const { conversationId } = req.params;
        const chatCollection = getChats();
        const result = await chatCollection.deleteMany({
            userId: req.session.userId,
            conversationId
        });
        res.json({ success: true, deleted: result.deletedCount });
    } catch (error) {
        res.status(500).json({ error: "Failed to delete conversation" });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
//  MIDDLEWARE
// ═══════════════════════════════════════════════════════════════════════════
 
function requireLogin(req, res, next) {
    if (!req.session || !req.session.userId) {
        if (req.path.startsWith('/api/')) {
            return res.status(401).json({ error: 'Please log in to continue.' });
        }
        return res.redirect('/login');
    }
    next();
}
 
async function requireAdmin(req, res, next) {
    if (!req.session || !req.session.userId) return res.redirect('/login');
    try {
        const user = await getUsers().findOne({ id: req.session.userId });
        if (!user || user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
        req.adminUser = user;
        next();
    } catch (e) { res.status(500).json({ error: 'Server error' }); }
}
 
async function checkMuted(req, res, next) {
    if (!req.session || !req.session.userId) return next();
    try {
        const user = await getUsers().findOne({ id: req.session.userId });
        if (user && user.isBanned) return res.status(403).json({ error: 'You have been banned from this platform.' });
        if (user && user.isMuted && user.mutedUntil && new Date() < new Date(user.mutedUntil)) {
            return res.status(403).json({ error: `You are muted until ${new Date(user.mutedUntil).toLocaleString()}.` });
        }
        req.currentUserDoc = user;
        next();
    } catch (e) { next(); }
}
 
// ═══════════════════════════════════════════════════════════════════════════
//  AI CONTENT MODERATION
// ═══════════════════════════════════════════════════════════════════════════
 
async function moderateContent(text, mediaBase64Array = []) {
    try {
        const msgContent = [];
        // Check first image only for speed
        if (mediaBase64Array.length > 0 && mediaBase64Array[0] && mediaBase64Array[0].includes(',')) {
            msgContent.push({ type: "image_url", image_url: { url: mediaBase64Array[0] } });
        }
        const prompt = `You are a content moderator. Analyze the following post for: spam, sexual content, hate speech, graphic violence, or harmful content.
Post text: "${text || ''}"
Reply ONLY with valid JSON (no markdown): {"safe": true or false, "reason": "short reason", "category": "ok|spam|sexual|hate|violence|harmful"}`;
        msgContent.push({ type: "text", text: prompt });
 
        const completion = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: msgContent.length === 1 ? msgContent[0].text : msgContent }],
            max_tokens: 100
        });
        const raw = completion.choices[0].message.content.replace(/```json|```/g, '').trim();
        return JSON.parse(raw);
    } catch (e) {
        return { safe: true, reason: "Moderation skipped", category: "ok" };
    }
}
 
// ═══════════════════════════════════════════════════════════════════════════
//  PROFILE ROUTES
// ═══════════════════════════════════════════════════════════════════════════
 
app.get('/profile', requireLogin, (req, res) => {
    res.redirect(`/profile/${req.session.userId}`);
});
 
app.get('/profile/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const userDoc = await getUsers().findOne({ id: userId }, { projection: { password: 0, hint: 0 } });
        if (!userDoc) return res.status(404).render('404', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) });
        const isOwn = isUserLoggedIn(req) && req.session.userId === userId;
        const isAdmin = isUserLoggedIn(req) && (await getUsers().findOne({ id: req.session.userId }))?.role === 'admin';
        res.render('profile', {
            user: getCurrentUser(req),
            isLoggedIn: isUserLoggedIn(req),
            profileUser: userDoc,
            isOwn,
            isAdmin
        });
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
        if (banner      !== undefined) updateData.banner      = banner; // base64 or URL

        // ── Username (@handle) update ────────────────────────────────────────
        if (username !== undefined && username !== '') {
            const clean = username.trim();

            // Validation: 3–30 chars, letters/numbers/underscores only
            if (!/^[a-zA-Z0-9_]{3,30}$/.test(clean)) {
                return res.status(400).json({
                    error: 'Username must be 3–30 characters (letters, numbers, underscores only).'
                });
            }

            // Uniqueness check — make sure no other user has this username
            const existing = await getUsers().findOne({
                username: clean,
                id: { $ne: req.session.userId }   // allow keeping their own current username
            });
            if (existing) {
                return res.status(409).json({ error: 'That username is already taken.' });
            }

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
        if (!avatar) return res.status(400).json({ error: 'No avatar provided' });
        if (avatar.length > 2 * 1024 * 1024) return res.status(400).json({ error: 'Image too large (max 2MB)' });
        await getUsers().updateOne({ id: req.session.userId }, { $set: { avatar, updatedAt: new Date() } });
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to update avatar' });
    }
});
 
app.get('/api/profile/:userId', async (req, res) => {
    try {
        const { userId } = req.params;
        const userDoc = await getUsers().findOne({ id: userId }, { projection: { password: 0, hint: 0 } });
        if (!userDoc) return res.status(404).json({ error: 'User not found' });
        // Get post count
        const postCount = await getPosts().countDocuments({ userId, isDeleted: { $ne: true } });
        res.json({ user: userDoc, postCount });
    } catch (e) {
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/profile/status  — update user status (own profile only)
app.post('/api/profile/status', requireLogin, async (req, res) => {
    try {
        const { status, statusText } = req.body;
 
        const VALID_STATUSES = ['available', 'dnd', 'writing', 'custom', 'offline'];
        if (status && !VALID_STATUSES.includes(status)) {
            return res.status(400).json({ error: 'Invalid status value.' });
        }
 
        const updateData = {
            status:     status     || 'available',
            statusText: statusText ? String(statusText).trim().substring(0, 60) : '',
            updatedAt:  new Date()
        };
 
        await getUsers().updateOne(
            { id: req.session.userId },
            { $set: updateData }
        );
 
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
        const page   = parseInt(req.query.page) || 1;
        const limit  = 10;
        const skip   = (page - 1) * limit;
        const userId = req.query.userId;
        const sort   = req.query.sort || 'latest';

        const query = { isDeleted: { $ne: true } };
        if (userId) query.userId = userId;

        // Media-only: posts that have at least one attachment
        if (sort === 'media') {
            query['media.0'] = { $exists: true };
        }

        let posts, total;

        if (sort === 'hot') {
            // Sort by like count desc, then comment count desc, then newest
            const pipeline = [
                { $match: query },
                { $addFields: {
                    _likeCount:    { $size: { $ifNull: ['$likes',    []] } },
                    _commentCount: { $size: { $ifNull: ['$comments', []] } }
                }},
                { $sort: { _likeCount: -1, _commentCount: -1, createdAt: -1 } },
                { $facet: {
                    posts: [{ $skip: skip }, { $limit: limit }],
                    total: [{ $count: 'n' }]
                }}
            ];
            const [result] = await getPosts().aggregate(pipeline).toArray();
            posts = result?.posts  || [];
            total = result?.total?.[0]?.n || 0;
        } else {
            posts = await getPosts().find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();
            total = await getPosts().countDocuments(query);
        }

        // Attach user avatar/displayName from users collection
        const enriched = await Promise.all(posts.map(async (post) => {
            const author = await getUsers().findOne({ id: post.userId }, { projection: { avatar: 1, displayName: 1, role: 1 } });
            return {
                ...post,
                userAvatar:      author?.avatar      || null,
                userDisplayName: author?.displayName || post.userId,
                userRole:        author?.role        || 'user'
            };
        }));

        res.json({ posts: enriched, total, page, pages: Math.ceil(total / limit) });
    } catch (e) {
        console.error('Fetch posts error:', e);
        res.status(500).json({ error: 'Failed to fetch posts' });
    }
});
 
app.post('/api/feeds/posts', requireLogin, checkMuted, async (req, res) => {
    try {
        const { content, media, urls } = req.body; // media: array of base64; urls: [{url,label}]
        if (!content && (!media || media.length === 0) && (!urls || urls.length === 0))
            return res.status(400).json({ error: 'Post cannot be empty' });

        // Sanitise URLs
        const safeUrls = Array.isArray(urls)
            ? urls.slice(0, 5).map(u => ({
                url:   String(u.url   || '').substring(0, 500),
                label: String(u.label || '').substring(0, 100)
              })).filter(u => u.url)
            : [];

        // AI Moderation
        const modResult = await moderateContent(content, media || []);
        if (!modResult.safe) {
            return res.status(400).json({
                error: `Your post was blocked by AI moderation: ${modResult.reason}`,
                category: modResult.category
            });
        }
 
        const author = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1, role: 1 } });
 
        const post = {
            userId: req.session.userId,
            username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId,
            userAvatar: author?.avatar || null,
            content: content || '',
            media: media || [],
            urls: safeUrls,
            likes: [],
            comments: [],
            createdAt: new Date(),
            isDeleted: false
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
 
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { content, media: media || [], urls: safeUrls, editedAt: new Date() } }
        );
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to edit post' });
    }
});
 
app.delete('/api/feeds/posts/:id', requireLogin, async (req, res) => {
    try {
        const post = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        const currentUser = await getUsers().findOne({ id: req.session.userId });
        if (post.userId !== req.session.userId && currentUser?.role !== 'admin') {
            return res.status(403).json({ error: 'Not authorized' });
        }
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { isDeleted: true, deletedBy: req.session.userId, deletedAt: new Date() } }
        );
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to delete post' });
    }
});
 
app.post('/api/feeds/posts/:id/like', requireLogin, async (req, res) => {
    try {
        const post = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });

        const userId      = req.session.userId;
        const currentLikes = Array.isArray(post.likes) ? post.likes : [];
        const liked        = currentLikes.includes(userId);

        if (liked) {
            // Unlike: pull userId from likes array
            await getPosts().updateOne(
                { _id: new ObjectId(req.params.id) },
                { $pull: { likes: userId } }
            );
            res.json({ liked: false, count: Math.max(0, currentLikes.length - 1) });
        } else {
            // Like: add userId to likes array (addToSet avoids duplicates)
            await getPosts().updateOne(
                { _id: new ObjectId(req.params.id) },
                { $addToSet: { likes: userId } }
            );
            res.json({ liked: true, count: currentLikes.length + 1 });
        }
    } catch (e) {
        console.error('Like error:', e);
        res.status(500).json({ error: 'Failed to like post' });
    }
});
 
app.post('/api/feeds/posts/:id/comments', requireLogin, checkMuted, async (req, res) => {
    try {
        const { content } = req.body;
        if (!content || !content.trim()) return res.status(400).json({ error: 'Comment cannot be empty' });
 
        const modResult = await moderateContent(content);
        if (!modResult.safe) return res.status(400).json({ error: `Comment blocked: ${modResult.reason}` });
 
        const author = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1 } });
        const comment = {
            _id: new ObjectId().toString(),
            userId: req.session.userId,
            username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId,
            userAvatar: author?.avatar || null,
            content: content.trim(),
            createdAt: new Date()
        };
        await getPosts().updateOne({ _id: new ObjectId(req.params.id) }, { $push: { comments: comment } });
        res.json({ success: true, comment });
    } catch (e) {
        res.status(500).json({ error: 'Failed to add comment' });
    }
});
 
app.delete('/api/feeds/posts/:id/comments/:cid', requireLogin, async (req, res) => {
    try {
        const post = await getPosts().findOne({ _id: new ObjectId(req.params.id) });
        if (!post) return res.status(404).json({ error: 'Post not found' });
        const comment = post.comments?.find(c => c._id === req.params.cid);
        if (!comment) return res.status(404).json({ error: 'Comment not found' });
        const currentUser = await getUsers().findOne({ id: req.session.userId });
        if (comment.userId !== req.session.userId && post.userId !== req.session.userId && currentUser?.role !== 'admin') {
            return res.status(403).json({ error: 'Not authorized' });
        }
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $pull: { comments: { _id: req.params.cid } } }
        );
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to delete comment' });
    }
});
 
app.post('/api/feeds/posts/:id/report', requireLogin, async (req, res) => {
    try {
        const { reason } = req.body;
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $addToSet: { reports: { userId: req.session.userId, reason, reportedAt: new Date() } } }
        );
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to report post' });
    }
});
 
// ── Public Community Stats ────────────────────────────────────────────────
app.get('/api/feeds/stats', async (req, res) => {
    try {
        const [userCount, postCount] = await Promise.all([
            getUsers().countDocuments(),
            getPosts().countDocuments({ isDeleted: { $ne: true } })
        ]);
        res.json({ userCount, postCount });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// ── Stories ───────────────────────────────────────────────────────────────
 
app.get('/api/feeds/stories', async (req, res) => {
    try {
        const stories = await getStories()
            .find({ expiresAt: { $gt: new Date() } })
            .sort({ createdAt: -1 })
            .toArray();
        const enriched = await Promise.all(stories.map(async (s) => {
            const author = await getUsers().findOne({ id: s.userId }, { projection: { avatar: 1, displayName: 1 } });
            return { ...s, userAvatar: author?.avatar || null, userDisplayName: author?.displayName || s.userId };
        }));
        res.json({ stories: enriched });
    } catch (e) {
        res.status(500).json({ error: 'Failed to fetch stories' });
    }
});
 
app.post('/api/feeds/stories', requireLogin, checkMuted, async (req, res) => {
    try {
        const { media, caption } = req.body;
        if (!media) return res.status(400).json({ error: 'Story requires an image or video' });
        if (media.length > 1.5 * 1024 * 1024) return res.status(400).json({ error: 'Story media too large (max 1.5MB)' });
 
        const author = await getUsers().findOne({ id: req.session.userId }, { projection: { avatar: 1, displayName: 1 } });
        const story = {
            userId: req.session.userId,
            username: req.session.userId,
            userDisplayName: author?.displayName || req.session.userId,
            userAvatar: author?.avatar || null,
            media,
            caption: caption || '',
            views: [],
            createdAt: new Date(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24h
        };
        const result = await getStories().insertOne(story);
        res.json({ success: true, storyId: result.insertedId });
    } catch (e) {
        res.status(500).json({ error: 'Failed to create story' });
    }
});
 
app.post('/api/feeds/stories/:id/view', requireLogin, async (req, res) => {
    try {
        await getStories().updateOne({ _id: new ObjectId(req.params.id) }, { $addToSet: { views: req.session.userId } });
        res.json({ success: true });
    } catch (e) { res.json({ success: false }); }
});
 
// ═══════════════════════════════════════════════════════════════════════════
//  ANNOUNCEMENTS ROUTES (dynamic from DB)
// ═══════════════════════════════════════════════════════════════════════════
 
app.get('/announcements', async (req, res) => {
    try {
        const announcements = await getAnnouncements().find({}).sort({ createdAt: -1 }).toArray();

        // Collect unique authorIds and fetch their profiles in one query
        const authorIds = [...new Set(announcements.map(a => a.authorId).filter(Boolean))];
        const authorDocs = authorIds.length
            ? await getUsers().find(
                { id: { $in: authorIds } },
                { projection: { id: 1, displayName: 1, avatar: 1 } }
              ).toArray()
            : [];

        const authorMap = {};
        authorDocs.forEach(u => { authorMap[u.id] = u; });

        // Attach author object to each announcement
        const enriched = announcements.map(ann => ({
            ...ann,
            author: authorMap[ann.authorId] || null
        }));

        res.render('announcements', {
            user: getCurrentUser(req),
            isLoggedIn: isUserLoggedIn(req),
            announcements: enriched
        });
    } catch (e) {
        res.render('announcements', {
            user: getCurrentUser(req),
            isLoggedIn: isUserLoggedIn(req),
            announcements: []
        });
    }
});

app.get('/api/announcements', async (req, res) => {
    try {
        // 1. Extract and validate the limit from query parameters
        // Defaults to 10 if not provided, capped at 20 for performance
        const limit = Math.min(parseInt(req.query.limit) || 10, 20);

        // 2. Fetch data with sorting and the enforced limit
        const announcements = await getAnnouncements()
            .find({})
            .sort({ createdAt: -1 })
            .limit(limit)
            .toArray();

        // 3. Return the data wrapped in an object 
        // This is a best practice for future-proofing your API
        res.json({ 
            success: true,
            count: announcements.length,
            announcements 
        });

    } catch (e) {
        console.error("Fetch error:", e); // Log the error for server-side debugging
        res.status(500).json({ 
            success: false,
            error: 'Failed to fetch announcements' 
        });
    }
});
 
// ═══════════════════════════════════════════════════════════════════════════
//  FEEDBACK ROUTES
// ═══════════════════════════════════════════════════════════════════════════

// ── Submit Feedback (public) ───────────────────────────────────────────────
app.post('/api/feedback', async (req, res) => {
    try {
        const { category, subject, message, contactEmail, isAnonymous, attachments, deviceInfo } = req.body;

        // Basic validation
        if (!message || !String(message).trim()) {
            return res.status(400).json({ error: 'Message is required.' });
        }
        if (String(message).trim().length < 10) {
            return res.status(400).json({ error: 'Message is too short (minimum 10 characters).' });
        }

        const loggedIn = isUserLoggedIn(req);

        // Guests cannot attach files
        if (!loggedIn && Array.isArray(attachments) && attachments.length > 0) {
            return res.status(403).json({ error: 'You must be logged in to attach files.' });
        }

        // Sanitise attachments: max 3, images only (base64 data URIs)
        const safeAttachments = loggedIn && Array.isArray(attachments)
            ? attachments
                .slice(0, 3)
                .filter(a => a && typeof a.data === 'string' && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(a.data))
                .map(a => ({ name: String(a.name || 'attachment').substring(0, 80), data: a.data }))
            : [];

        // Collect server-side metadata
        const ip        = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
        const userAgent = (req.headers['user-agent'] || 'unknown').substring(0, 300);

        // Build deviceInfo only when user consented
        let safeDeviceInfo = null;
        if (deviceInfo && typeof deviceInfo === 'object') {
            safeDeviceInfo = {
                browser:   String(deviceInfo.browser  || 'unknown').substring(0, 100),
                os:        String(deviceInfo.os        || 'unknown').substring(0, 100),
                screen:    String(deviceInfo.screen    || 'unknown').substring(0, 30),
                timezone:  String(deviceInfo.timezone  || 'unknown').substring(0, 60),
                language:  String(deviceInfo.language  || 'unknown').substring(0, 20),
                ip,
                userAgent,
            };
        }

        const VALID_CATEGORIES = ['general', 'bug', 'feature', 'ui', 'performance', 'other'];
        // Validate contact email format if provided
        const safeContactEmail = (!isAnonymous && contactEmail && typeof contactEmail === 'string')
            ? (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()) ? contactEmail.trim().substring(0, 200) : '')
            : '';

        const doc = {
            category:     VALID_CATEGORIES.includes(category) ? category : 'general',
            subject:      subject ? String(subject).trim().substring(0, 120) : '',
            message:      String(message).trim().substring(0, 2000),
            authorId:     loggedIn && !isAnonymous ? req.session.userId : null,
            isAnonymous:  !loggedIn || !!isAnonymous,
            contactEmail: safeContactEmail,
            attachments:  safeAttachments,
            deviceInfo:   safeDeviceInfo,
            replies:      [],
            status:       'new',
            createdAt:    new Date(),
        };

        const result = await getFeedback().insertOne(doc);
        // Return a short human-readable ticket ID (last 6 chars of the ObjectId)
        const ticketId = String(result.insertedId).slice(-6).toUpperCase();
        res.json({ success: true, ticketId });
    } catch (err) {
        console.error('Feedback submit error:', err);
        res.status(500).json({ error: 'Failed to submit feedback. Please try again.' });
    }
});

// ── Admin: List feedback ───────────────────────────────────────────────────
app.get('/api/admin/feedback', requireAdmin, async (req, res) => {
    try {
        const page   = Math.max(1, parseInt(req.query.page) || 1);
        const limit  = 20;
        const status = req.query.status;  // 'new' | 'read' | 'resolved' | omit = all

        // Accept all statuses the admin UI can set, plus legacy 'new'/'read'
        const VALID_STATUSES = ['new', 'open', 'in_progress', 'on_hold', 'resolved', 'closed', 'read'];
        const query = VALID_STATUSES.includes(status) ? { status } : {};

        const items = await getFeedback()
            .find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .toArray();

        const total = await getFeedback().countDocuments(query);

        res.json({ feedback: items, total, page, pages: Math.ceil(total / limit) });
    } catch (err) {
        console.error('Admin feedback list error:', err);
        res.status(500).json({ error: 'Failed to fetch feedback.' });
    }
});

// ── Admin: Update status ───────────────────────────────────────────────────
app.patch('/api/admin/feedback/:id/status', requireAdmin, async (req, res) => {
    try {
        const { status } = req.body;
        // Accept all statuses the admin UI can set, plus legacy values
        const VALID_STATUSES = ['new', 'open', 'in_progress', 'on_hold', 'resolved', 'closed', 'read'];
        if (!VALID_STATUSES.includes(status)) {
            return res.status(400).json({ error: 'Invalid status value.' });
        }
        const result = await getFeedback().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { status } }
        );
        if (result.matchedCount === 0) return res.status(404).json({ error: 'Feedback not found.' });
        res.json({ success: true });
    } catch (err) {
        console.error('Admin feedback status error:', err);
        res.status(500).json({ error: 'Failed to update status.' });
    }
});

// ── Admin: Delete feedback ─────────────────────────────────────────────────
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

// ── Admin: Add reply to ticket ─────────────────────────────────────────────
app.post('/api/admin/feedback/:id/reply', requireAdmin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message || !String(message).trim()) {
            return res.status(400).json({ error: 'Reply message is required.' });
        }

        // Guard: anonymous tickets with no contact email cannot receive replies
        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) return res.status(404).json({ error: 'Feedback not found.' });
        if (ticket.isAnonymous && !ticket.contactEmail) {
            return res.status(403).json({
                error: 'This ticket was submitted anonymously with no contact email. Replies are not available.'
            });
        }

        const reply = {
            authorId:  req.session.userId,
            type: 'admin',
            message:   String(message).trim().substring(0, 4000),
            createdAt: new Date(),
        };
        const updateResult = await getFeedback().updateOne(
            { _id: ticket._id },
            {
                $push: { replies: reply },
                $set:  { updatedAt: new Date() },
            }
        );
        if (updateResult.matchedCount === 0) return res.status(404).json({ error: 'Feedback not found.' });
        res.json({ success: true, reply });
    } catch (err) {
        console.error('Admin feedback reply error:', err);
        res.status(500).json({ error: 'Failed to add reply.' });
    }
});

// ── User: list own tickets (non-anonymous, logged-in) ──────────────────────
app.get('/api/feedback/my-tickets', requireLogin, async (req, res) => {
    try {
        const tickets = await getFeedback()
            .find({ authorId: req.session.userId, isAnonymous: false })
            .sort({ updatedAt: -1, createdAt: -1 })
            .project({ attachments: 0 }) // omit heavy base64 in list view
            .toArray();
        res.json({ tickets });
    } catch (err) {
        console.error('My tickets error:', err);
        res.status(500).json({ error: 'Failed to fetch tickets.' });
    }
});
 
// ── User: get single ticket with full detail (attachments etc.) ────────────
app.get('/api/feedback/:id', requireLogin, async (req, res) => {
    try {
        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        if (ticket.authorId !== req.session.userId)
            return res.status(403).json({ error: 'Access denied.' });
        // Strip internal notes before sending to user
        const { internalNotes, ...safeTicket } = ticket;
        res.json({ ticket: safeTicket });
    } catch (err) {
        console.error('Ticket detail error:', err);
        res.status(500).json({ error: 'Failed to fetch ticket.' });
    }
});
 
// ── User: reply to own open ticket ────────────────────────────────────────
app.post('/api/feedback/:id/reply', requireLogin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message || !String(message).trim())
            return res.status(400).json({ error: 'Reply message is required.' });
        if (String(message).trim().length < 2)
            return res.status(400).json({ error: 'Message too short.' });
 
        const ticket = await getFeedback().findOne({ _id: new ObjectId(req.params.id) });
        if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
        if (ticket.authorId !== req.session.userId)
            return res.status(403).json({ error: 'Not your ticket.' });
        if (ticket.status === 'closed')
            return res.status(403).json({ error: 'This ticket is closed and cannot receive new replies.' });
 
        const reply = {
            authorId:  req.session.userId,
            type:      'user',
            message:   String(message).trim().substring(0, 2000),
            createdAt: new Date(),
        };
 
        // If ticket was resolved and user replies, re-open it
        const newStatus = ticket.status === 'resolved' ? 'open' : ticket.status;
 
        await getFeedback().updateOne(
            { _id: ticket._id },
            { $push: { replies: reply }, $set: { updatedAt: new Date(), status: newStatus } }
        );
        res.json({ success: true, reply });
    } catch (err) {
        console.error('User reply error:', err);
        res.status(500).json({ error: 'Failed to post reply.' });
    }
});
 
// ── Admin: post internal-only note (not visible to user) ──────────────────
app.post('/api/admin/feedback/:id/internal-note', requireAdmin, async (req, res) => {
    try {
        const { message } = req.body;
        if (!message || !String(message).trim())
            return res.status(400).json({ error: 'Note message is required.' });
 
        const note = {
            authorId:  req.session.userId,
            message:   String(message).trim().substring(0, 4000),
            createdAt: new Date(),
        };
 
        const result = await getFeedback().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $push: { internalNotes: note }, $set: { updatedAt: new Date() } }
        );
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
 
app.get('/admin', requireAdmin, (req, res) => {
    res.render('admin', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) });
});
 
app.get('/api/admin/stats', requireAdmin, async (req, res) => {
    try {
        const [userCount, postCount, storyCount, announcementCount, openFeedbackCount] = await Promise.all([
            getUsers().countDocuments(),
            getPosts().countDocuments({ isDeleted: { $ne: true } }),
            getStories().countDocuments({ expiresAt: { $gt: new Date() } }),
            getAnnouncements().countDocuments(),
            // Count both 'new' (never viewed) and 'open' (viewed but unresolved)
            getFeedback().countDocuments({ status: { $in: ['new', 'open'] } })
        ]);
        const bannedCount = await getUsers().countDocuments({ isBanned: true });
        const reportedCount = await getPosts().countDocuments({ 'reports.0': { $exists: true }, isDeleted: { $ne: true } });
        const uptimeSeconds = Math.floor(process.uptime());
        const memUsage = process.memoryUsage();
        res.json({
            userCount, postCount, storyCount, announcementCount, bannedCount, reportedCount,
            openFeedbackCount,
            uptime: uptimeSeconds,
            memory: {
                used: Math.round(memUsage.heapUsed / 1024 / 1024),
                total: Math.round(memUsage.heapTotal / 1024 / 1024)
            },
            serverTime: new Date()
        });
    } catch (e) { res.status(500).json({ error: 'Failed to fetch stats' }); }
});
 
app.get('/api/admin/users', requireAdmin, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 20;
        const search = req.query.search || '';
        const query = search ? { id: { $regex: search, $options: 'i' } } : {};
        const users = await getUsers().find(query, { projection: { password: 0, hint: 0 } })
            .sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray();
        const total = await getUsers().countDocuments(query);
        res.json({ users, total, page, pages: Math.ceil(total / limit) });
    } catch (e) { res.status(500).json({ error: 'Failed to fetch users' }); }
});
 
app.post('/api/admin/users/:userId/ban', requireAdmin, async (req, res) => {
    try {
        const { reason } = req.body;
        await getUsers().updateOne({ id: req.params.userId }, { $set: { isBanned: true, banReason: reason || 'Banned by admin', bannedBy: req.session.userId, bannedAt: new Date() } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to ban user' }); }
});
 
app.post('/api/admin/users/:userId/unban', requireAdmin, async (req, res) => {
    try {
        await getUsers().updateOne({ id: req.params.userId }, { $set: { isBanned: false }, $unset: { banReason: '', bannedBy: '', bannedAt: '' } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to unban user' }); }
});
 
app.post('/api/admin/users/:userId/mute', requireAdmin, async (req, res) => {
    try {
        const { hours = 24, reason } = req.body;
        const mutedUntil = new Date(Date.now() + parseInt(hours) * 60 * 60 * 1000);
        await getUsers().updateOne({ id: req.params.userId }, { $set: { isMuted: true, mutedUntil, muteReason: reason || 'Muted by admin', mutedBy: req.session.userId } });
        res.json({ success: true, mutedUntil });
    } catch (e) { res.status(500).json({ error: 'Failed to mute user' }); }
});
 
app.post('/api/admin/users/:userId/unmute', requireAdmin, async (req, res) => {
    try {
        await getUsers().updateOne({ id: req.params.userId }, { $set: { isMuted: false }, $unset: { mutedUntil: '', muteReason: '', mutedBy: '' } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to unmute user' }); }
});
 
app.post('/api/admin/users/:userId/role', requireAdmin, async (req, res) => {
    try {
        const { role } = req.body;
        if (!['user', 'admin', 'moderator'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
        await getUsers().updateOne({ id: req.params.userId }, { $set: { role } });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to update role' }); }
});
 
app.delete('/api/admin/posts/:id', requireAdmin, async (req, res) => {
    try {
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { isDeleted: true, deletedBy: req.session.userId, deletedAt: new Date() } }
        );
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to delete post' }); }
});

// Clear all reports on a post (dismiss without deleting)
app.delete('/api/admin/posts/:id/reports', requireAdmin, async (req, res) => {
    try {
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: { reports: [], reportsClearedAt: new Date(), reportsClearedBy: req.session.userId } }
        );
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to clear reports' }); }
});
 
app.get('/api/admin/posts', requireAdmin, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = 20;
        const reported = req.query.reported === 'true';
        const query = reported
            ? { 'reports.0': { $exists: true }, isDeleted: { $ne: true } }
            : { isDeleted: { $ne: true } };
        const posts = await getPosts().find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray();
        const total = await getPosts().countDocuments(query);
        res.json({ posts, total, page, pages: Math.ceil(total / limit) });
    } catch (e) { res.status(500).json({ error: 'Failed to fetch posts' }); }
});
 
app.delete('/api/admin/comments/:postId/:cid', requireAdmin, async (req, res) => {
    try {
        await getPosts().updateOne(
            { _id: new ObjectId(req.params.postId) },
            { $pull: { comments: { _id: req.params.cid } } }
        );
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to delete comment' }); }
});
 
// Admin Announcements CRUD
app.post('/api/admin/announcements', requireAdmin, async (req, res) => {
    try {
        const { title, changes, knownIssues, version, tags, media } = req.body;
        if (!title || !changes || !changes.length)
            return res.status(400).json({ error: 'Title and at least one change item are required' });
        // Validate media array (max 10 items, each must have type + url)
        const safeMedia = Array.isArray(media)
            ? media.slice(0, 10).filter(m => m && m.type && m.url)
            : [];
        const doc = {
            title,
            changes: changes.filter(Boolean),
            knownIssues: knownIssues || '',
            version: version || '',
            tags: Array.isArray(tags) ? tags : [],
            media: safeMedia,
            authorId: req.session.userId,
            createdAt: new Date()
        };
        const result = await getAnnouncements().insertOne(doc);
        res.json({ success: true, id: result.insertedId });
    } catch (e) { res.status(500).json({ error: 'Failed to create announcement' }); }
});
 
app.put('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
    try {
        const { title, changes, knownIssues, version, tags, media } = req.body;
        const safeMedia = Array.isArray(media)
            ? media.slice(0, 10).filter(m => m && m.type && m.url)
            : [];
        await getAnnouncements().updateOne(
            { _id: new ObjectId(req.params.id) },
            { $set: {
                title,
                changes: Array.isArray(changes) ? changes.filter(Boolean) : [],
                knownIssues: knownIssues || '',
                version: version || '',
                tags: Array.isArray(tags) ? tags : [],
                media: safeMedia,
                updatedAt: new Date()
            }}
        );
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to update announcement' }); }
});
 
app.delete('/api/admin/announcements/:id', requireAdmin, async (req, res) => {
    try {
        await getAnnouncements().deleteOne({ _id: new ObjectId(req.params.id) });
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: 'Failed to delete announcement' }); }
});

app.get('/about', (req, res) => res.render('about', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));

let cachedUptime = null;
let lastFetchTime = 0;
let rateLimitedUntil = 0;
const CACHE_TTL     = 10 * 60 * 1000;
const RATELIMIT_TTL = 15 * 60 * 1000;

app.get('/api/uptime', async (req, res) => {
    const now = Date.now();

    if (now < rateLimitedUntil) {
        if (cachedUptime) return res.json(cachedUptime);
        return res.status(429).json({ error: 'Rate limited' });
    }

    if (cachedUptime && (now - lastFetchTime < CACHE_TTL)) {
        return res.json(cachedUptime);
    }

    try {
        const response = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                api_key: process.env.UPTIMEROBOT_API_KEY,
                format: 'json',
                logs: 1,
                custom_uptime_ratios: '7-30-45',
                response_times: 1
            })
        });

        if (response.status === 429) {
            rateLimitedUntil = now + RATELIMIT_TTL;
            if (cachedUptime) return res.json(cachedUptime);
            return res.status(429).json({ error: 'Rate limited' });
        }

        const data = await response.json();

        if (data.stat === 'fail') {
            rateLimitedUntil = now + RATELIMIT_TTL;
            if (cachedUptime) return res.json(cachedUptime);
            return res.status(429).json({ error: 'Rate limited' });
        }

        cachedUptime  = data;
        lastFetchTime = now;
        res.json(cachedUptime);

    } catch (error) {
        console.error('Uptime fetch error:', error.message);
        if (cachedUptime) return res.json(cachedUptime);
        return res.status(500).json({ error: 'Failed to fetch' });
    }
});

app.get('/feeds', async (req, res) => {
  const isAdmin = isUserLoggedIn(req) && (await getUsers().findOne({ id: req.session.userId }))?.role === 'admin';
  res.render('feeds', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req), isAdmin });
});

// ── Weather API Route ──────────────────────────────────────────────────────
// Add this block anywhere in server.js (e.g. near the /api/uptime route)
// No extra npm installs needed — uses built-in fetch (Node 18+) + free Open-Meteo

function getAQILabel(aqi) {
    if (aqi === null || aqi === undefined) return 'N/A';
    if (aqi <= 20) return 'Good';
    if (aqi <= 40) return 'Fair';
    if (aqi <= 60) return 'Moderate';
    if (aqi <= 80) return 'Poor';
    if (aqi <= 100) return 'Very Poor';
    return 'Extremely Poor';
}

// Cache: { key: "lat,lon", data: {...}, ts: Date.now() }
const weatherCache = new Map();
const WEATHER_TTL = 10 * 60 * 1000; // 10 minutes

app.get('/api/weather', async (req, res) => {
    try {
        let { lat, lon, city } = req.query;

        // ── 1. Resolve city name → lat/lon via Open-Meteo Geocoding ──────────
        if (city && (!lat || !lon)) {
            const geoRes = await fetch(
                `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
            );
            const geoData = await geoRes.json();
            if (!geoData.results?.length) {
                return res.status(404).json({ error: 'City not found. Try a different spelling.' });
            }
            const r = geoData.results[0];
            lat  = r.latitude;
            lon  = r.longitude;
            city = r.name + (r.country ? ', ' + r.country : '');
        }

        // ── 2. Resolve lat/lon → city name via Nominatim (reverse geocode) ───
        if (!city && lat && lon) {
            try {
                const revRes = await fetch(
                    `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`,
                    { headers: { 'User-Agent': 'FlazOfficial26/1.0 (contact@flazofficial.com)' } }
                );
                const revData = await revRes.json();
                const addr = revData.address || {};
                const place = addr.city || addr.town || addr.village || addr.county || revData.name || 'Unknown';
                city = place + (addr.country ? ', ' + addr.country : '');
            } catch {
                city = 'Your Location';
            }
        }

        if (!lat || !lon) {
            return res.status(400).json({ error: 'Provide lat & lon, or a city name.' });
        }

        // ── 3. Check cache ─────────────────────────────────────────────────────
        const cacheKey = `${parseFloat(lat).toFixed(2)},${parseFloat(lon).toFixed(2)}`;
        const cached = weatherCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < WEATHER_TTL) {
            // Update city name (user may have typed a more specific name)
            return res.json({ ...cached.data, city });
        }

        // ── 4. Fetch current weather from Open-Meteo ──────────────────────────
        const weatherRes = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
            `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,surface_pressure` +
            `&wind_speed_unit=kmh&timezone=auto`
        );
        const weatherData = await weatherRes.json();
        const c = weatherData.current;

        // ── 5. Fetch AQI from Open-Meteo Air Quality API ──────────────────────
        let aqi = null;
        try {
            const aqiRes = await fetch(
                `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=european_aqi`
            );
            const aqiData = await aqiRes.json();
            aqi = aqiData.current?.european_aqi ?? null;
        } catch { /* AQI is optional */ }

        // ── 6. Build response ──────────────────────────────────────────────────
        const data = {
            city,
            temp:        Math.round(c.temperature_2m),
            feelsLike:   Math.round(c.apparent_temperature),
            humidity:    c.relative_humidity_2m,
            wind:        Math.round(c.wind_speed_10m),
            pressure:    Math.round(c.surface_pressure),
            weatherCode: c.weather_code,
            aqi,
            aqiLabel:    getAQILabel(aqi),
        };

        weatherCache.set(cacheKey, { data, ts: Date.now() });
        res.json(data);

    } catch (e) {
        console.error('Weather API error:', e.message);
        res.status(500).json({ error: 'Failed to fetch weather data.' });
    }
});

app.get('/flazai', (req, res) => res.render('flazai', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/feedback', (req, res) => res.render('feedback', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/privacy', (req, res) => res.render('privacy', {
    user: getCurrentUser(req),
    isLoggedIn: isUserLoggedIn(req)
}));