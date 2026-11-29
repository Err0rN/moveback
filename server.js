import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import nodemailer from "nodemailer";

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
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, default: "", trim: true, maxlength: 32 },
    deviceModel: { type: String, default: "Android Device", trim: true, maxlength: 120 },
    paymentStatus: { type: String, enum: ["UNPAID", "PAID"], default: "UNPAID" },
    status: { type: String, enum: ["PENDING", "ACTIVE", "SUSPENDED"], default: "PENDING" },
    planName: { type: String, default: "", trim: true, maxlength: 40 },
    activationCodeHash: { type: String, default: "" },
    activationCodeHint: { type: String, default: "" },
    codeUsed: { type: Boolean, default: false },
    codeGeneratedAt: { type: Date, default: null },
    failedVerifyCount: { type: Number, default: 0 },
    verifyLockedUntil: { type: Date, default: null },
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

const portalSettingsSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  autoEmailOnPaid: { type: Boolean, default: false },
  autoApproveOnRequest: { type: Boolean, default: false },
});

const apkReleaseSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    mode: { type: String, enum: ["gridfs", "url"], required: true },
    version: { type: String, default: "1.0.0", trim: true, maxlength: 40 },
    notes: { type: String, default: "", trim: true, maxlength: 500 },
    filename: { type: String, default: "MoveBack-latest.apk", trim: true, maxlength: 140 },
    sizeBytes: { type: Number, default: 0 },
    gridFsFileId: { type: mongoose.Schema.Types.ObjectId, default: null },
    externalUrl: { type: String, default: "", trim: true, maxlength: 1000 },
    githubRepo: { type: String, default: "", trim: true, maxlength: 200 },
  },
  { timestamps: true }
);

const Customer = mongoose.model("CustomerSubscription", customerSchema);
const AdminConfig = mongoose.model("AdminConfig", adminConfigSchema);
const PortalSettings = mongoose.model("PortalSettings", portalSettingsSchema);
const ApkRelease = mongoose.model("ApkRelease", apkReleaseSchema);

