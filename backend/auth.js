const crypto = require("node:crypto");
const { promisify } = require("node:util");
const mongoose = require("mongoose");

const scrypt = promisify(crypto.scrypt);
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");
const User = mongoose.model("User", new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["Administrator", "Investigator", "Viewer"], required: true },
}));
const Session = mongoose.model("Session", new mongoose.Schema({
  _id: String,
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  expiresAt: { type: Date, expires: 0, required: true },
}));
const lifetime = 8 * 60 * 60 * 1000;

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

async function createUser(email, password, role) {
  if (typeof email !== "string" || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email.trim()) ||
      typeof password !== "string" || password.length < 12 || password.length > 128 ||
      !["Administrator", "Investigator", "Viewer"].includes(role)) {
    throw new RangeError("Provide a valid email, role and password of 12–128 characters");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await scrypt(password, salt, 64);
  return User.create({ email: email.trim().toLowerCase(), passwordHash: salt + ":" + hash.toString("hex"), role });
}

function sessionToken(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)forensight_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function configureAuth(app, origin) {
  const cookie = { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" };
  const attempts = new Map();

  app.use("/api", (req, res, next) => {
    const source = req.get("origin");
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) &&
        (cookie.secure || source) && source !== origin) {
      return res.status(403).json({ message: "Origin is not allowed" });
    }
    next();
  });
  app.post("/api/auth/login", async (req, res) => {
    const now = Date.now();
    for (const [address, entry] of attempts) {
      if (entry.until <= now) attempts.delete(address);
    }
    const limiter = attempts.get(req.ip) || { count: 0, until: now + 60_000 };
    if (limiter.count >= 8 || (!attempts.has(req.ip) && attempts.size >= 10_000)) {
      return res.status(429).json({ message: "Too many sign-in attempts" });
    }
    limiter.count++;
    attempts.set(req.ip, limiter);
    const { email, password } = req.body || {};
    if (typeof email !== "string" || email.length > 254 || typeof password !== "string" || password.length > 128) {
      return res.status(400).json({ message: "Invalid login request" });
    }
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash");
    const [salt, expected] = user?.passwordHash.split(":") || ["00000000000000000000000000000000", "0".repeat(128)];
    const actual = await scrypt(password, salt, 64);
    if (!crypto.timingSafeEqual(actual, Buffer.from(expected, "hex")) || !user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }
    const token = crypto.randomBytes(32).toString("hex");
    await Session.create({ _id: digest(token), user: user._id, expiresAt: new Date(now + lifetime) });
    res.cookie("forensight_session", token, { ...cookie, maxAge: lifetime });
    res.json(publicUser(user));
  });
  app.use("/api", async (req, res, next) => {
    const token = sessionToken(req);
    const session = token && await Session.findOne({ _id: digest(token), expiresAt: { $gt: new Date() } }).populate("user");
    if (!session?.user) return res.status(401).json({ message: "Sign in required" });
    req.user = session.user;
    next();
  });
  app.get("/api/auth/me", (req, res) => res.json(publicUser(req.user)));
  app.post("/api/auth/logout", async (req, res) => {
    await Session.deleteOne({ _id: digest(sessionToken(req)) });
    res.clearCookie("forensight_session", cookie).sendStatus(204);
  });
  app.get("/api/users", async (req, res) => {
    if (req.user.role !== "Administrator") return res.sendStatus(403);
    res.json((await User.find().sort({ email: 1 })).map(publicUser));
  });
  app.post("/api/users", async (req, res) => {
    if (req.user.role !== "Administrator") return res.sendStatus(403);
    try {
      const { email, password, role } = req.body || {};
      res.status(201).json(publicUser(await createUser(email, password, role)));
    } catch (error) {
      if (error instanceof RangeError) return res.status(400).json({ message: error.message });
      if (error.code === 11000) return res.status(409).json({ message: "Account already exists" });
      throw error;
    }
  });
  app.use("/api", (req, res, next) => {
    if (req.user.role === "Viewer" && !["GET", "HEAD"].includes(req.method)) {
      return res.status(403).json({ message: "Viewer access is read-only" });
    }
    next();
  });
}

module.exports = { configureAuth, createUser, User };
