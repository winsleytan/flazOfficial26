require('dotenv').config();
const { ObjectId } = require('mongodb');
const session = require('express-session');

const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const {
    connectDB,
    getUsers
} = require('./db');

const express = require('express');
const app = express();
app.set('view engine', 'ejs');
app.use(express.json());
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

// SECURITY MIDDLEWARE: Block any id query parameters
app.use((req, res, next) => {
    if (req.query.id) {
        delete req.query.id;
    }
    next();
});

// Helper functions - session is the only source of truth
function getCurrentUser(req) {
    return req.session.userId || "Guest";
}

function isUserLoggedIn(req) {
    return req.session.userId !== undefined && req.session.userId !== null;
}

// Homepage route
app.get('/', (req, res) => {
    res.render('index', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});

// Coming soon route
app.get('/comingSoon', (req, res) => {
    res.render('comingSoon');
});

// Login GET route
app.get('/login', (req, res) => {
    res.render('login', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req),
        errorMessage: null,
        successMessage: null
    });
});

// Login POST route
app.post('/login', async (req, res) => {
    try {
        const { id, password } = req.body;

        // Validate input
        if (!id || !password) {
            return res.render('login', {
                user: "Guest",
                isLoggedIn: false,
                errorMessage: "Please enter both ID and password.",
                successMessage: null
            });
        }

        // Query database
        const userCollection = getUsers();
        const dbUser = await userCollection.findOne({ id: id });

        // Verify user exists and password matches
        if (!dbUser || dbUser.password !== password) {
            return res.render('login', {
                user: "Guest",
                isLoggedIn: false,
                errorMessage: "Login failed. Invalid ID or password.",
                successMessage: null
            });
        }

        // Login successful - store in session only
        req.session.userId = dbUser.id;
        res.redirect('/');

    } catch (error) {
        console.error("Login Error:", error.message);
        res.render('login', {
            user: "Guest",
            isLoggedIn: false,
            errorMessage: "Something went wrong. Please try again.",
            successMessage: null
        });
    }
});

// Logout route
app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.redirect('/');
    });
});

// Register GET route
app.get('/register', (req, res) => {
    res.render('register', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req),
        errorMessage: null,
        successMessage: null
    });
});

// Register POST route
app.post('/register', async (req, res) => {
    const renderError = (msg) => res.render('register', {
        user: "Guest",
        isLoggedIn: false,
        errorMessage: msg,
        successMessage: null
    });

    try {
        const { id, password, confirmPassword } = req.body;
        const hint = req.body['psw-hint'];

        // Validate all fields are filled
        if (!id || !password || !confirmPassword || !hint) {
            return renderError("Please fill in all fields.");
        }

        // Check passwords match
        if (password !== confirmPassword) {
            return renderError("Passwords do not match.");
        }

        // Check password length
        if (password.length < 6) {
            return renderError("Password must be at least 6 characters.");
        }

        const userCollection = getUsers();

        // Check if ID is already taken
        const existingUser = await userCollection.findOne({ id: id });
        if (existingUser) {
            return renderError("That ID is already taken. Please choose another.");
        }

        // Insert new user with role: "user"
        await userCollection.insertOne({
            id: id,
            password: password,
            hint: hint,
            role: "user",
            createdAt: new Date()
        });

        // Redirect to login with success
        res.render('login', {
            user: "Guest",
            isLoggedIn: false,
            errorMessage: null,
            successMessage: "Account created! You can now log in."
        });

    } catch (error) {
        console.error("Register Error:", error.message);
        renderError("Something went wrong. Please try again.");
    }
});

// Reset Password GET route
app.get('/reset', (req, res) => {
    res.render('resetpsw', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req),
        errorMessage: null,
        successMessage: null,
        hint: null,
        userId: null
    });
});

// Reset Password POST route (handles both Step 1 and Step 2)
app.post('/reset', async (req, res) => {
    const { id, hintAnswer, newPassword, confirmPassword } = req.body;

    const renderReset = (opts) => res.render('resetpsw', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req),
        errorMessage: null,
        successMessage: null,
        hint: null,
        userId: null,
        ...opts
    });

    try {
        const userCollection = getUsers();

        // --- STEP 1: ID submitted, no hintAnswer yet → look up and show hint ---
        if (!hintAnswer) {
            if (!id) {
                return renderReset({ errorMessage: "Please enter your ID." });
            }

            const dbUser = await userCollection.findOne({ id: id });
            if (!dbUser) {
                return renderReset({ errorMessage: "No account found with that ID." });
            }

            return renderReset({ hint: dbUser.hint, userId: id });
        }

        // --- STEP 2: Hint answer + new password submitted ---
        if (!id || !newPassword || !confirmPassword) {
            return renderReset({ errorMessage: "Please fill in all fields." });
        }

        if (newPassword !== confirmPassword) {
            return renderReset({ errorMessage: "Passwords do not match.", userId: id });
        }

        if (newPassword.length < 6) {
            return renderReset({ errorMessage: "Password must be at least 6 characters.", userId: id });
        }

        const dbUser = await userCollection.findOne({ id: id });
        if (!dbUser) {
            return renderReset({ errorMessage: "No account found with that ID." });
        }

        // Verify hint answer
        if (dbUser.hint.toLowerCase().trim() !== hintAnswer.toLowerCase().trim()) {
            return renderReset({
                errorMessage: "Incorrect hint answer. Please try again.",
                hint: dbUser.hint,
                userId: id
            });
        }

        // Update password
        await userCollection.updateOne({ id: id }, { $set: { password: newPassword } });

        // Success — redirect to login
        res.render('login', {
            user: "Guest",
            isLoggedIn: false,
            errorMessage: null,
            successMessage: "Password reset successful! You can now log in."
        });

    } catch (error) {
        console.error("Reset Error:", error.message);
        renderReset({ errorMessage: "Something went wrong. Please try again." });
    }
});

// About page route
app.get('/about', (req, res) => {
    res.render('about', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});

// Announcements page route
app.get('/announcements', (req, res) => {
    res.render('announcements', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});

// Feeds page route
app.get('/feeds', (req, res) => {
    res.render('feeds', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});

// FlazAI page route
app.get('/flazai', (req, res) => {
    res.render('flazai', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});

// Feedback page route
app.get('/feedback', (req, res) => {
    res.render('feedback', {
        user: getCurrentUser(req),
        isLoggedIn: isUserLoggedIn(req)
    });
});