require('dotenv').config();
const { ObjectId } = require('mongodb');
const session = require('express-session'); //save user sessions

const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const {
    connectDB,
    getUsers
} = require('./db');

const express = require('express');
const app = express();
app.set('view engine', 'ejs');
app.use(express.json()); // For parsing application/json
app.use(express.urlencoded({ extended: true }));
const path = require('path');
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
    secret: process.env.SESSION_SECRET, 
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } 
}));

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

// homepage route
app.get('/', (req, res) => {
    const userId = req.query.id || "Guest";
    res.render('index', { user: userId, isLoggedIn: userId !== "Guest" });
});

// coming soon route
app.get('/comingSoon', (req, res) => {
    res.render('comingSoon');
});

// Login routes
app.get('/login', (req, res) => res.render('login'));
app.post('/login', async (req, res) => {
    try {
        const { id, password } = req.body;
        
        // Ensure we actually received data before querying the database
        if (!id || !password) {
            return res.status(400).send("Wrong ID or password.");
            console.log(error);
        }

        const user = await getUsers().findOne({ id, password });
        
        if (user) {
            res.redirect(`/?id=${user.id}`);
        } else {
            // Send an error message back to the browser
            res.status(401).send("Login failed. Invalid ID or password.");
        }
    } catch (error) {
        console.error("Login Error Details:", error.message);
        res.status(500).send("Internal Server Error: " + error.message);
    }
});

// Logout route
app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.redirect('/');
    });
});

// About page route
app.get('/about', (req, res) => {
    // 1. Check the URL query, then the session, then default to Guest
    let userId = req.query.id || req.session.userId || "Guest";

    // 2. Save the current ID to the session so it's "remembered" for the next page[cite: 9]
    if (userId !== "Guest") {
        req.session.userId = userId;
    }
    res.render('about', { 
        user: userId, 
        isLoggedIn: userId !== "Guest" 
    });
});

// Announcements page route
app.get('/announcements', (req, res) => {
    // 1. Check the URL query, then the session, then default to Guest
    let userId = req.query.id || req.session.userId || "Guest";

    // 2. Save the current ID to the session so it's "remembered" for the next page[cite: 9]
    if (userId !== "Guest") {
        req.session.userId = userId;
    }
    res.render('announcements', { 
        user: userId, 
        isLoggedIn: userId !== "Guest" 
    });
});