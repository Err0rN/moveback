import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5000);
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/moveback";
const TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || crypto.randomBytes(32).toString("hex");
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "http://localhost:5173";

const app = express();
app.use(express.json({ limit: "64kb" }));
app.use(
  cors((req, cb) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const isSameOrigin =
      Boolean(origin && host) &&
      (origin === `https://${host}` || origin === `http://${host}`);
    if (!origin || origin === ALLOWED_ORIGIN || isSameOrigin) {
      return cb(null, { origin: true });
    }
    return cb(new Error("Origin not allowed"));
  })
);

// --- MongoDB Schemas ---
const customerSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, trim: true, maxlength: 128 },
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    deviceModel: { type: String, default: "Android Device", trim: true, maxlength: 120 },
    status: { type: String, enum: ["PENDING", "ACTIVE", "SUSPENDED"], default: "PENDING" },
    planName: { type: String, default: "", trim: true, maxlength: 40 },
    requestedAt: { type: Date, default: Date.now },
    activatedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const adminConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
});

const Customer = mongoose.model("CustomerSubscription", customerSchema);
const AdminConfig = mongoose.model("AdminConfig", adminConfigSchema);

// --- Helpers ---
function cleanStr(value, maxLen = 120) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyScryptPassword(password, storedHash) {
  const [salt, originalHex] = String(storedHash).split(":");
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function verifyEnvPassword(input, expected) {
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function signToken() {
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", exp: Date.now() + 12 * 60 * 60 * 1000 })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", TOKEN_SECRET).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed.role === "admin" && typeof parsed.exp === "number" && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!verifyToken(token)) {
    return res.status(401).json({ error: "Admin authentication required." });
  }
  return next();
}

async function expireIfNeeded(doc) {
  if (doc && doc.status === "ACTIVE" && doc.expiresAt && doc.expiresAt.getTime() <= Date.now()) {
    doc.status = "SUSPENDED";
    await doc.save();
  }
  return doc;
}

// --- Public Mobile App Subscription Routes ---
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, dbConnected: mongoose.connection.readyState === 1 });
});

