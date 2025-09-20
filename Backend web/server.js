const express = require("express");
const mysql = require("mysql2");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const bodyParser = require("body-parser");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(bodyParser.json());

const JWT_SECRET = "my_secret_key";

// // ✅ DB Connection
// const db = mysql.createConnection({
//   host: "database-1.cfm0aa8k2820.eu-north-1.rds.amazonaws.com",
//   user: "admin",
//   password: "axdf901786",
//   database: "muzzdatabase",
//   connectTimeout: 10000 // optional
// });

// // Test DB connection
// db.query("SELECT NOW()", (err, result) => {
//   if (err) console.error("❌ DB Connection Error:", err);
//   else console.log("✅ DB Connected:", result[0]);
// });

const db = mysql.createPool({
  host: "database-1.cfm0aa8k2820.eu-north-1.rds.amazonaws.com",
  user: "admin",
  password: "axdf901786",
  database: "muzzdatabase",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});



// Test DB connection
db.query("SELECT NOW()", (err, result) => {
  if (err) console.error("❌ DB Connection Error:", err);
  else console.log("✅ DB Connected:", result[0]);
});

// Middleware
function authenticateToken(req, res, next) {
  const token = req.headers["authorization"]?.split(" ")[1];
  if (!token) return res.status(401).json({ message: "No token provided" });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ message: "Invalid token" });
    req.user = user;
    next();
  });
}

// ✅ Signup
app.post("/signup", async (req, res) => {
  const { name, email, password, city } = req.body;
  const hashed = await bcrypt.hash(password, 10);

  db.query("SELECT id FROM users WHERE email=?", [email], (err, result) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    if (result.length > 0) return res.status(400).json({ message: "Email exists" });

    db.query(
      "INSERT INTO users (name, email, password, city) VALUES (?, ?, ?, ?)",
      [name, email, hashed, city],
      (err) => {
        if (err) return res.status(500).json({ message: "DB Error", error: err });
        res.json({ message: "Signup successful" });
      }
    );
  });
});

// ✅ Login
app.post("/login", (req, res) => {
  const { email, password } = req.body;
  db.query("SELECT * FROM users WHERE email=?", [email], async (err, result) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    if (result.length === 0) return res.status(404).json({ message: "User not found" });

    const user = result[0];
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ message: "Invalid credentials" });

    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: "1h" });
    res.json({ message: "Login successful", token, userId: user.id });
  });
});

// ✅ Get Profile
app.get("/profile/:id", authenticateToken, (req, res) => {
  const userId = req.params.id;
  const sql = `
    SELECT id, name, email, city, age, gender, height, education, work, interests
    FROM users WHERE id = ?
  `;
  db.query(sql, [userId], (err, results) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    if (results.length === 0) return res.status(404).json({ message: "User not found" });
    res.json(results[0]);
  });
});

// ✅ Update Profile
app.put("/update-profile", authenticateToken, (req, res) => {
  const { name, city, age, gender, height, education, work, interests } = req.body;
  const sql = `
    UPDATE users 
    SET name=?, city=?, age=?, gender=?, height=?, education=?, work=?, interests=? 
    WHERE id=?
  `;
  db.query(sql, [name, city, age, gender, height, education, work, interests, req.user.id], (err, result) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    res.json({ message: "Profile updated", result });
  });
});

// ✅ Get all users except logged-in user
app.get("/users", authenticateToken, (req, res) => {
  const sql = `
    SELECT id, name, email, city, age, gender, height, education, work, interests
    FROM users
    WHERE id != ?
    ORDER BY id DESC
  `;
  db.query(sql, [req.user.id], (err, result) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });

    const users = result.map(u => ({ ...u, id: Number(u.id) }));
    res.json(users);
  });
});

// ✅ Like
app.post("/like", authenticateToken, (req, res) => {
  const { likedUserId } = req.body;
  db.query("INSERT INTO likes (user_id, liked_user_id) VALUES (?, ?)", [req.user.id, likedUserId], (err) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    res.json({ message: "User liked" });
  });
});

// ✅ Matches
app.get("/matches", authenticateToken, (req, res) => {
  const userId = req.user.id;

  const sql = `
    SELECT u.id, u.name, u.email, u.city, u.age, u.gender, u.height, education, work, interests
    FROM likes l1
    JOIN likes l2 ON l1.user_id = l2.liked_user_id AND l1.liked_user_id = l2.user_id
    JOIN users u ON u.id = l2.user_id
    WHERE l1.user_id = ?
  `;

  db.query(sql, [userId], (err, results) => {
    if (err) {
      console.error("Matches Query Error:", err);
      return res.status(500).json({ message: "DB Error on matches", error: err.message });
    }
    res.json(results);
  });
});

// ✅ Messages
app.post("/messages/:id", authenticateToken, (req, res) => {
  const receiverId = req.params.id;
  const { message } = req.body;
  db.query(
    "INSERT INTO messages (sender_id, receiver_id, message) VALUES (?, ?, ?)",
    [req.user.id, receiverId, message],
    (err) => {
      if (err) return res.status(500).json({ message: "DB Error", error: err });
      res.json({ message: "Message sent" });
    }
  );
});

app.get("/messages/:id", authenticateToken, (req, res) => {
  const chatUser = req.params.id;
  db.query(
    `SELECT * FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY created_at`,
    [req.user.id, chatUser, chatUser, req.user.id],
    (err, result) => {
      if (err) return res.status(500).json({ message: "DB Error", error: err });
      res.json(result);
    }
  );
});

// ✅ Test DB
app.get("/test-db", (req, res) => {
  db.query("SELECT NOW()", (err, result) => {
    if (err) return res.status(500).json({ message: "DB Error", error: err });
    res.json({ message: "✅ DB Connected", time: result });
  });
});

app.listen(3000, () => console.log("🚀 Server running at http://localhost:3000"));
