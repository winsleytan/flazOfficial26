const { MongoClient, ServerApiVersion } = require('mongodb');
const uri = process.env.MONGO_URI;
if (!uri) throw new Error("MONGO_URI is not defined. Refer to .env file.");

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

let db;
let users, chats, posts, stories, announcements, feedback;

async function connectDB() {
  try {
    await client.connect();
    db = client.db("webDB");
    users         = db.collection("users");
    chats         = db.collection("chats");
    posts         = db.collection("posts");
    stories       = db.collection("stories");
    announcements = db.collection("announcements");
    feedback      = db.collection("feedback");

    // Create indexes for performance
    await posts.createIndex({ createdAt: -1 });
    await posts.createIndex({ userId: 1 });
    await stories.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // TTL index
    await announcements.createIndex({ createdAt: -1 });
    await feedback.createIndex({ createdAt: -1 });
    await feedback.createIndex({ status: 1 });

    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");
  } catch (err) {
    console.error("MongoDB Connection Error:", err.message);
  }
}

function getUsers()         { if (!db) throw new Error("Database not connected."); return db.collection("users"); }
function getChats()         { if (!db) throw new Error("Database not connected."); return db.collection("chats"); }
function getPosts()         { if (!db) throw new Error("Database not connected."); return db.collection("posts"); }
function getStories()       { if (!db) throw new Error("Database not connected."); return db.collection("stories"); }
function getAnnouncements() { if (!db) throw new Error("Database not connected."); return db.collection("announcements"); }
function getFeedback()      { if (!db) throw new Error("Database not connected."); return db.collection("feedback"); }
// NEW — generic accessor used by the Study module (study_* collections)
function getCollection(name) { if (!db) throw new Error("Database not connected."); return db.collection(name); }

module.exports = { connectDB, getUsers, getChats, getPosts, getStories, getAnnouncements, getFeedback, getCollection };