app.post("/api/subscriptions/request", async (req, res) => {
  try {
    const deviceId = cleanStr(req.body?.deviceId, 128).toUpperCase();
    const customerName = cleanStr(req.body?.customerName, 120);
    const phone = cleanStr(req.body?.phone, 32);
    const deviceModel = cleanStr(req.body?.deviceModel, 120) || "Android Device";

    if (!deviceId || !customerName) {
      return res.status(400).json({ error: "Device ID and Customer Name are required." });
    }

    let customer = await Customer.findOne({ deviceId });
    await expireIfNeeded(customer);

    if (!customer) {
      customer = await Customer.create({
        deviceId,
        customerName,
        phone,
        deviceModel,
        status: "PENDING",
        requestedAt: new Date(),
      });
    } else {
      customer.customerName = customerName;
      if (phone) customer.phone = phone;
      customer.deviceModel = deviceModel;
      if (customer.status !== "ACTIVE") {
        customer.status = "PENDING";
        customer.requestedAt = new Date();
      }
      await customer.save();
    }

    return res.json({
      deviceId: customer.deviceId,
      customerName: customer.customerName,
      status: customer.status,
      planName: customer.planName || "",
      expiresAtMillis: customer.expiresAt ? customer.expiresAt.getTime() : 0,
      message:
        customer.status === "ACTIVE"
          ? "Device is already active."
          : "Activation request submitted. Waiting for admin approval.",
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to save activation request." });
  }
});

app.get("/api/subscriptions/status", async (req, res) => {
  try {
    const deviceId = cleanStr(req.query?.deviceId, 128).toUpperCase();
    if (!deviceId) {
      return res.status(400).json({ error: "deviceId query parameter is required." });
    }

    const customer = await Customer.findOne({ deviceId });
    if (!customer) {
      return res.json({ status: "NONE", customerName: "", planName: "", expiresAtMillis: 0 });
    }

    await expireIfNeeded(customer);
    return res.json({
      status: customer.status,
      customerName: customer.customerName,
      planName: customer.planName || "",
      expiresAtMillis: customer.expiresAt ? customer.expiresAt.getTime() : 0,
    });
  } catch {
    return res.status(500).json({ error: "Failed to check subscription status." });
  }
});

// --- Admin Authentication Routes ---
app.get("/api/admin/auth/status", async (_req, res) => {
  const envPass = cleanStr(process.env.ADMIN_PASSWORD, 128);
  if (envPass) {
    return res.json({ needsBootstrap: false });
  }
  const existing = await AdminConfig.findOne({ key: "primary_admin" });
  return res.json({ needsBootstrap: !existing });
});

app.post("/api/admin/auth/bootstrap", async (req, res) => {
  const envPass = cleanStr(process.env.ADMIN_PASSWORD, 128);
  if (envPass) {
    return res.status(403).json({ error: "Admin password is already configured on server." });
  }
  const existing = await AdminConfig.findOne({ key: "primary_admin" });
  if (existing) {
    return res.status(409).json({ error: "Admin account is already set up. Please sign in." });
  }
  const password = cleanStr(req.body?.password, 128);
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }
  await AdminConfig.create({ key: "primary_admin", passwordHash: hashPassword(password) });
  return res.json({ token: signToken() });
});

app.post("/api/admin/auth/login", async (req, res) => {
  const password = cleanStr(req.body?.password, 128);
  if (!password) {
    return res.status(400).json({ error: "Password is required." });
  }
  const envPass = cleanStr(process.env.ADMIN_PASSWORD, 128);
  if (envPass) {
    if (!verifyEnvPassword(password, envPass)) {
      return res.status(401).json({ error: "Invalid admin password." });
    }
    return res.json({ token: signToken() });
  }
  const existing = await AdminConfig.findOne({ key: "primary_admin" });
  if (!existing || !verifyScryptPassword(password, existing.passwordHash)) {
    return res.status(401).json({ error: "Invalid admin password." });
  }
  return res.json({ token: signToken() });
});

// --- Protected Admin Portal Routes ---
app.get("/api/admin/customers", requireAdminAuth, async (_req, res) => {
  try {
    const docs = await Customer.find().sort({ updatedAt: -1 });
    await Promise.all(docs.map((d) => expireIfNeeded(d)));

    const stats = {
      total: docs.length,
      active: docs.filter((c) => c.status === "ACTIVE").length,
      pending: docs.filter((c) => c.status === "PENDING").length,
      suspended: docs.filter((c) => c.status === "SUSPENDED").length,
    };

    return res.json({ stats, customers: docs });
  } catch {
    return res.status(500).json({ error: "Failed to load customers." });
  }
});

app.post("/api/admin/customers/:id/activate", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const rawDays = Number(req.body?.planDays ?? 365);
    const planDays = Number.isFinite(rawDays) && rawDays >= 0 ? rawDays : 365;
    const planName =
      cleanStr(req.body?.planName, 40) ||
      (planDays === 0 ? "Lifetime" : planDays <= 31 ? "Monthly" : "Yearly");

    const now = new Date();
    const expiresAt = planDays === 0 ? null : new Date(now.getTime() + planDays * 86_400_000);

    const updated = await Customer.findByIdAndUpdate(
      id,
      { status: "ACTIVE", planName, activatedAt: now, expiresAt },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: "Customer not found." });
    return res.json({ customer: updated });
  } catch {
    return res.status(500).json({ error: "Failed to activate customer." });
  }
});

app.post("/api/admin/customers/:id/deactivate", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const updated = await Customer.findByIdAndUpdate(
      id,
      { status: "SUSPENDED" },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: "Customer not found." });
    return res.json({ customer: updated });
  } catch {
    return res.status(500).json({ error: "Failed to suspend customer." });
  }
});

app.delete("/api/admin/customers/:id", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const deleted = await Customer.findByIdAndDelete(id);
    if (!deleted) return res.status(404).json({ error: "Customer not found." });
    return res.json({ deletedId: id });
  } catch {
    return res.status(500).json({ error: "Failed to delete customer." });
  }
});

// Serve production React build when present
const distDir = path.resolve(__dirname, "dist");
if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

mongoose
  .connect(MONGODB_URI)
  .then(() => {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`MoveBack Admin Server running on http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err.message);
    process.exit(1);
  });
