const { MongoClient, ServerApiVersion } = require('mongodb');
const uri = process.env.MONGO_URI;
if (!uri) throw new Error("MONGO_URI is not defined. Refer to .env file.");

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

let db;
let users;


async function connectDB() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    await client.connect();
    db = client.db("flazOfficialDB");
    users = db.collection("users");

    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");

  } catch (err) {
    console.log("Disconnected from MongoDB due to error");
  }
}

function getUsers() {
  if (!db) throw new Error("Database not connected. Call connectDB() first.");
  return db.collection("users");
}

module.exports = {
  connectDB,
  getUsers,
};