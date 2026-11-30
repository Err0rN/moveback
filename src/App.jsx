import React, { useEffect, useState } from "react";

const styles = {
  card: { background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 },
  statValue: { fontSize: 26, fontWeight: 700, margin: "4px 0 0" },
  primaryBtn: { background: "#006b76", color: "#fff" },
  paidBtn: { background: "#15803d", color: "#fff" },
  secondaryBtn: { background: "#e6eff0", color: "#102428" },
  dangerBtn: { background: "#fde8e8", color: "#b91c1c" },
  input: { width: "100%", padding: "10px 12px", borderRadius: 9, border: "1px solid #cbd5e1", fontSize: 14, minHeight: 42 },
  badge: (bg, fg) => ({
    display: "inline-block",
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    background: bg,
    color: fg,
  }),
};

function Spinner({ large = false }) {
  return <span className={`mb-spinner ${large ? "mb-spinner-lg" : ""}`} aria-hidden="true" />;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function parseApiResponse(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Server returned HTTP ${res.status}. Please check Render logs or retry.` };
  }
}

export default function App() {
  const [view, setView] = useState(() =>
    typeof window !== "undefined" && window.location.pathname.startsWith("/admin") ? "admin" : "home"
  );

  // Public APK state
  const [apkInfo, setApkInfo] = useState({ available: false });
  const [apkLoading, setApkLoading] = useState(true);

  // Admin auth & portal state
  const [token, setToken] = useState("");
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const [stats, setStats] = useState({ total: 0, active: 0, pending: 0, paid: 0, expired: 0, suspended: 0 });
  const [customers, setCustomers] = useState([]);
  const [portalSettings, setPortalSettings] = useState({
    autoEmailOnPaid: false,
    autoApproveOnRequest: false,
    defaultPlanMonths: 3,
    reminderDaysBefore: 7,
  });
  const [planDrafts, setPlanDrafts] = useState({});
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [sweepBusy, setSweepBusy] = useState(false);
  const [sweepMsg, setSweepMsg] = useState("");

  // Admin APK upload/link/github state
  const [apkMode, setApkMode] = useState("github");
  const [apkFile, setApkFile] = useState(null);
  const [apkVersion, setApkVersion] = useState("1.0.0");
  const [apkNotes, setApkNotes] = useState("");
  const [apkExternalUrl, setApkExternalUrl] = useState("");
  const [githubRepo, setGithubRepo] = useState("");
  const [apkUploading, setApkUploading] = useState(false);
  const [apkProgress, setApkProgress] = useState(0);
  const [apkMsg, setApkMsg] = useState("");

  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [error, setError] = useState("");
  const [smtpTestMsg, setSmtpTestMsg] = useState("");
  const [generatedNotice, setGeneratedNotice] = useState(null);

  const [emailPromptId, setEmailPromptId] = useState("");
  const [emailInput, setEmailInput] = useState("");

  async function loadPublicApk() {
    setApkLoading(true);
    try {
      const res = await fetch("/api/public/apk");
      const data = await parseApiResponse(res);
      if (res.ok) {
        setApkInfo(data);
        if (data.githubRepo) setGithubRepo(data.githubRepo);
      }
    } catch {
      // Ignore network hiccup on initial check
    } finally {
      setApkLoading(false);
    }
  }

  useEffect(() => {
    loadPublicApk();
    fetch("/api/admin/auth/status")
      .then((r) => parseApiResponse(r))
      .then((data) => {
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        setSmtpConfigured(Boolean(data.smtpConfigured));
      })
      .catch(() => {})
      .finally(() => setAuthLoading(false));
  }, []);

  function switchView(nextView) {
    setView(nextView);
    setError("");
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", nextView === "admin" ? "/admin" : "/");
    }
  }

  async function loadCustomers(authToken = token) {
    if (!authToken) return;
    setIsRefreshing(true);
    setError("");
    try {
      const res = await fetch("/api/admin/customers", {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        setToken("");
        return;
      }
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to load customers");
      setStats(data.stats || { total: 0, active: 0, pending: 0, paid: 0, expired: 0, suspended: 0 });
      setCustomers(data.customers || []);
      setSmtpConfigured(Boolean(data.smtpConfigured));
      setSmtpUser(data.smtpUser || "");
      if (data.settings) setPortalSettings(data.settings);
    } catch (e) {
      setError(e.message || "Failed to load customers.");
    } finally {
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    if (token) loadCustomers(token);
  }, [token]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");
    setAuthSubmitting(true);
    const endpoint = needsBootstrap ? "/api/admin/auth/bootstrap" : "/api/admin/auth/login";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Authentication failed");
      setNeedsBootstrap(false);
      setPassword("");
      setToken(data.token);
    } catch (e) {
      setAuthError(e.message || "Sign in failed.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function updatePortalSetting(patch) {
    setSettingsSaving(true);
    setError("");
    const optimistic = { ...portalSettings, ...patch };
    setPortalSettings(optimistic);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(optimistic),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to update settings");
      if (data.settings) setPortalSettings(data.settings);
    } catch (e) {
      setPortalSettings(portalSettings);
      setError(e.message || "Failed to save auto settings.");
    } finally {
      setSettingsSaving(false);
    }
  }

  function handleUploadApk(e) {
    e.preventDefault();
    if (!apkFile) {
      setError("Please select a .apk file first.");
      return;
    }
    setError("");
    setApkMsg("");
    setApkUploading(true);
    setApkProgress(0);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/apk/upload", true);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-Apk-Filename", encodeURIComponent(apkFile.name));
    xhr.setRequestHeader("X-Apk-Version", encodeURIComponent(apkVersion.trim() || "1.0.0"));
    xhr.setRequestHeader("X-Apk-Notes", encodeURIComponent(apkNotes.trim()));

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        setApkProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      setApkUploading(false);
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        data = { error: `Server returned HTTP ${xhr.status}` };
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.release) {
        setApkInfo(data.release);
        setApkFile(null);
        setApkMsg(`APK v${data.release.version} uploaded & live on Home page!`);
      } else {
        setError(data.error || "APK upload failed.");
      }
    };

    xhr.onerror = () => {
      setApkUploading(false);
      setError("Network error while uploading APK.");
    };

    xhr.send(apkFile);
  }

  async function handleSaveExternalApkUrl(e) {
    e.preventDefault();
    setError("");
    setApkMsg("");
    setApkUploading(true);
    try {
      const res = await fetch("/api/admin/apk/link", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          externalUrl: apkExternalUrl.trim(),
          version: apkVersion.trim() || "1.0.0",
          notes: apkNotes.trim(),
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to save APK link");
      if (data.release) setApkInfo(data.release);
      setApkMsg(`External APK link (v${data.release?.version}) saved & live on Home page!`);
    } catch (err) {
      setError(err.message || "Failed to save APK link.");
    } finally {
      setApkUploading(false);
    }
  }

  async function handleSyncGitHubRelease(e) {
    e.preventDefault();
    setError("");
    setApkMsg("");
    setApkUploading(true);
    try {
      const res = await fetch("/api/admin/apk/github-sync", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          repo: githubRepo.trim(),
          notes: apkNotes.trim(),
        }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to sync GitHub release");
      if (data.release) setApkInfo(data.release);
      setApkMsg(`Synced v${data.release?.version} (${data.release?.filename}) from GitHub Releases!`);
    } catch (err) {
      setError(err.message || "Failed to sync GitHub release.");
    } finally {
      setApkUploading(false);
    }
  }

  async function handleDeleteApk() {
    setError("");
    setApkMsg("");
    setApkUploading(true);
    try {
      const res = await fetch("/api/admin/apk", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to remove APK");
      setApkInfo(data.release || { available: false });
      setApkMsg("Published APK removed from Home page.");
    } catch (err) {
      setError(err.message || "Failed to delete APK.");
    } finally {
      setApkUploading(false);
    }
  }

  async function runAction(id, actionKey, path, method = "POST", body = null) {
    setBusyAction(`${id}:${actionKey}`);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${id}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.status === 401) {
        setToken("");
        return;
      }
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Action failed");
      if (data.activationCode) {
        setGeneratedNotice({
          customerName: data.customer?.customerName || "",
          deviceId: data.customer?.deviceId || "",
          email: data.customer?.email || "",
          code: data.activationCode,
          emailSent: Boolean(data.emailSent),
          emailNote: data.emailNote || "",
        });
      }
      setEmailPromptId("");
      setEmailInput("");
      await loadCustomers(token);
    } catch (e) {
      setError(e.message || "Request failed.");
    } finally {
      setBusyAction("");
    }
  }

  function getSelectedPlanMonths(customer) {
    return Number(planDrafts[customer._id] || customer.planMonths || 3);
  }

  function handleGenerateClick(customer, markPaidNow = false) {
    if (!customer.email && emailPromptId !== customer._id) {
      setEmailPromptId(customer._id);
      setEmailInput("");
      return;
    }
    const payload = { planMonths: getSelectedPlanMonths(customer) };
    if (markPaidNow) payload.markPaid = true;
    if (emailPromptId === customer._id && emailInput.trim()) {
      payload.email = emailInput.trim();
    }
    runAction(customer._id, "generate", "/generate-code", "POST", payload);
  }

  async function runLifecycleSweepNow() {
    setError("");
    setSweepMsg("");
    setSweepBusy(true);
    try {
      const res = await fetch("/api/admin/subscriptions/check-reminders", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Check failed");
      setSweepMsg(
        `Check complete: ${data.expiredCount || 0} expired plan(s) deactivated, ${data.remindersSent || 0} pre-expiry email(s) sent` +
          (data.reminderErrors ? ` (${data.reminderErrors} failed — check SMTP)` : ".")
      );
      await loadCustomers(token);
    } catch (e) {
      setError(e.message || "Failed to check expiry & reminders.");
    } finally {
      setSweepBusy(false);
    }
  }

  async function sendTestSmtpEmail() {
    setError("");
    setSmtpTestMsg("");
    setSmtpTesting(true);
    try {
      const res = await fetch("/api/admin/smtp/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Test email failed");
      setSmtpTestMsg(`Test email sent to ${data.sentTo}`);
    } catch (e) {
      setError(e.message || "SMTP test failed.");
    } finally {
      setSmtpTesting(false);
    }
  }

  // Top Navigation Bar (always visible)
  const topNav = (
    <div style={{ ...styles.card, marginBottom: 16, padding: "12px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div
          onClick={() => switchView("home")}
          style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "linear-gradient(135deg, #006b76, #0d9488)",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
              fontSize: 16,
            }}
          >
            MB
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16, lineHeight: 1.1 }}>MoveBack</div>
            <div style={{ fontSize: 11, color: "#475569" }}>Smart Eye Distance Protection</div>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => switchView("home")}
            className="mb-btn"
            style={{ minHeight: 36, padding: "7px 14px", ...(view === "home" ? styles.primaryBtn : styles.secondaryBtn) }}
          >
            Download App
          </button>
          <button
            type="button"
            onClick={() => switchView("admin")}
            className="mb-btn"
            style={{ minHeight: 36, padding: "7px 14px", ...(view === "admin" ? styles.primaryBtn : styles.secondaryBtn) }}
          >
            {token ? "Admin Dashboard" : "Admin Login"}
          </button>
        </div>
      </div>
    </div>
  );

  // --- PUBLIC HOME PAGE (NO LOGIN REQUIRED) ---
  if (view === "home") {
    return (
      <div className="mb-page">
        {topNav}

        {/* Hero + Public APK Download Card */}
        <div
          style={{
            ...styles.card,
            marginBottom: 16,
            padding: 24,
            background: "linear-gradient(135deg, #042f2e 0%, #006b76 100%)",
            color: "#fff",
          }}
        >
          <span style={styles.badge("rgba(255,255,255,0.18)", "#ecfeff")}>
            ANDROID EYE PROTECTION APP
          </span>
          <h1 style={{ margin: "12px 0 8px", fontSize: 28, lineHeight: 1.2 }}>
            Keep Your Child&apos;s Eyes Safe From Close-Screen Strain
          </h1>
          <p style={{ margin: "0 0 18px", color: "#ccfbf1", fontSize: 15, lineHeight: 1.55, maxWidth: 680 }}>
            MoveBack checks screen viewing distance in real time using the front camera completely on-device.
            Agar phone aankhon ke bahut paas aata hai, screen automatically block ho jaati hai — aur door le jaate hi turant unlock ho jaati hai.
          </p>

          {apkLoading ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "12px 18px", borderRadius: 10, background: "rgba(255,255,255,0.15)" }}>
              <Spinner /> Checking latest APK release...
            </div>
          ) : apkInfo.available ? (
            <div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                <a
                  href="/api/public/apk/download"
                  className="mb-btn"
                  style={{
                    background: "#22c55e",
                    color: "#052e16",
                    textDecoration: "none",
                    padding: "13px 22px",
                    fontSize: 15,
                    fontWeight: 800,
                    minHeight: 48,
                  }}
                >
                  Download MoveBack APK (v{apkInfo.version})
                </a>
                <div style={{ fontSize: 13, color: "#ccfbf1" }}>
                  {apkInfo.filename}
                  {apkInfo.sizeBytes > 0 ? ` • ${formatBytes(apkInfo.sizeBytes)}` : ""}
                  {apkInfo.updatedAt ? ` • Updated ${new Date(apkInfo.updatedAt).toLocaleDateString()}` : ""}
                </div>
              </div>
              {apkInfo.notes && (
                <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 10, background: "rgba(255,255,255,0.12)", fontSize: 13, color: "#ecfeff" }}>
                  <strong>What&apos;s New:</strong> {apkInfo.notes}
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: "inline-block", padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.14)", fontSize: 14, color: "#fef9c3" }}>
              Latest APK upload pending — Admin can upload or link the APK from Admin Dashboard.
            </div>
          )}
        </div>

        {/* Features About MoveBack */}
        <div className="mb-feature-grid">
          <div style={styles.card}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#006b76", marginBottom: 4 }}>
              Automatic Screen Block (Custom cm)
            </div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
              Set exact block distance (e.g. 20 cm) &amp; safe distance (30 cm). Works across YouTube, games, reels, and every app — even stays protected across screen lock/unlock.
            </div>
          </div>

          <div style={styles.card}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#006b76", marginBottom: 4 }}>
              100% On-Device Privacy
            </div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
              Front camera distance measurement runs strictly on your phone. No photo or video is ever saved, recorded, or uploaded to any server.
            </div>
          </div>

          <div style={styles.card}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#006b76", marginBottom: 4 }}>
              Child Lock, Parent PIN &amp; App Lock
            </div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
              4-digit Parent PIN, Prevent Uninstall (Device Admin), and Settings/Uninstall App Lock keep children from disabling protection or deleting the app.
            </div>
          </div>

          <div style={styles.card}>
            <div style={{ fontWeight: 700, fontSize: 15, color: "#006b76", marginBottom: 4 }}>
              Daily Schedule &amp; 3 / 7 / 12 Month Plans
            </div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.5 }}>
              Schedule daily protection hours and choose flexible 3-month, 7-month, or 12-month plans with email reminders before expiry.
            </div>
          </div>
        </div>

        {/* Parent Install & Activation Steps */}
        <div style={styles.card}>
          <h2 style={{ margin: "0 0 10px", fontSize: 18 }}>How to Install &amp; Activate MoveBack</h2>
          <div style={{ display: "grid", gap: 8, fontSize: 14, color: "#334155", lineHeight: 1.5 }}>
            <div><strong>Step 1:</strong> Tap <strong>Download MoveBack APK</strong> above and install it on your Android phone (allow <em>Install unknown apps</em> when prompted).</div>
            <div><strong>Step 2:</strong> Open MoveBack, pick your plan (<strong>3 Months</strong>, <strong>7 Months</strong>, or <strong>12 Months</strong>), enter Name &amp; Email, and tap <strong>Request Activation</strong>.</div>
            <div><strong>Step 3:</strong> After payment confirmation, enter the single-device <strong>Activation Code</strong> (e.g. <code>MB-XXXX-XXXX</code>) sent to your email!</div>
          </div>
        </div>
      </div>
    );
  }

  // --- ADMIN AUTH & DASHBOARD ---
  if (authLoading) {
    return (
      <div className="mb-page">
        {topNav}
        <div style={{ textAlign: "center", paddingTop: 60 }}>
          <Spinner large />
          <div style={{ marginTop: 12, color: "#475569", fontSize: 14 }}>Loading MoveBack Admin...</div>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="mb-page">
        {topNav}
        <div style={{ maxWidth: 420, margin: "32px auto" }}>
          <div style={styles.card}>
            <h2 style={{ marginTop: 0 }}>
              {needsBootstrap ? "Set Admin Password" : "MoveBack Admin Login"}
            </h2>
            <p style={{ color: "#475569", fontSize: 14 }}>
              {needsBootstrap
                ? "Create your first admin password (min 6 chars) to upload APKs and manage paid 3/7/12 month subscriptions."
                : "Sign in to upload APK releases, assign 3/7/12 month plans after payment, generate codes, and send expiry reminders."}
            </p>
            <form onSubmit={handleAuthSubmit} style={{ display: "grid", gap: 12 }}>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Admin password"
                style={styles.input}
                required
                minLength={needsBootstrap ? 6 : 1}
                disabled={authSubmitting}
              />
              {authError && <div style={{ color: "#b91c1c", fontSize: 13 }}>{authError}</div>}
              <button
                type="submit"
                className="mb-btn"
                disabled={authSubmitting}
                style={{ ...styles.primaryBtn, padding: "12px", width: "100%" }}
              >
                {authSubmitting && <Spinner />}
                {authSubmitting
                  ? needsBootstrap
                    ? "Saving Password..."
                    : "Signing In..."
                  : needsBootstrap
                    ? "Save Password & Enter"
                    : "Sign In"}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const visibleCustomers = customers.filter((c) => {
    const matchesStatus =
      filter === "ALL" ||
      (filter === "PAID" ? c.paymentStatus === "PAID" : c.status === filter);
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      c.customerName.toLowerCase().includes(q) ||
      c.deviceId.toLowerCase().includes(q) ||
      (c.email || "").toLowerCase().includes(q) ||
      (c.phone || "").toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="mb-page">
      {topNav}

      <div style={styles.header}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>MoveBack Subscription Admin</h1>
          <div style={{ color: "#475569", fontSize: 13, marginTop: 2 }}>
            Gmail SMTP (App Password):{" "}
            <strong style={{ color: smtpConfigured ? "#15803d" : "#b45309" }}>
              {smtpConfigured ? `Connected (${smtpUser || "Ready"})` : "Not Configured in Render"}
            </strong>
          </div>
        </div>
        <div className="mb-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={runLifecycleSweepNow}
            disabled={sweepBusy || isRefreshing}
            className="mb-btn"
            style={styles.primaryBtn}
          >
            {sweepBusy && <Spinner />}
            {sweepBusy ? "Checking..." : "Check Expiry & Send Reminders"}
          </button>
          {smtpConfigured && (
            <button
              onClick={sendTestSmtpEmail}
              disabled={smtpTesting || isRefreshing}
              className="mb-btn"
              style={styles.paidBtn}
            >
              {smtpTesting && <Spinner />}
              {smtpTesting ? "Sending Test..." : "Test Gmail SMTP"}
            </button>
          )}
          <button
            onClick={() => loadCustomers(token)}
            disabled={isRefreshing}
            className="mb-btn"
            style={styles.secondaryBtn}
          >
            {isRefreshing && <Spinner />}
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </button>
          <button onClick={() => setToken("")} className="mb-btn" style={styles.dangerBtn}>
            Logout
          </button>
        </div>
      </div>

      {!smtpConfigured && (
        <div
          style={{
            ...styles.card,
            marginBottom: 14,
            border: "1px solid #fcd34d",
            background: "#fffbeb",
          }}
        >
          <div style={{ fontWeight: 700, color: "#92400e", marginBottom: 4, fontSize: 14 }}>
            Gmail Email Setup (Sirf App Password chahiye, GEMINI_API_KEY nahi)
          </div>
          <div style={{ fontSize: 13, color: "#78350f", lineHeight: 1.5 }}>
            Render → <strong>Environment</strong> me <code>SMTP_USER</code> (Gmail),{" "}
            <code>SMTP_PASS</code> (16-digit App Password), <code>SMTP_HOST=smtp.gmail.com</code>,{" "}
            <code>SMTP_PORT=465</code> save karein. Tab tak bhi code portal par dikhega jisse aap Copy kar sakte hain.
          </div>
        </div>
      )}

      {smtpTestMsg && (
        <div style={{ ...styles.card, color: "#15803d", background: "#f0fdf4", border: "1px solid #86efac", marginBottom: 14 }}>
          {smtpTestMsg}
        </div>
      )}

      {sweepMsg && (
        <div style={{ ...styles.card, color: "#006b76", background: "#f0fdfa", border: "1px solid #5eead4", marginBottom: 14 }}>
          {sweepMsg}
        </div>
      )}

      {error && (
        <div style={{ ...styles.card, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", marginBottom: 14 }}>
          {error}
        </div>
      )}

      {/* APK Upload & Public Download Management */}
      <div style={{ ...styles.card, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15 }}>MoveBack APK Release (Public Home Download)</strong>
            <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
              {apkInfo.available
                ? `Live: v${apkInfo.version} (${apkInfo.filename}${apkInfo.sizeBytes ? `, ${formatBytes(apkInfo.sizeBytes)}` : ""}) • Stored on ${apkInfo.mode === "gridfs" ? "MongoDB GridFS" : "External URL"}`
                : "No APK published yet — upload a .apk file or paste a GitHub Releases link."}
            </div>
          </div>
          {apkInfo.available && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a
                href="/api/public/apk/download"
                className="mb-btn"
                style={{ ...styles.secondaryBtn, textDecoration: "none", minHeight: 36, padding: "6px 12px" }}
              >
                Test Download
              </a>
              <button
                type="button"
                disabled={apkUploading}
                onClick={handleDeleteApk}
                className="mb-btn"
                style={{ ...styles.dangerBtn, minHeight: 36, padding: "6px 12px" }}
              >
                Remove
              </button>
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setApkMode("github")}
            className="mb-btn"
            style={{ minHeight: 36, padding: "6px 12px", ...(apkMode === "github" ? styles.primaryBtn : styles.secondaryBtn) }}
          >
            GitHub Releases (Recommended)
          </button>
          <button
            type="button"
            onClick={() => setApkMode("upload")}
            className="mb-btn"
            style={{ minHeight: 36, padding: "6px 12px", ...(apkMode === "upload" ? styles.primaryBtn : styles.secondaryBtn) }}
          >
            Upload .APK File
          </button>
          <button
            type="button"
            onClick={() => setApkMode("link")}
            className="mb-btn"
            style={{ minHeight: 36, padding: "6px 12px", ...(apkMode === "link" ? styles.primaryBtn : styles.secondaryBtn) }}
          >
            Custom Direct URL
          </button>
        </div>

        {apkMode === "github" ? (
          <form onSubmit={handleSyncGitHubRelease} style={{ display: "grid", gap: 10 }}>
            <div style={{ fontSize: 12, color: "#475569", background: "#f8fafc", padding: "10px 12px", borderRadius: 9, border: "1px solid #e2e8f0", lineHeight: 1.5 }}>
              <strong>GitHub Flow:</strong> Repo me <em>Actions → Build &amp; Release MoveBack APK → Run workflow</em> chalayein (ya manually Release banakar <code>.apk</code> attach karein), phir yahan repo likh kar <strong>Sync Latest GitHub Release</strong> dabaein.
            </div>
            <div className="mb-toggle-grid">
              <input
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
                placeholder="username/repo-name (or full GitHub URL)"
                disabled={apkUploading}
                required
                style={styles.input}
              />
              <input
                value={apkNotes}
                onChange={(e) => setApkNotes(e.target.value)}
                placeholder="Custom release notes (optional — uses GitHub notes if blank)"
                disabled={apkUploading}
                style={styles.input}
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={apkUploading || !githubRepo.trim()}
                className="mb-btn"
                style={styles.primaryBtn}
              >
                {apkUploading && <Spinner />}
                {apkUploading ? "Syncing from GitHub..." : "Sync Latest GitHub Release"}
              </button>
            </div>
          </form>
        ) : apkMode === "upload" ? (
          <form onSubmit={handleUploadApk} style={{ display: "grid", gap: 10 }}>
            <div className="mb-toggle-grid">
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                disabled={apkUploading}
                onChange={(e) => setApkFile(e.target.files?.[0] || null)}
                style={{ ...styles.input, padding: "8px 10px" }}
              />
              <input
                value={apkVersion}
                onChange={(e) => setApkVersion(e.target.value)}
                placeholder="Version (e.g. 1.0.0)"
                disabled={apkUploading}
                style={styles.input}
              />
            </div>
            <input
              value={apkNotes}
              onChange={(e) => setApkNotes(e.target.value)}
              placeholder="Release notes (optional, e.g. Fixed App Lock & added Lifetime code)"
              disabled={apkUploading}
              style={styles.input}
            />
            {apkUploading && (
              <div>
                <div style={{ fontSize: 12, color: "#006b76", fontWeight: 600 }}>
                  Uploading APK to MongoDB... {apkProgress}%
                </div>
                <div className="mb-progress-track">
                  <div className="mb-progress-fill" style={{ width: `${apkProgress}%` }} />
                </div>
              </div>
            )}
            <div>
              <button
                type="submit"
                disabled={apkUploading || !apkFile}
                className="mb-btn"
                style={styles.primaryBtn}
              >
                {apkUploading && <Spinner />}
                {apkUploading ? `Uploading (${apkProgress}%)...` : "Upload & Publish APK"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSaveExternalApkUrl} style={{ display: "grid", gap: 10 }}>
            <div className="mb-toggle-grid">
              <input
                type="url"
                value={apkExternalUrl}
                onChange={(e) => setApkExternalUrl(e.target.value)}
                placeholder="https://github.com/user/repo/releases/latest/download/MoveBack.apk"
                disabled={apkUploading}
                required
                style={styles.input}
              />
              <input
                value={apkVersion}
                onChange={(e) => setApkVersion(e.target.value)}
                placeholder="Version (e.g. 1.0.0)"
                disabled={apkUploading}
                style={styles.input}
              />
            </div>
            <input
              value={apkNotes}
              onChange={(e) => setApkNotes(e.target.value)}
              placeholder="Release notes (optional)"
              disabled={apkUploading}
              style={styles.input}
            />
            <div>
              <button
                type="submit"
                disabled={apkUploading || !apkExternalUrl.trim()}
                className="mb-btn"
                style={styles.primaryBtn}
              >
                {apkUploading && <Spinner />}
                {apkUploading ? "Saving Link..." : "Save External APK Link"}
              </button>
            </div>
          </form>
        )}

        {apkMsg && (
          <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "#f0fdf4", color: "#15803d", fontSize: 13 }}>
            {apkMsg}
          </div>
        )}
      </div>

      {/* Auto Generate & Email Mode Settings */}
      <div style={{ ...styles.card, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8 }}>
          <strong style={{ fontSize: 15 }}>Automation Settings (Plans, Code &amp; Pre-Expiry Emails)</strong>
          {settingsSaving && (
            <span style={{ fontSize: 12, color: "#006b76", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Spinner /> Saving...
            </span>
          )}
        </div>
        <div className="mb-toggle-grid">
          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: 12,
              borderRadius: 10,
              background: portalSettings.autoEmailOnPaid ? "#f0fdfa" : "#f8fafc",
              border: `1px solid ${portalSettings.autoEmailOnPaid ? "#5eead4" : "#e2e8f0"}`,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={portalSettings.autoEmailOnPaid}
              disabled={settingsSaving}
              onChange={(e) => updatePortalSetting({ autoEmailOnPaid: e.target.checked })}
              style={{ width: 18, height: 18, marginTop: 2 }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Auto Gen &amp; Email on Mark Paid</div>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                Mark Paid click karte hi selected plan (3/7/12M) ka code generate aur email send ho jayega.
              </div>
            </div>
          </label>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: 12,
              borderRadius: 10,
              background: portalSettings.autoApproveOnRequest ? "#f0fdfa" : "#f8fafc",
              border: `1px solid ${portalSettings.autoApproveOnRequest ? "#5eead4" : "#e2e8f0"}`,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={portalSettings.autoApproveOnRequest}
              disabled={settingsSaving}
              onChange={(e) => updatePortalSetting({ autoApproveOnRequest: e.target.checked })}
              style={{ width: 18, height: 18, marginTop: 2 }}
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Auto Gen &amp; Email on New Request</div>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                Mobile app se request aate hi bina manual click kiye code generate + email bhej dega.
              </div>
            </div>
          </label>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              padding: 12,
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Default Plan Duration</div>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                Fallback if app does not specify a plan
              </div>
            </div>
            <select
              value={portalSettings.defaultPlanMonths || 3}
              disabled={settingsSaving}
              onChange={(e) => updatePortalSetting({ defaultPlanMonths: Number(e.target.value) })}
              style={{ ...styles.input, width: 130, minHeight: 38, padding: "6px 10px" }}
            >
              <option value={3}>3 Months</option>
              <option value={7}>7 Months</option>
              <option value={12}>12 Months</option>
            </select>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              padding: 12,
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>Pre-Expiry Email Reminder</div>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                Automatically email customer before plan ends
              </div>
            </div>
            <select
              value={portalSettings.reminderDaysBefore || 7}
              disabled={settingsSaving}
              onChange={(e) => updatePortalSetting({ reminderDaysBefore: Number(e.target.value) })}
              style={{ ...styles.input, width: 145, minHeight: 38, padding: "6px 10px" }}
            >
              <option value={3}>3 days before</option>
              <option value={5}>5 days before</option>
              <option value={7}>7 days before</option>
              <option value={15}>15 days before</option>
            </select>
          </div>
        </div>
      </div>

      <div className="mb-stats-grid">
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Active Plans</div>
          <div style={{ ...styles.statValue, color: "#15803d" }}>{stats.active}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Paid Customers</div>
          <div style={{ ...styles.statValue, color: "#006b76" }}>{stats.paid}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Pending Requests</div>
          <div style={{ ...styles.statValue, color: "#b45309" }}>{stats.pending}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Expired Plans</div>
          <div style={{ ...styles.statValue, color: "#b91c1c" }}>{stats.expired || 0}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Total Devices</div>
          <div style={styles.statValue}>{stats.total}</div>
        </div>
      </div>

      {generatedNotice && (
        <div
          style={{
            ...styles.card,
            marginBottom: 16,
            border: "1px solid #86efac",
            background: "#f0fdf4",
          }}
        >
          <div className="mb-customer-row">
            <div className="mb-customer-info">
              <div style={{ fontWeight: 700, color: "#166534" }}>
                Single-Device Code Generated for {generatedNotice.customerName}
              </div>
              <div style={{ fontFamily: "monospace", fontSize: 20, fontWeight: 700, margin: "6px 0" }}>
                {generatedNotice.code}
              </div>
              <div style={{ fontSize: 13, color: "#1e293b" }}>
                Bound IMEI / Device ID: <strong>{generatedNotice.deviceId}</strong> •{" "}
                {generatedNotice.emailSent
                  ? `Email sent to ${generatedNotice.email}`
                  : `Email not sent (${generatedNotice.emailNote}) — share code manually`}
              </div>
            </div>
            <div className="mb-actions">
              <button
                onClick={() => navigator.clipboard?.writeText(generatedNotice.code)}
                className="mb-btn"
                style={styles.primaryBtn}
              >
                Copy Code
              </button>
              <button
                onClick={() => setGeneratedNotice(null)}
                className="mb-btn"
                style={styles.secondaryBtn}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ ...styles.card, marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {["ALL", "PENDING", "PAID", "ACTIVE", "EXPIRED", "SUSPENDED"].map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className="mb-btn"
                style={{
                  minHeight: 36,
                  padding: "7px 12px",
                  ...(filter === tab ? styles.primaryBtn : styles.secondaryBtn),
                }}
              >
                {tab}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, or IMEI..."
            style={{ ...styles.input, flex: "1 1 240px", maxWidth: 340 }}
          />
        </div>
      </div>

      {isRefreshing && customers.length === 0 ? (
        <div style={{ ...styles.card, textAlign: "center", padding: 36 }}>
          <Spinner large />
          <div style={{ marginTop: 10, color: "#475569", fontSize: 14 }}>Loading customer devices...</div>
        </div>
      ) : visibleCustomers.length === 0 ? (
        <div style={{ ...styles.card, textAlign: "center", color: "#64748b", padding: 28 }}>
          No matching customer devices found.
        </div>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {visibleCustomers.map((c) => {
            const isPaid = c.paymentStatus === "PAID";
            const rowBusy = busyAction.startsWith(`${c._id}:`);
            const isPaidBusy = busyAction === `${c._id}:paid`;
            const isGenBusy = busyAction === `${c._id}:generate`;
            const isStatusBusy = busyAction === `${c._id}:status`;
            const isRemindBusy = busyAction === `${c._id}:remind`;
            const isDeleteBusy = busyAction === `${c._id}:delete`;
            const selectedMonths = getSelectedPlanMonths(c);
            const expMs = c.expiresAt ? new Date(c.expiresAt).getTime() : 0;
            const daysLeft = expMs > 0 ? Math.ceil((expMs - Date.now()) / 86_400_000) : null;
            const isExpiringSoon = c.status === "ACTIVE" && daysLeft !== null && daysLeft <= (portalSettings.reminderDaysBefore || 7);

            return (
              <div key={c._id} style={styles.card}>
                <div className="mb-customer-row">
                  <div className="mb-customer-info">
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 16 }}>{c.customerName}</strong>
                      <span
                        style={styles.badge(
                          c.status === "ACTIVE"
                            ? "#dcfce7"
                            : c.status === "PENDING"
                              ? "#fef3c7"
                              : "#fee2e2",
                          c.status === "ACTIVE"
                            ? "#166534"
                            : c.status === "PENDING"
                              ? "#92400e"
                              : "#991b1b"
                        )}
                      >
                        {c.status}
                      </span>
                      <span
                        style={styles.badge(
                          isPaid ? "#dbeafe" : "#f1f5f9",
                          isPaid ? "#1e40af" : "#475569"
                        )}
                      >
                        {isPaid ? `PAID • ${String(c.planName || `${selectedMonths} Months`).toUpperCase()}` : `UNPAID • ${String(c.planName || `${selectedMonths} Months`).toUpperCase()}`}
                      </span>
                      {c.expiresAt && (
                        <span
                          style={styles.badge(
                            c.status === "EXPIRED" || (daysLeft !== null && daysLeft <= 0)
                              ? "#fee2e2"
                              : isExpiringSoon
                                ? "#fef3c7"
                                : "#ecfeff",
                            c.status === "EXPIRED" || (daysLeft !== null && daysLeft <= 0)
                              ? "#991b1b"
                              : isExpiringSoon
                                ? "#92400e"
                                : "#0e7490"
                          )}
                        >
                          {c.status === "EXPIRED" || (daysLeft !== null && daysLeft <= 0)
                            ? `Expired ${new Date(c.expiresAt).toLocaleDateString()}`
                            : `Expires ${new Date(c.expiresAt).toLocaleDateString()} (${daysLeft}d left)`}
                        </span>
                      )}
                      {c.reminderSentAt && (
                        <span style={styles.badge("#f0fdf4", "#15803d")}>
                          Reminder Emailed {new Date(c.reminderSentAt).toLocaleDateString()}
                        </span>
                      )}
                      {c.hasCode && (
                        <span style={{ fontFamily: "monospace", fontSize: 12, color: "#006b76" }}>
                          Code {c.activationCodeHint} ({c.codeUsed ? "Used" : "Pending entry"})
                        </span>
                      )}
                    </div>
                    <div style={{ fontFamily: "monospace", fontSize: 13, marginTop: 6 }}>
                      IMEI / Device ID: <strong>{c.deviceId}</strong> ({c.deviceModel || "Android"})
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>
                      {c.email ? `Email: ${c.email}` : "No email saved"}
                      {c.phone ? ` • Mobile: ${c.phone}` : ""} •{" "}
                      {new Date(c.requestedAt || c.createdAt).toLocaleString()}
                    </div>

                    {emailPromptId === c._id && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                        <input
                          type="email"
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="Enter customer email to send code..."
                          style={{ ...styles.input, flex: "1 1 200px" }}
                        />
                        <button
                          type="button"
                          disabled={rowBusy || !emailInput.includes("@")}
                          onClick={() => handleGenerateClick(c, !isPaid)}
                          className="mb-btn"
                          style={styles.primaryBtn}
                        >
                          {isGenBusy && <Spinner />}
                          Send Code
                        </button>
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => {
                            setEmailPromptId("");
                            setEmailInput("");
                          }}
                          className="mb-btn"
                          style={styles.secondaryBtn}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="mb-actions">
                    <select
                      aria-label="Subscription plan duration"
                      value={selectedMonths}
                      disabled={rowBusy}
                      onChange={(e) =>
                        setPlanDrafts((prev) => ({ ...prev, [c._id]: Number(e.target.value) }))
                      }
                      style={{ ...styles.input, width: 128, minHeight: 40, padding: "6px 10px" }}
                    >
                      <option value={3}>3 Months</option>
                      <option value={7}>7 Months</option>
                      <option value={12}>12 Months</option>
                    </select>

                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() =>
                        runAction(c._id, "paid", "/mark-paid", "POST", {
                          paid: !isPaid,
                          planMonths: selectedMonths,
                        })
                      }
                      className="mb-btn"
                      style={isPaid ? styles.secondaryBtn : styles.paidBtn}
                    >
                      {isPaidBusy && <Spinner />}
                      {isPaidBusy ? "Updating..." : isPaid ? "Mark Unpaid" : "Mark Paid"}
                    </button>

                    {isPaid ? (
                      <button
                        type="button"
                        disabled={rowBusy}
                        onClick={() => handleGenerateClick(c, false)}
                        className="mb-btn"
                        style={styles.primaryBtn}
                      >
                        {isGenBusy && <Spinner />}
                        {isGenBusy
                          ? "Sending Code..."
                          : c.hasCode
                            ? `Regenerate ${selectedMonths}M Code`
                            : `Email ${selectedMonths}M Code`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={rowBusy}
                        onClick={() => handleGenerateClick(c, true)}
                        className="mb-btn"
                        style={styles.primaryBtn}
                      >
                        {isGenBusy && <Spinner />}
                        {isGenBusy ? "Sending Code..." : `Paid (${selectedMonths}M) & Email`}
                      </button>
                    )}

                    {c.status === "ACTIVE" ? (
                      <>
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() =>
                            runAction(c._id, "status", "/activate", "POST", {
                              markPaid: true,
                              planMonths: selectedMonths,
                              extend: true,
                            })
                          }
                          className="mb-btn"
                          style={styles.secondaryBtn}
                        >
                          {isStatusBusy && <Spinner />}
                          {isStatusBusy ? "Extending..." : `+${selectedMonths}M Extend`}
                        </button>
                        {c.expiresAt && c.email && (
                          <button
                            type="button"
                            disabled={rowBusy}
                            onClick={() => runAction(c._id, "remind", "/send-reminder", "POST")}
                            className="mb-btn"
                            style={styles.secondaryBtn}
                          >
                            {isRemindBusy && <Spinner />}
                            {isRemindBusy ? "Sending..." : "Email Reminder"}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => runAction(c._id, "status", "/deactivate", "POST")}
                          className="mb-btn"
                          style={styles.secondaryBtn}
                        >
                          {isStatusBusy && <Spinner />}
                          {isStatusBusy ? "Suspending..." : "Suspend"}
                        </button>
                      </>
                    ) : (
                      isPaid && (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() =>
                            runAction(c._id, "status", "/activate", "POST", {
                              planMonths: selectedMonths,
                            })
                          }
                          className="mb-btn"
                          style={styles.secondaryBtn}
                        >
                          {isStatusBusy && <Spinner />}
                          {isStatusBusy ? "Activating..." : `Activate ${selectedMonths}M`}
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() => runAction(c._id, "delete", "", "DELETE")}
                      className="mb-btn"
                      style={styles.dangerBtn}
                    >
                      {isDeleteBusy && <Spinner />}
                      {isDeleteBusy ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