// --- Helpers ---
function cleanStr(value, maxLen = 120) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateDeviceActivationCode() {
  const bytes = crypto.randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `MB-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function normalizeCode(raw) {
  return cleanStr(raw, 32).toUpperCase().replace(/[^A-Z0-9-]/g, "");
}

function hashActivationCode(deviceId, code) {
  return crypto.createHash("sha256").update(`${deviceId}::${code}`).digest("hex");
}

function isSmtpConfigured() {
  return Boolean(cleanStr(process.env.SMTP_USER, 160) && cleanStr(process.env.SMTP_PASS, 256));
}

async function sendActivationEmail({ toEmail, customerName, deviceId, deviceModel, code }) {
  if (!isSmtpConfigured()) {
    return { sent: false, reason: "SMTP credentials not configured on server." };
  }
  if (!toEmail || !isValidEmail(toEmail)) {
    return { sent: false, reason: "Customer email address is missing or invalid." };
  }

  const host = cleanStr(process.env.SMTP_HOST, 120) || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const user = cleanStr(process.env.SMTP_USER, 160);
  const pass = cleanStr(process.env.SMTP_PASS, 256).replace(/\s+/g, "");
  const from = cleanStr(process.env.SMTP_FROM, 160) || user;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    family: 4,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from,
    to: toEmail,
    subject: "MoveBack Lifetime Activation Code",
    text: [
      `Hello ${customerName},`,
      "",
      "Your MoveBack Lifetime subscription payment is confirmed.",
      "",
      `Activation Code: ${code}`,
      `Bound Device ID / IMEI: ${deviceId} (${deviceModel})`,
      "",
      "Note: This code works ONLY on the device listed above for Lifetime access.",
      "Open the MoveBack app on your phone, enter this Activation Code, and tap Activate Now.",
    ].join("\n"),
  });

  return { sent: true, reason: "" };
}

async function expireIfNeeded(doc) {
  if (doc && doc.status === "ACTIVE" && doc.expiresAt && doc.expiresAt.getTime() <= Date.now()) {
    doc.status = "SUSPENDED";
    await doc.save();
  }
  return doc;
}

async function getPortalSettings() {
  let doc = await PortalSettings.findOne({ key: "default" });
  if (!doc) {
    doc = await PortalSettings.create({
      key: "default",
      autoEmailOnPaid: false,
      autoApproveOnRequest: false,
    });
  }
  return doc;
}

async function issueCodeAndSendEmail(customer) {
  const code = generateDeviceActivationCode();
  customer.activationCodeHash = hashActivationCode(customer.deviceId, code);
  customer.activationCodeHint = `****-${code.slice(-4)}`;
  customer.codeUsed = false;
  customer.codeGeneratedAt = new Date();
  customer.failedVerifyCount = 0;
  customer.verifyLockedUntil = null;
  customer.planName = "Lifetime";
  customer.expiresAt = null;
  if (customer.status === "SUSPENDED") {
    customer.status = "PENDING";
  }
  await customer.save();

  let emailResult = { sent: false, reason: "" };
  try {
    emailResult = await sendActivationEmail({
      toEmail: customer.email,
      customerName: customer.customerName,
      deviceId: customer.deviceId,
      deviceModel: customer.deviceModel,
      code,
    });
  } catch (mailErr) {
    emailResult = { sent: false, reason: mailErr?.message || "Email send failed." };
  }

  return {
    customer,
    activationCode: code,
    emailSent: emailResult.sent,
    emailNote: emailResult.reason,
  };
}

function serializeCustomerForAdmin(doc) {
  return {
    _id: doc._id,
    deviceId: doc.deviceId,
    customerName: doc.customerName,
    email: doc.email || "",
    phone: doc.phone || "",
    deviceModel: doc.deviceModel || "Android Device",
    paymentStatus: doc.paymentStatus || "UNPAID",
    status: doc.status,
    planName: doc.planName || "",
    hasCode: Boolean(doc.activationCodeHash),
    activationCodeHint: doc.activationCodeHint || "",
    codeUsed: Boolean(doc.codeUsed),
    codeGeneratedAt: doc.codeGeneratedAt,
    requestedAt: doc.requestedAt,
    activatedAt: doc.activatedAt,
    expiresAt: doc.expiresAt,
    createdAt: doc.createdAt,
  };
}

// --- Public Mobile App Subscription Routes ---
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, dbConnected: mongoose.connection.readyState === 1, smtpConfigured: isSmtpConfigured() });
});

app.post("/api/subscriptions/request", async (req, res) => {
  try {
    const deviceId = cleanStr(req.body?.deviceId, 128).toUpperCase();
    const customerName = cleanStr(req.body?.customerName, 120);
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const phone = cleanStr(req.body?.phone, 32);
    const deviceModel = cleanStr(req.body?.deviceModel, 120) || "Android Device";

    if (!deviceId || !customerName) {
      return res.status(400).json({ error: "Device ID and Customer Name are required." });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    let customer = await Customer.findOne({ deviceId });
    await expireIfNeeded(customer);

    if (!customer) {
      customer = await Customer.create({
        deviceId,
        customerName,
        email,
        phone,
        deviceModel,
        paymentStatus: "UNPAID",
        status: "PENDING",
        requestedAt: new Date(),
      });
    } else {
      customer.customerName = customerName;
      if (email) customer.email = email;
      if (phone) customer.phone = phone;
      customer.deviceModel = deviceModel;
      if (customer.status !== "ACTIVE") {
        customer.status = "PENDING";
        customer.requestedAt = new Date();
      }
      await customer.save();
    }

    const portalSettings = await getPortalSettings();
    let autoMessage = "";

    if (portalSettings.autoApproveOnRequest && customer.status !== "ACTIVE" && customer.status !== "SUSPENDED") {
      customer.paymentStatus = "PAID";
      const issued = await issueCodeAndSendEmail(customer);
      autoMessage = issued.emailSent
        ? `Auto-generated Lifetime code sent to ${customer.email}! Enter it below.`
        : "Lifetime code generated! Contact admin if email wasn't received.";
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
          : autoMessage || "Request sent! Once payment is confirmed, your single-device code will be emailed.",
    });
  } catch {
    return res.status(500).json({ error: "Failed to save activation request." });
  }
});

app.post("/api/subscriptions/verify-code", async (req, res) => {
  try {
    const deviceId = cleanStr(req.body?.deviceId, 128).toUpperCase();
    const code = normalizeCode(req.body?.code);

    if (!deviceId || !code) {
      return res.status(400).json({ error: "Device ID and Activation Code are required." });
    }

    const customer = await Customer.findOne({ deviceId });
    if (!customer) {
      return res.status(404).json({ error: "No request found for this device. Tap Request Activation first." });
    }

    if (customer.verifyLockedUntil && customer.verifyLockedUntil.getTime() > Date.now()) {
      return res.status(429).json({ error: "Too many wrong attempts. Please wait 15 minutes and try again." });
    }

    if (customer.paymentStatus !== "PAID") {
      return res.status(403).json({ error: "Payment is not marked Paid yet. Contact admin." });
    }

    if (!customer.activationCodeHash) {
      return res.status(400).json({ error: "No activation code generated for this device yet." });
    }

    const expectedHash = hashActivationCode(deviceId, code);
    const a = Buffer.from(expectedHash, "hex");
    const b = Buffer.from(customer.activationCodeHash, "hex");
    const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!matches) {
      customer.failedVerifyCount = (customer.failedVerifyCount || 0) + 1;
      if (customer.failedVerifyCount >= 5) {
        customer.verifyLockedUntil = new Date(Date.now() + 15 * 60 * 1000);
        customer.failedVerifyCount = 0;
      }
      await customer.save();
      return res.status(401).json({ error: "Invalid activation code for this device." });
    }

    if (customer.status === "SUSPENDED") {
      return res.status(403).json({ error: "Subscription was suspended by admin." });
    }

    customer.status = "ACTIVE";
    customer.planName = "Lifetime";
    customer.codeUsed = true;
    customer.failedVerifyCount = 0;
    customer.verifyLockedUntil = null;
    if (!customer.activatedAt) customer.activatedAt = new Date();
    customer.expiresAt = null; // Paid devices receive Lifetime access
    await customer.save();

    return res.json({
      deviceId: customer.deviceId,
      customerName: customer.customerName,
      status: customer.status,
      planName: customer.planName,
      expiresAtMillis: 0,
      message: "Lifetime subscription activated on this device!",
    });
  } catch {
    return res.status(500).json({ error: "Failed to verify activation code." });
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
    return res.json({ needsBootstrap: false, smtpConfigured: isSmtpConfigured() });
  }
  const existing = await AdminConfig.findOne({ key: "primary_admin" });
  return res.json({ needsBootstrap: !existing, smtpConfigured: isSmtpConfigured() });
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
    const [docs, portalSettings] = await Promise.all([
      Customer.find().sort({ updatedAt: -1 }),
      getPortalSettings(),
    ]);
    await Promise.all(docs.map((d) => expireIfNeeded(d)));

    const stats = {
      total: docs.length,
      active: docs.filter((c) => c.status === "ACTIVE").length,
      pending: docs.filter((c) => c.status === "PENDING").length,
      paid: docs.filter((c) => c.paymentStatus === "PAID").length,
      suspended: docs.filter((c) => c.status === "SUSPENDED").length,
    };

    return res.json({
      stats,
      smtpConfigured: isSmtpConfigured(),
      smtpUser: isSmtpConfigured() ? cleanStr(process.env.SMTP_USER, 160) : "",
      settings: {
        autoEmailOnPaid: Boolean(portalSettings.autoEmailOnPaid),
        autoApproveOnRequest: Boolean(portalSettings.autoApproveOnRequest),
      },
      customers: docs.map(serializeCustomerForAdmin),
    });
  } catch {
    return res.status(500).json({ error: "Failed to load customers." });
  }
});

app.put("/api/admin/settings", requireAdminAuth, async (req, res) => {
  try {
    const portalSettings = await getPortalSettings();
    if (typeof req.body?.autoEmailOnPaid === "boolean") {
      portalSettings.autoEmailOnPaid = req.body.autoEmailOnPaid;
    }
    if (typeof req.body?.autoApproveOnRequest === "boolean") {
      portalSettings.autoApproveOnRequest = req.body.autoApproveOnRequest;
    }
    await portalSettings.save();
    return res.json({
      settings: {
        autoEmailOnPaid: Boolean(portalSettings.autoEmailOnPaid),
        autoApproveOnRequest: Boolean(portalSettings.autoApproveOnRequest),
      },
    });
  } catch {
    return res.status(500).json({ error: "Failed to save portal settings." });
  }
});

app.post("/api/admin/smtp/test", requireAdminAuth, async (req, res) => {
  try {
    if (!isSmtpConfigured()) {
      return res.status(400).json({ error: "Set SMTP_USER and SMTP_PASS (Gmail App Password) in Render first." });
    }
    const targetEmail = cleanStr(req.body?.email, 160).toLowerCase() || cleanStr(process.env.SMTP_USER, 160);
    if (!isValidEmail(targetEmail)) {
      return res.status(400).json({ error: "Please enter a valid recipient email." });
    }
    const result = await sendActivationEmail({
      toEmail: targetEmail,
      customerName: "Admin Test",
      deviceId: "TEST-DEVICE-0001",
      deviceModel: "SMTP Verification",
      code: "MB-TEST-1234",
    });
    if (!result.sent) {
      return res.status(502).json({ error: result.reason || "Test email failed." });
    }
    return res.json({ ok: true, sentTo: targetEmail });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Gmail SMTP authentication failed. Check SMTP_USER and App Password." });
  }
});

app.post("/api/admin/customers/:id/mark-paid", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const paymentStatus = req.body?.paid === false ? "UNPAID" : "PAID";
    const updated = await Customer.findByIdAndUpdate(
      id,
      { paymentStatus },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: "Customer not found." });

    const portalSettings = await getPortalSettings();
    const shouldAutoIssue =
      paymentStatus === "PAID" &&
      (req.body?.generateAndEmail === true || (portalSettings.autoEmailOnPaid && !updated.activationCodeHash));

    if (shouldAutoIssue) {
      const issued = await issueCodeAndSendEmail(updated);
      return res.json({
        customer: serializeCustomerForAdmin(issued.customer),
        activationCode: issued.activationCode,
        emailSent: issued.emailSent,
        emailNote: issued.emailNote,
      });
    }

    return res.json({ customer: serializeCustomerForAdmin(updated) });
  } catch {
    return res.status(500).json({ error: "Failed to update payment status." });
  }
});

app.post("/api/admin/customers/:id/generate-code", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const customer = await Customer.findById(id);
    if (!customer) return res.status(404).json({ error: "Customer not found." });

    if (req.body?.markPaid === true) {
      customer.paymentStatus = "PAID";
    }
    if (customer.paymentStatus !== "PAID") {
      return res.status(400).json({ error: "Mark payment as PAID before generating a Lifetime activation code." });
    }

    const overrideEmail = cleanStr(req.body?.email, 160).toLowerCase();
    if (overrideEmail) {
      if (!isValidEmail(overrideEmail)) {
        return res.status(400).json({ error: "Invalid email address." });
      }
      customer.email = overrideEmail;
    }

    const issued = await issueCodeAndSendEmail(customer);
    return res.json({
      customer: serializeCustomerForAdmin(issued.customer),
      activationCode: issued.activationCode,
      emailSent: issued.emailSent,
      emailNote: issued.emailNote,
    });
  } catch {
    return res.status(500).json({ error: "Failed to generate activation code." });
  }
});

app.post("/api/admin/customers/:id/activate", requireAdminAuth, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 64);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ error: "Invalid customer ID." });
    }
    const customer = await Customer.findById(id);
    if (!customer) return res.status(404).json({ error: "Customer not found." });
    if (customer.paymentStatus !== "PAID") {
      return res.status(400).json({ error: "Payment must be marked PAID before Lifetime activation." });
    }

    customer.status = "ACTIVE";
    customer.planName = "Lifetime";
    customer.activatedAt = new Date();
    customer.expiresAt = null;
    await customer.save();
    return res.json({ customer: serializeCustomerForAdmin(customer) });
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
    return res.json({ customer: serializeCustomerForAdmin(updated) });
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

// --- APK Hosting & Public Download Routes ---
const MAX_APK_BYTES = 100 * 1024 * 1024; // 100 MB cap

function getApkBucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "apkReleases" });
}

function sanitizeApkFilename(rawName) {
  const base = path.basename(String(rawName || "MoveBack-latest.apk"));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  if (!cleaned.toLowerCase().endsWith(".apk")) return `${cleaned || "MoveBack-latest"}.apk`;
  return cleaned;
}

function isValidHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function serializeApkRelease(doc) {
  if (!doc) return { available: false };
  return {
    available: true,
    mode: doc.mode,
    version: doc.version || "1.0.0",
    notes: doc.notes || "",
    filename: doc.filename || "MoveBack-latest.apk",
    sizeBytes: doc.sizeBytes || 0,
    externalUrl: doc.mode === "url" ? doc.externalUrl : "",
    githubRepo: doc.githubRepo || "",
    downloadUrl: "/api/public/apk/download",
    updatedAt: doc.updatedAt,
  };
}

function parseGitHubRepo(rawInput) {
  const cleaned = cleanStr(rawInput, 200)
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length < 2) return "";
  const owner = parts[0];
  const repo = parts[1];
  const safePart = /^[a-zA-Z0-9._-]{1,80}$/;
  if (!safePart.test(owner) || !safePart.test(repo)) return "";
  return `${owner}/${repo}`;
}

async function deleteGridFsFileQuietly(fileId) {
  if (!fileId) return;
  try {
    await getApkBucket().delete(new mongoose.Types.ObjectId(fileId));
  } catch {
    // Ignore if already deleted
  }
}

app.get("/api/public/apk", async (_req, res) => {
  try {
    const doc = await ApkRelease.findOne({ key: "latest" });
    return res.json(serializeApkRelease(doc));
  } catch {
    return res.status(500).json({ error: "Failed to check latest APK." });
  }
});

app.get("/api/public/apk/download", async (_req, res) => {
  try {
    const doc = await ApkRelease.findOne({ key: "latest" });
    if (!doc) {
      return res.status(404).json({ error: "APK not uploaded yet. Please contact admin." });
    }
    if (doc.mode === "url") {
      if (!isValidHttpUrl(doc.externalUrl)) {
        return res.status(400).json({ error: "Configured APK URL is invalid." });
      }
      return res.redirect(302, doc.externalUrl);
    }
    if (!doc.gridFsFileId) {
      return res.status(404).json({ error: "APK file is missing." });
    }
    const safeName = sanitizeApkFilename(doc.filename);
    res.setHeader("Content-Type", "application/vnd.android.package-archive");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}"`);
    if (doc.sizeBytes > 0) {
      res.setHeader("Content-Length", String(doc.sizeBytes));
    }
    const stream = getApkBucket().openDownloadStream(new mongoose.Types.ObjectId(doc.gridFsFileId));
    stream.on("error", () => {
      if (!res.headersSent) res.status(404).json({ error: "Failed to read APK stream." });
      else res.end();
    });
    return stream.pipe(res);
  } catch {
    return res.status(500).json({ error: "Failed to download APK." });
  }
});

