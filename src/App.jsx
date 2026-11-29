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
  const [token, setToken] = useState("");
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [smtpUser, setSmtpUser] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const [stats, setStats] = useState({ total: 0, active: 0, pending: 0, paid: 0, suspended: 0 });
  const [customers, setCustomers] = useState([]);
  const [portalSettings, setPortalSettings] = useState({ autoEmailOnPaid: false, autoApproveOnRequest: false });
  const [settingsSaving, setSettingsSaving] = useState(false);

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

  useEffect(() => {
    fetch("/api/admin/auth/status")
      .then((r) => parseApiResponse(r))
      .then((data) => {
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        setSmtpConfigured(Boolean(data.smtpConfigured));
      })
      .catch(() => setError("Backend server unreachable."))
      .finally(() => setAuthLoading(false));
  }, []);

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
      setStats(data.stats || { total: 0, active: 0, pending: 0, paid: 0, suspended: 0 });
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

  function handleGenerateClick(customer, markPaidNow = false) {
    if (!customer.email && emailPromptId !== customer._id) {
      setEmailPromptId(customer._id);
      setEmailInput("");
      return;
    }
    const payload = {};
    if (markPaidNow) payload.markPaid = true;
    if (emailPromptId === customer._id && emailInput.trim()) {
      payload.email = emailInput.trim();
    }
    runAction(customer._id, "generate", "/generate-code", "POST", payload);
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

  if (authLoading) {
    return (
      <div className="mb-page" style={{ textAlign: "center", paddingTop: 80 }}>
        <Spinner large />
        <div style={{ marginTop: 12, color: "#475569", fontSize: 14 }}>Loading MoveBack Admin...</div>
      </div>
    );
  }

  if (!token) {
    return (
      <div style={{ maxWidth: 420, margin: "60px auto", padding: 16 }}>
        <div style={styles.card}>
          <h2 style={{ marginTop: 0 }}>
            {needsBootstrap ? "Set Admin Password" : "MoveBack Admin Login"}
          </h2>
          <p style={{ color: "#475569", fontSize: 14 }}>
            {needsBootstrap
              ? "Create your first admin password (min 6 chars) to manage paid Lifetime activations."
              : "Sign in to verify payments, generate single-device codes, and email customers."}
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
      <div style={styles.header}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>MoveBack Lifetime Admin</h1>
          <div style={{ color: "#475569", fontSize: 13, marginTop: 2 }}>
            Gmail SMTP (App Password):{" "}
            <strong style={{ color: smtpConfigured ? "#15803d" : "#b45309" }}>
              {smtpConfigured ? `Connected (${smtpUser || "Ready"})` : "Not Configured in Render"}
            </strong>
          </div>
        </div>
        <div className="mb-header-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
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

      {/* Auto Generate & Email Mode Settings */}
      <div style={{ ...styles.card, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8 }}>
          <strong style={{ fontSize: 15 }}>Automation Settings (Code &amp; Email)</strong>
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
                Mark Paid click karte hi 1 step me code generate aur email send ho jayega.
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
        </div>
      </div>

      <div className="mb-stats-grid">
        <div style={styles.card}>
          <div style={{ fontSize: 12, color: "#475569" }}>Active Lifetime</div>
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
            {["ALL", "PENDING", "PAID", "ACTIVE", "SUSPENDED"].map((tab) => (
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

      {error && (
        <div style={{ ...styles.card, color: "#b91c1c", background: "#fef2f2", border: "1px solid #fecaca", marginBottom: 14 }}>
          {error}
        </div>
      )}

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
            const isDeleteBusy = busyAction === `${c._id}:delete`;

            return (
              <div key={c._id} style={styles.card}>
                <div className="mb-customer-row">
                  <div className="mb-customer-info">
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 16 }}>{c.customerName}</strong>
                      <span
                        style={styles.badge(
                          c.status === "ACTIVE" ? "#dcfce7" : c.status === "PENDING" ? "#fef3c7" : "#fee2e2",
                          c.status === "ACTIVE" ? "#166534" : c.status === "PENDING" ? "#92400e" : "#991b1b"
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
                        {isPaid ? "PAID • LIFETIME" : "UNPAID"}
                      </span>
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
                    <button
                      type="button"
                      disabled={rowBusy}
                      onClick={() => runAction(c._id, "paid", "/mark-paid", "POST", { paid: !isPaid })}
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
                            ? "Regenerate & Email Code"
                            : "Generate & Email Code"}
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
                        {isGenBusy ? "Sending Code..." : "Paid & Email Code"}
                      </button>
                    )}

                    {c.status === "ACTIVE" ? (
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
                    ) : (
                      isPaid && (
                        <button
                          type="button"
                          disabled={rowBusy}
                          onClick={() => runAction(c._id, "status", "/activate", "POST")}
                          className="mb-btn"
                          style={styles.secondaryBtn}
                        >
                          {isStatusBusy && <Spinner />}
                          {isStatusBusy ? "Activating..." : "Direct Activate"}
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
