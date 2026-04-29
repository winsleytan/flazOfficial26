const { ObjectId } = require('mongodb');
require('dotenv').config();

const {
    connectDB,
    login, 
} = require('./db');

const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

app.get('/login', (req, res) => res.render('login'));
app.post('/login', async (req, res) => {
    const { id, password } = req.body;
    const user = await login(id, password);
    if (user) {
        alert("Login successful!");
    }else {
        alert("Login failed. Please try again.");
    }
});



connectDB().then(() => {
    app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
});