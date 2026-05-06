require('dotenv').config();
const { ObjectId } = require('mongodb');
const session = require('express-session');
const crypto  = require('crypto');

const cors = require('cors');
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const {
    connectDB,
    getUsers,
    getChats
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
        if (!id || !password) return res.render('login', { user: "Guest", isLoggedIn: false, errorMessage: "Please enter both ID and password.", successMessage: null });
        const userCollection = getUsers();
        const dbUser = await userCollection.findOne({ id });
        if (!dbUser || dbUser.password !== password) return res.render('login', { user: "Guest", isLoggedIn: false, errorMessage: "Login failed. Invalid ID or password.", successMessage: null });
        req.session.userId = dbUser.id;
        res.redirect('/');
    } catch (error) {
        console.error("Login Error:", error.message);
        res.render('login', { user: "Guest", isLoggedIn: false, errorMessage: "Something went wrong. Please try again.", successMessage: null });
    }
});

app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

app.get('/register', (req, res) => res.render('register', {
    user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req),
    errorMessage: null, successMessage: null
}));

app.post('/register', async (req, res) => {
    const renderError = (msg) => res.render('register', { user: "Guest", isLoggedIn: false, errorMessage: msg, successMessage: null });
    try {
        const { id, password, confirmPassword } = req.body;
        const hint = req.body['psw-hint'];
        if (!id || !password || !confirmPassword || !hint) return renderError("Please fill in all fields.");
        if (password !== confirmPassword) return renderError("Passwords do not match.");
        if (password.length < 6) return renderError("Password must be at least 6 characters.");
        const userCollection = getUsers();
        const existingUser = await userCollection.findOne({ id });
        if (existingUser) return renderError("That ID is already taken. Please choose another.");
        await userCollection.insertOne({ id, password, hint, role: "user", createdAt: new Date() });
        res.render('login', { user: "Guest", isLoggedIn: false, errorMessage: null, successMessage: "Account created! You can now log in." });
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
            if (!id) return renderReset({ errorMessage: "Please enter your ID." });
            const dbUser = await userCollection.findOne({ id });
            if (!dbUser) return renderReset({ errorMessage: "No account found with that ID." });
            return renderReset({ hint: dbUser.hint, userId: id });
        }
        if (!id || !newPassword || !confirmPassword) return renderReset({ errorMessage: "Please fill in all fields." });
        if (newPassword !== confirmPassword) return renderReset({ errorMessage: "Passwords do not match.", userId: id });
        if (newPassword.length < 6) return renderReset({ errorMessage: "Password must be at least 6 characters.", userId: id });
        const dbUser = await userCollection.findOne({ id });
        if (!dbUser) return renderReset({ errorMessage: "No account found with that ID." });
        if (dbUser.hint.toLowerCase().trim() !== hintAnswer.toLowerCase().trim()) {
            return renderReset({ errorMessage: "Incorrect hint answer. Please try again.", hint: dbUser.hint, userId: id });
        }
        await userCollection.updateOne({ id }, { $set: { password: newPassword } });
        res.render('login', { user: "Guest", isLoggedIn: false, errorMessage: null, successMessage: "Password reset successful! You can now log in." });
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



app.get('/about', (req, res) => res.render('about', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/announcements', (req, res) => res.render('announcements', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/feeds', (req, res) => res.render('feeds', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/flazai', (req, res) => res.render('flazai', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));
app.get('/feedback', (req, res) => res.render('feedback', { user: getCurrentUser(req), isLoggedIn: isUserLoggedIn(req) }));