app.post("/api/admin/apk/upload", requireAdminAuth, async (req, res) => {
  const declaredLen = Number(req.headers["content-length"] || 0);
  if (declaredLen > MAX_APK_BYTES) {
    return res.status(413).json({ error: "APK exceeds 100 MB upload limit. Use External URL (GitHub Releases) for larger files." });
  }

  let rawFilename = "MoveBack-latest.apk";
  let version = "1.0.0";
  let notes = "";
  try {
    rawFilename = decodeURIComponent(String(req.headers["x-apk-filename"] || "MoveBack-latest.apk"));
    version = cleanStr(decodeURIComponent(String(req.headers["x-apk-version"] || "1.0.0")), 40) || "1.0.0";
    notes = cleanStr(decodeURIComponent(String(req.headers["x-apk-notes"] || "")), 500);
  } catch {
    // fallback to defaults
  }

  if (!rawFilename.toLowerCase().endsWith(".apk")) {
    return res.status(400).json({ error: "Only .apk files are allowed." });
  }
  const safeFilename = sanitizeApkFilename(rawFilename);

  const bucket = getApkBucket();
  const uploadStream = bucket.openUploadStream(safeFilename, {
    contentType: "application/vnd.android.package-archive",
    metadata: { version },
  });

  let totalBytes = 0;
  let headChecked = false;
  let headBuf = Buffer.alloc(0);
  let aborted = false;

  const failUpload = (status, message) => {
    if (aborted) return;
    aborted = true;
    req.unpipe(uploadStream);
    uploadStream.abort().catch(() => {});
    if (!res.headersSent) res.status(status).json({ error: message });
  };

  req.on("data", (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_APK_BYTES) {
      failUpload(413, "APK exceeds 100 MB limit.");
      return;
    }
    if (!headChecked) {
      headBuf = Buffer.concat([headBuf, chunk]);
      if (headBuf.length >= 4) {
        headChecked = true;
        // Every valid .apk is a ZIP container starting with PK\x03\x04
        if (headBuf[0] !== 0x50 || headBuf[1] !== 0x4b || headBuf[2] !== 0x03 || headBuf[3] !== 0x04) {
          failUpload(400, "Invalid APK file format (must be a valid .apk archive).");
          return;
        }
      }
    }
    if (!uploadStream.write(chunk)) {
      req.pause();
    }
  });

  uploadStream.on("drain", () => {
    if (!aborted) req.resume();
  });

  req.on("end", () => {
    if (aborted) return;
    if (totalBytes < 4) {
      failUpload(400, "Uploaded APK file is empty.");
      return;
    }
    uploadStream.end();
  });

  req.on("error", () => failUpload(400, "Upload stream interrupted."));
  uploadStream.on("error", () => failUpload(500, "Failed to save APK to MongoDB GridFS."));

  uploadStream.on("finish", async () => {
    if (aborted) return;
    try {
      const existing = await ApkRelease.findOne({ key: "latest" });
      const oldFileId = existing?.gridFsFileId;

      const updated = await ApkRelease.findOneAndUpdate(
        { key: "latest" },
        {
          key: "latest",
          mode: "gridfs",
          version,
          notes,
          filename: safeFilename,
          sizeBytes: totalBytes,
          gridFsFileId: uploadStream.id,
          externalUrl: "",
        },
        { upsert: true, new: true }
      );

      if (oldFileId && String(oldFileId) !== String(uploadStream.id)) {
        await deleteGridFsFileQuietly(oldFileId);
      }
      return res.json({ release: serializeApkRelease(updated) });
    } catch {
      await deleteGridFsFileQuietly(uploadStream.id);
      if (!res.headersSent) return res.status(500).json({ error: "Failed to save APK release metadata." });
    }
  });
});

