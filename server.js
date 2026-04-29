require('dotenv').config();
const { ObjectId } = require('mongodb');


const {
    connectDB,
    getUsers
} = require('./db');

const express = require('express');
const app = express();
app.use(express.json()); // For parsing application/json
app.use(express.urlencoded({ extended: true }));

const port = process.env.PORT || 3000;

connectDB();

app.get('/', (req, res) => {
  res.send('API is running successfully!');
});

// Login routes
app.get('/login', (req, res) => res.render('login'));
app.post('/login', async (req, res) => {
    try {
        const { id, password } = req.body;
        
        // Ensure we actually received data before querying the database
        if (!id || !password) {
            return res.status(400).send("Please provide both ID and password.");
        }

        const users = await getUsers().findOne({ id, password });
        
        if (users) {
            res.redirect('/home');
        } else {
            // Send an error message back to the browser
            res.status(401).send("Login failed. Invalid ID or password.");
        }
    } catch (error) {
        console.error("Login Error Details:", error.message);
        res.status(500).send("Internal Server Error: " + error.message);
    }
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});