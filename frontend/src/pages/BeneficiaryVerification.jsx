import { useCallback, useEffect, useState } from "react";
import { Html5QrcodeScanner } from "html5-qrcode";
import { useNavigate } from "react-router-dom";
import AdminLayout from "../components/AdminLayout";
import api from "../services/api";

function BeneficiaryVerification() {
  const navigate = useNavigate();
  const [beneficiaries, setBeneficiaries] = useState([]);
  const [residentIds, setResidentIds] = useState({});
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const fetchBeneficiaries = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get("/beneficiaries");
      setBeneficiaries(response.data.beneficiaries ?? []);
      setError("");
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ??
          "Unable to load beneficiary records. Please sign in with a staff account.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(fetchBeneficiaries, 0);
    return () => window.clearTimeout(timer);
  }, [fetchBeneficiaries]);

  useEffect(() => {
    if (!scannerOpen) return undefined;

    const scanner = new Html5QrcodeScanner(
      "beneficiary-qr-reader",
      { fps: 10, qrbox: { width: 240, height: 240 } },
      false,
    );
    scanner.render(
      (decodedText) => {
        setToken(decodedText.trim());
        setPreview(null);
        setScannerOpen(false);
        setMessage("QR token scanned. Preview it before confirming the handoff.");
        setError("");
      },
      () => {},
    );

    return () => {
      scanner.clear().catch((scannerError) => {
        console.error("Could not stop the QR scanner:", scannerError);
      });
    };
  }, [scannerOpen]);

  const linkResident = async (beneficiary) => {
    const residentId = Number(residentIds[beneficiary.id]);
    if (!Number.isInteger(residentId) || residentId < 1) {
      setError("Enter a valid resident account ID.");
      return;
    }
    if (
      !window.confirm(
        "Confirm that you checked this resident's identity in person before linking the account.",
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await api.post(`/beneficiaries/link/${beneficiary.id}`, {
        residentId,
        identityVerified: true,
      });
      setMessage(response.data.message);
      await fetchBeneficiaries();
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ?? "Could not link the resident account.",
      );
    } finally {
      setBusy(false);
    }
  };

  const previewToken = async () => {
    if (!token.trim()) {
      setError("Scan or enter the resident's QR token first.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    setPreview(null);
    try {
      const response = await api.post("/beneficiaries/preview", {
        token: token.trim(),
      });
      setPreview(response.data.beneficiary);
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ?? "Could not validate this QR token.",
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmHandoff = async () => {
    if (!preview) return;
    if (
      !window.confirm(
        `Confirm that the relief package was handed to ${preview.full_name}?`,
      )
    ) {
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await api.post("/beneficiaries/redeem", {
        token: token.trim(),
      });
      setMessage(response.data.message);
      setToken("");
      setPreview(null);
      await fetchBeneficiaries();
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ?? "Could not record this handoff.",
      );
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    sessionStorage.clear();
    navigate("/login");
  };

  return (
    <AdminLayout
      title="QR-Based Beneficiary Verification"
      subtitle="Verify resident accounts and record relief handoffs"
    >
      <main style={pageStyle}>
        <section style={panelStyle}>
          <h2 style={headingStyle}>Scan a resident QR token</h2>
          <p style={descriptionStyle}>
            Scan the one-time token shown in the resident app. Check the
            beneficiary details before separately confirming a completed handoff.
          </p>
          <div style={rowStyle}>
            <button
              type="button"
              onClick={() => {
                setError("");
                setMessage("");
                setScannerOpen((open) => !open);
              }}
              style={buttonStyle}
              disabled={busy}
            >
              {scannerOpen ? "Close scanner" : "Open camera scanner"}
            </button>
            <input
              aria-label="QR token"
              value={token}
              onChange={(event) => {
                setToken(event.target.value);
                setPreview(null);
              }}
              placeholder="Or enter the token manually"
              style={inputStyle}
            />
            <button
              type="button"
              onClick={previewToken}
              style={secondaryButtonStyle}
              disabled={busy}
            >
              Preview token
            </button>
          </div>
          {scannerOpen && (
            <div id="beneficiary-qr-reader" style={{ maxWidth: 420, marginTop: 16 }} />
          )}
          {preview && (
            <div style={previewStyle}>
              <strong>{preview.full_name}</strong>
              <span>
                Beneficiary code: {preview.beneficiary_code} · {preview.barangay}
              </span>
              <button
                type="button"
                onClick={confirmHandoff}
                style={buttonStyle}
                disabled={busy}
              >
                Confirm completed handoff
              </button>
            </div>
          )}
        </section>

        <section style={panelStyle}>
          <h2 style={headingStyle}>Beneficiary roster</h2>
          <p style={descriptionStyle}>
            Link an account only after confirming the resident&apos;s identity in
            person. This does not match accounts by name.
          </p>
          {error && <p role="alert" style={errorStyle}>{error}</p>}
          {message && <p role="status" style={successStyle}>{message}</p>}
          <div style={{ overflowX: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={tableHeaderStyle}>Beneficiary code</th>
                  <th style={tableHeaderStyle}>Full name</th>
                  <th style={tableHeaderStyle}>Barangay</th>
                  <th style={tableHeaderStyle}>Status</th>
                  <th style={tableHeaderStyle}>Resident account</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="5" style={emptyStyle}>Loading beneficiary records…</td></tr>
                ) : beneficiaries.length === 0 ? (
                  <tr><td colSpan="5" style={emptyStyle}>No beneficiary records found.</td></tr>
                ) : (
                  beneficiaries.map((beneficiary) => (
                    <tr key={beneficiary.id}>
                      <td style={cellStyle}>{beneficiary.beneficiary_code}</td>
                      <td style={cellStyle}>{beneficiary.full_name}</td>
                      <td style={cellStyle}>{beneficiary.barangay}</td>
                      <td style={cellStyle}>{beneficiary.relief_status}</td>
                      <td style={cellStyle}>
                        {beneficiary.resident_linked ? (
                          "Linked"
                        ) : (
                          <div style={rowStyle}>
                            <input
                              aria-label={`Resident account ID for ${beneficiary.full_name}`}
                              type="number"
                              min="1"
                              value={residentIds[beneficiary.id] ?? ""}
                              onChange={(event) =>
                                setResidentIds((current) => ({
                                  ...current,
                                  [beneficiary.id]: event.target.value,
                                }))
                              }
                              placeholder="Resident ID"
                              style={smallInputStyle}
                            />
                            <button
                              type="button"
                              onClick={() => linkResident(beneficiary)}
                              style={secondaryButtonStyle}
                              disabled={busy || beneficiary.relief_status?.toLowerCase() === "claimed"}
                            >
                              Link after ID check
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
        <button type="button" onClick={handleLogout} style={logoutButtonStyle}>
          Log out
        </button>
      </main>
    </AdminLayout>
  );
}

const pageStyle = {
  padding: "32px max(20px, 4%)",
  maxWidth: 1500,
  margin: "0 auto",
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
};
const panelStyle = {
  background: "#fff",
  padding: 28,
  borderRadius: 14,
  border: "1px solid #e2e8f0",
  marginBottom: 24,
};
const headingStyle = { margin: "0 0 8px", color: "#0f172a", fontSize: 22 };
const descriptionStyle = { margin: "0 0 20px", color: "#64748b", lineHeight: 1.5 };
const rowStyle = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 };
const inputStyle = {
  flex: "1 1 260px",
  minWidth: 180,
  padding: "11px 12px",
  border: "1px solid #cbd5e1",
  borderRadius: 6,
};
const smallInputStyle = { ...inputStyle, flex: "0 1 130px", minWidth: 110 };
const buttonStyle = {
  padding: "10px 14px",
  border: 0,
  borderRadius: 6,
  background: "#014421",
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
};
const secondaryButtonStyle = {
  ...buttonStyle,
  background: "#e2e8f0",
  color: "#0f172a",
};
const tableStyle = { width: "100%", borderCollapse: "collapse", textAlign: "left" };
const tableHeaderStyle = {
  padding: "12px 10px",
  borderBottom: "2px solid #e2e8f0",
  color: "#64748b",
  fontSize: 12,
  textTransform: "uppercase",
};
const cellStyle = { padding: "14px 10px", borderBottom: "1px solid #f1f5f9" };
const emptyStyle = { padding: 24, textAlign: "center", color: "#64748b" };
const previewStyle = {
  marginTop: 20,
  padding: 16,
  display: "grid",
  gap: 10,
  border: "1px solid #86efac",
  borderRadius: 8,
  background: "#f0fdf4",
};
const errorStyle = { color: "#b91c1c", fontWeight: 600 };
const successStyle = { color: "#15803d", fontWeight: 600 };
const logoutButtonStyle = {
  background: "transparent",
  border: "1px solid #cbd5e1",
  borderRadius: 6,
  padding: "9px 14px",
  cursor: "pointer",
};

export default BeneficiaryVerification;
