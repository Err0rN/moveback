import React, { useEffect, useState } from "react";

const styles = {
  page: { maxWidth: 1060, margin: "0 auto", padding: "24px 16px 48px" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 },
  card: { background: "#fff", borderRadius: 14, padding: 18, boxShadow: "0 1px 4px rgba(0,0,0,0.08)" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12, marginBottom: 18 },
  statValue: { fontSize: 28, fontWeight: 700, margin: "6px 0 0" },
  btn: { padding: "8px 14px", borderRadius: 8, border: "none", cursor: "pointer", fontWeight: 600, fontSize: 13 },
  primaryBtn: { background: "#006b76", color: "#fff" },
  paidBtn: { background: "#15803d", color: "#fff" },
  secondaryBtn: { background: "#e6eff0", color: "#102428" },
  dangerBtn: { background: "#fde8e8", color: "#b91c1c" },
  input: { width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 },
  badge: (bg, fg) => ({
    display: "inline-block",
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
    background: bg,
    color: fg,
  }),
};

export default function App() {
  const [token, setToken] = useState("");
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const [stats, setStats] = useState({ total: 0, active: 0, pending: 0, paid: 0, suspended: 0 });
  const [customers, setCustomers] = useState([]);
  const [filter, setFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [generatedNotice, setGeneratedNotice] = useState(null);

  useEffect(() => {
    fetch("/api/admin/auth/status")
      .then((r) => r.json())
      .then((data) => {
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        setSmtpConfigured(Boolean(data.smtpConfigured));
      })
      .catch(() => setError("Backend server unreachable."))
      .finally(() => setAuthLoading(false));
  }, []);

  async function loadCustomers(authToken = token) {
    if (!authToken) return;
    setError("");
    try {
      const res = await fetch("/api/admin/customers", {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        setToken("");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load customers");
      setStats(data.stats || { total: 0, active: 0, pending: 0, paid: 0, suspended: 0 });
      setCustomers(data.customers || []);
      setSmtpConfigured(Boolean(data.smtpConfigured));
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    if (token) loadCustomers(token);
  }, [token]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");
    const endpoint = needsBootstrap ? "/api/admin/auth/bootstrap" : "/api/admin/auth/login";
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Authentication failed");
      setNeedsBootstrap(false);
      setPassword("");
      setToken(data.token);
    } catch (e) {
      setAuthError(e.message);
    }
  }

  async function runAction(id, path, method = "POST", body = null) {
    setBusyId(id);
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
      const data = await res.json();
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
      await loadCustomers(token);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId("");
    }
  }

  if (authLoading) {
    return <div style={{ ...styles.page, textAlign: "center" }}>Loading MoveBack Admin...</div>;
  }

  if (!token) {
    return (
      <div style={{ maxWidth: 400, margin: "80px auto", padding: 16 }}>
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
            />
            {authError && <div style={{ color: "#b91c1c", fontSize: 13 }}>{authError}</div>}
            <button type="submit" style={{ ...styles.btn, ...styles.primaryBtn, padding: "11px" }}>
              {needsBootstrap ? "Save Password & Enter" : "Sign In"}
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
    <div style={styles.page}>
      <div style={styles.header}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>MoveBack Lifetime Admin Portal</h1>
          <div style={{ color: "#475569", fontSize: 13 }}>
            Gmail SMTP:{" "}
            <strong style={{ color: smtpConfigured ? "#15803d" : "#b45309" }}>
              {smtpConfigured ? "Connected" : "Not configured (add SMTP_USER & SMTP_PASS in Render)"}
            </strong>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => loadCustomers(token)} style={{ ...styles.btn, ...styles.secondaryBtn }}>
            Refresh
          </button>
          <button onClick={() => setToken("")} style={{ ...styles.btn, ...styles.dangerBtn }}>
            Logout
          </button>
        </div>
      </div>

      <div style={styles.grid}>
        <div style={styles.card}>
          <div style={{ fontSize: 13, color: "#475569" }}>Active Lifetime Devices</div>
          <div style={{ ...styles.statValue, color: "#15803d" }}>{stats.active}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 13, color: "#475569" }}>Paid Customers</div>
          <div style={{ ...styles.statValue, color: "#006b76" }}>{stats.paid}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 13, color: "#475569" }}>Pending Requests</div>
          <div style={{ ...styles.statValue, color: "#b45309" }}>{stats.pending}</div>
        </div>
        <div style={styles.card}>
          <div style={{ fontSize: 13, color: "#475569" }}>Total Devices</div>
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
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700, color: "#166534" }}>
                Single-Device Code Generated for {generatedNotice.customerName}
              </div>
              <div style={{ fontFamily: "monospace", fontSize: 18, fontWeight: 700, margin: "6px 0" }}>
                {generatedNotice.code}
              </div>
              <div style={{ fontSize: 13, color: "#1e293b" }}>
                Bound IMEI / Device ID: <strong>{generatedNotice.deviceId}</strong> •{" "}
                {generatedNotice.emailSent
                  ? `Email sent to ${generatedNotice.email}`
                  : `Email not sent (${generatedNotice.emailNote}) — share code manually or configure SMTP`}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                onClick={() => navigator.clipboard?.writeText(generatedNotice.code)}
                style={{ ...styles.btn, ...styles.primaryBtn }}
              >
                Copy Code
              </button>
              <button
                onClick={() => setGeneratedNotice(null)}
                style={{ ...styles.btn, ...styles.secondaryBtn }}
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
                style={{
                  ...styles.btn,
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
            style={{ ...styles.input, maxWidth: 300 }}
          />
        </div>
      </div>

      {error && (
        <div style={{ ...styles.card, color: "#b91c1c", marginBottom: 14 }}>{error}</div>
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {visibleCustomers.length === 0 ? (
          <div style={{ ...styles.card, textAlign: "center", color: "#64748b" }}>
            No matching customer devices found.
          </div>
        ) : (
          visibleCustomers.map((c) => {
            const isPaid = c.paymentStatus === "PAID";
            return (
              <div key={c._id} style={styles.card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
                    <div style={{ fontFamily: "monospace", fontSize: 13, marginTop: 4 }}>
                      IMEI / Device ID: <strong>{c.deviceId}</strong> ({c.deviceModel || "Android"})
                    </div>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                      {c.email ? `Email: ${c.email} • ` : "No email • "}
                      {c.phone ? `Mobile: ${c.phone} • ` : ""}
                      Requested: {new Date(c.requestedAt || c.createdAt).toLocaleString()}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      disabled={busyId === c._id}
                      onClick={() => runAction(c._id, "/mark-paid", "POST", { paid: !isPaid })}
                      style={{ ...styles.btn, ...(isPaid ? styles.secondaryBtn : styles.paidBtn) }}
                    >
                      {isPaid ? "Mark Unpaid" : "Mark Paid"}
                    </button>

                    {c.status !== "ACTIVE" && (
                      <button
                        disabled={busyId === c._id || !isPaid}
                        title={isPaid ? "Generate single-device code & email customer" : "Mark Paid first"}
                        onClick={() => runAction(c._id, "/generate-code", "POST")}
                        style={{
                          ...styles.btn,
                          ...styles.primaryBtn,
                          opacity: isPaid ? 1 : 0.45,
                          cursor: isPaid ? "pointer" : "not-allowed",
                        }}
                      >
                        {c.hasCode ? "Regenerate & Email Code" : "Generate & Email Code"}
                      </button>
                    )}

                    {c.status === "ACTIVE" ? (
                      <button
                        disabled={busyId === c._id}
                        onClick={() => runAction(c._id, "/deactivate", "POST")}
                        style={{ ...styles.btn, ...styles.secondaryBtn }}
                      >
                        Suspend
                      </button>
                    ) : (
                      isPaid && (
                        <button
                          disabled={busyId === c._id}
                          onClick={() => runAction(c._id, "/activate", "POST")}
                          style={{ ...styles.btn, ...styles.secondaryBtn }}
                        >
                          Direct Activate
                        </button>
                      )
                    )}

                    <button
                      disabled={busyId === c._id}
                      onClick={() => runAction(c._id, "", "DELETE")}
                      style={{ ...styles.btn, ...styles.dangerBtn }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
