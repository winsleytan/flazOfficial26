const { ObjectId } = require('mongodb');

const {
    connectDB,
    getUsers
} = require('./db');

const express = require('express');
const app = express();
const port = process.env.PORT || 3000;

app.get('/login', (req, res) => res.render('login'));
app.post('/login', async (req, res) => {
    const { id, password } = req.body;
    const users = await getUsers().findOne({ id, password });
    if (users) {
        alert("Login successful!");
        res.redirect('/home');
    }else {
        alert("Login failed. Please try again.");
    }
});



connectDB().then(() => {
    app.listen(port, () => console.log(`Server running on http://localhost:${port}`));
});