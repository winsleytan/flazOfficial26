const { MongoClient, ServerApiVersion } = require('mongodb');
const uri = "mongodb+srv://flaschon1111_db_user:TUHvbGnC3AVIN1F1@flazofficialdb.fq8jbs8.mongodb.net/?appName=flazOfficialDB";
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
    db = client.db("webDB");
    users = db.collection("users");

    // Send a ping to confirm a successful connection
    await client.db("admin").command({ ping: 1 });
    console.log("Pinged your deployment. You successfully connected to MongoDB!");

  } catch (err) {
    console.error("MongoDB Connection Error:", err.message);
  }
}

function getUsers() {
  if (!db) throw new Error("Database not connected.");
  return db.collection("users");
}

module.exports = {
  connectDB,
  getUsers,
};