app.post("/api/admin/apk/link", requireAdminAuth, async (req, res) => {
  try {
    const externalUrl = cleanStr(req.body?.externalUrl, 1000);
    const version = cleanStr(req.body?.version, 40) || "1.0.0";
    const notes = cleanStr(req.body?.notes, 500);
    const filename = sanitizeApkFilename(cleanStr(req.body?.filename, 120) || "MoveBack-latest.apk");

    if (!isValidHttpUrl(externalUrl)) {
      return res.status(400).json({ error: "Please enter a valid https:// or http:// APK download URL." });
    }

    const existing = await ApkRelease.findOne({ key: "latest" });
    const oldFileId = existing?.gridFsFileId;

    const updated = await ApkRelease.findOneAndUpdate(
      { key: "latest" },
      {
        key: "latest",
        mode: "url",
        version,
        notes,
        filename,
        sizeBytes: 0,
        gridFsFileId: null,
        externalUrl,
      },
      { upsert: true, new: true }
    );

    if (oldFileId) {
      await deleteGridFsFileQuietly(oldFileId);
    }
    return res.json({ release: serializeApkRelease(updated) });
  } catch {
    return res.status(500).json({ error: "Failed to save external APK link." });
  }
});

app.post("/api/admin/apk/github-sync", requireAdminAuth, async (req, res) => {
  try {
    const repo = parseGitHubRepo(req.body?.repo);
    if (!repo) {
      return res.status(400).json({ error: "Enter a valid GitHub repo (e.g. username/moveback)." });
    }

    const ghRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "MoveBack-Admin-Portal",
      },
    });
    const ghData = await ghRes.json().catch(() => ({}));
    if (!ghRes.ok) {
      const msg =
        ghRes.status === 404
          ? "No published GitHub Release found yet. Create a Release with a .apk file first (or make sure the repo is public)."
          : ghData?.message || `GitHub API returned HTTP ${ghRes.status}`;
      return res.status(400).json({ error: msg });
    }

    const assets = Array.isArray(ghData.assets) ? ghData.assets : [];
    const apkAsset =
      assets.find((a) => String(a?.name || "").toLowerCase() === "moveback.apk") ||
      assets.find((a) => String(a?.name || "").toLowerCase().endsWith(".apk"));

    if (!apkAsset || !isValidHttpUrl(apkAsset.browser_download_url)) {
      return res.status(400).json({
        error: `Latest release (${ghData.tag_name || "unknown"}) does not have an attached .apk file.`,
      });
    }

    const version = cleanStr(String(ghData.tag_name || "1.0.0").replace(/^v/i, ""), 40) || "1.0.0";
    const notes = cleanStr(req.body?.notes, 500) || cleanStr(ghData.body, 500);
    const filename = sanitizeApkFilename(apkAsset.name || "MoveBack.apk");
    const sizeBytes = Number(apkAsset.size || 0);

    const existing = await ApkRelease.findOne({ key: "latest" });
    const oldFileId = existing?.gridFsFileId;

    const updated = await ApkRelease.findOneAndUpdate(
      { key: "latest" },
      {
        key: "latest",
        mode: "url",
        version,
        notes,
        filename,
        sizeBytes,
        gridFsFileId: null,
        externalUrl: apkAsset.browser_download_url,
        githubRepo: repo,
      },
      { upsert: true, new: true }
    );

    if (oldFileId) {
      await deleteGridFsFileQuietly(oldFileId);
    }

    return res.json({ release: serializeApkRelease(updated) });
  } catch {
    return res.status(500).json({ error: "Failed to sync release from GitHub." });
  }
});

app.delete("/api/admin/apk", requireAdminAuth, async (_req, res) => {
  try {
    const existing = await ApkRelease.findOneAndDelete({ key: "latest" });
    if (existing?.gridFsFileId) {
      await deleteGridFsFileQuietly(existing.gridFsFileId);
    }
    return res.json({ release: { available: false } });
  } catch {
    return res.status(500).json({ error: "Failed to remove APK release." });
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
