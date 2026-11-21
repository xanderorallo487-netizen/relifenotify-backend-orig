import { useCallback, useEffect, useRef, useState } from "react";

import api from "../../services/api";

import StaffHeader from "../../components/StaffHeader";
import StaffNavbar from "../../components/StaffNavbar";
import StaffFooter from "../../components/StaffFooter";

const emptyForm = {
  barangay_id: "",
  evacuee_name: "",
  family_head: "",
  evacuation_center: "",
  gender: "Male",
  age: "",
  contact_number: "",
  remarks: "",
};

function createQrCode() {
  const bytes = new Uint8Array(8);
  window.crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `QR-${suffix}`;
}

function EvacueeQrImage({ qrCode, evacueeName }) {
  const [image, setImage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;

    if (!qrCode) return undefined;

    api.get(`/beneficiaries/qr/${encodeURIComponent(qrCode)}`)
      .then((response) => {
        if (typeof response.data?.qr !== "string" || !response.data.qr.startsWith("data:image/")) {
          throw new Error("The QR generator returned an invalid image.");
        }
        if (active) setImage(response.data.qr);
      })
      .catch((requestError) => {
        console.error(`Failed to generate QR image for ${evacueeName}:`, requestError);
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [evacueeName, qrCode]);

  if (!image) {
    return (
      <div className="evacuee-qr-placeholder" role={error || !qrCode ? "img" : "status"} aria-label={error || !qrCode ? "QR code unavailable" : "Generating QR code"}>
        {error || !qrCode ? "QR unavailable" : "Generating QR..."}
      </div>
    );
  }

  return (
    <img
      className="evacuee-qr-image"
      src={image}
      alt={`QR attendance code for ${evacueeName}`}
      loading="lazy"
    />
  );
}

const EvacueeAttendanceTracking = () => {
  const [evacuees, setEvacuees] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");
  const [scanValue, setScanValue] = useState("");
  const [scanAction, setScanAction] = useState("check-in");
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanResult, setScanResult] = useState("");
  const videoRef = useRef(null);

  const fetchEvacuees = useCallback(async () => {
    try {
      const response = await api.get("/evacuee-attendance-tracking");
      setEvacuees(response.data);
      setLoadError("");
    } catch (error) {
      console.error("Failed to fetch evacuees:", error);
      setLoadError(
        error.response?.data?.error || "Hindi ma-load ang evacuee attendance.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(fetchEvacuees, 0);
    return () => window.clearTimeout(timer);
  }, [fetchEvacuees]);

  useEffect(() => {
    if (!scannerOpen) return undefined;

    let active = true;
    let stream;
    let animationFrame;
    const videoElement = videoRef.current;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerMessage("Hindi available ang camera. Ilagay ang QR code nang mano-mano.");
        return;
      }

      if (!("BarcodeDetector" in window)) {
        setScannerMessage("Hindi suportado ng browser ang QR scanning. Ilagay ang code nang mano-mano.");
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        if (!videoElement) return;
        videoElement.srcObject = stream;
        await videoElement.play();

        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const detectFrame = async () => {
          if (!active || !videoElement) return;
          try {
            const codes = await detector.detect(videoElement);
            if (codes[0]?.rawValue) {
              setScanValue(codes[0].rawValue);
              setScannerMessage("QR detected. Piliin ang attendance action at i-record.");
              setScannerOpen(false);
              return;
            }
          } catch (error) {
            console.error("QR scan failed:", error);
            setScannerMessage("Hindi mabasa ang QR. Subukan muli o ilagay ang code nang mano-mano.");
            setScannerOpen(false);
            return;
          }
          animationFrame = window.requestAnimationFrame(detectFrame);
        };

        animationFrame = window.requestAnimationFrame(detectFrame);
      } catch (error) {
        console.error("Could not start QR scanner:", error);
        setScannerMessage("Hindi mabuksan ang camera. Payagan ang camera o ilagay ang code nang mano-mano.");
      }
    };

    startCamera();
    return () => {
      active = false;
      window.cancelAnimationFrame(animationFrame);
      stream?.getTracks().forEach((track) => track.stop());
      if (videoElement) videoElement.srcObject = null;
    };
  }, [scannerOpen]);

  const handleChange = (event) => {
    setForm({ ...form, [event.target.name]: event.target.value });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setIsSubmitting(true);
    setFormError("");

    const officerId = (() => {
      try {
        return JSON.parse(localStorage.getItem("user") || "null")?.id || null;
      } catch {
        return null;
      }
    })();

    if (!officerId) {
      setFormError("Hindi makita ang staff account ID. Mag-sign in muli bago mag-register.");
      setIsSubmitting(false);
      return;
    }

    try {
      await api.post("/evacuee-attendance-tracking", {
        ...form,
        barangay_id: Number(form.barangay_id),
        officer_id: officerId,
        age: form.age ? Number(form.age) : null,
        qr_code: createQrCode(),
        status: "Inside",
      });
      setForm(emptyForm);
      await fetchEvacuees();
    } catch (error) {
      console.error("Failed to register evacuee:", error);
      setFormError(
        error.response?.data?.error || "Hindi nairehistro ang evacuee. Subukan muli.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleScanSubmit = async (event) => {
    event.preventDefault();
    setIsScanning(true);
    setScanError("");
    setScanResult("");

    try {
      const matches = evacuees.filter(
        (item) => item.qr_code?.trim() === scanValue.trim(),
      );
      if (matches.length === 0) {
        throw new Error("Walang evacuee na tumutugma sa QR code na ito.");
      }
      if (matches.length > 1) {
        throw new Error("Naka-assign ang QR code na ito sa higit sa isang evacuee.");
      }

      const evacuee = matches[0];
      const status = scanAction === "check-in" ? "Inside" : "Checked Out";
      await api.put(`/evacuee-attendance-tracking/${evacuee.attendance_id}`, {
        status,
        remarks: `QR scan: ${scanAction}`,
      });
      setScanResult(`${evacuee.evacuee_name} — ${status === "Inside" ? "checked in" : "checked out"}.`);
      setScanValue("");
      await fetchEvacuees();
    } catch (error) {
      console.error("Failed to record QR attendance:", error);
      setScanError(
        error.response?.data?.error || error.message || "Hindi na-record ang attendance. Subukan muli.",
      );
    } finally {
      setIsScanning(false);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      await api.put(`/evacuee-attendance-tracking/${id}`, {
        status,
        remarks: `Updated to ${status}`,
      });
      await fetchEvacuees();
    } catch (error) {
      console.error("Failed to update evacuee status:", error);
      setLoadError(error.response?.data?.error || "Hindi na-update ang evacuee status.");
    }
  };

  const insideCount = evacuees.filter((item) => item.status === "Inside").length;
  const checkedOutCount = evacuees.filter((item) => item.status === "Checked Out").length;

  return (
    <div className="staff-page-shell">
      <div className="staff-page-heading evacuee-page-heading">
        <div>
          <span className="evacuee-eyebrow">EVACUATION OPERATIONS</span>
          <h1>Evacuee attendance</h1>
          <p>Register evacuees and record arrivals or departures by QR code.</p>
        </div>
        <div className="evacuee-heading-count">
          <strong>{insideCount}</strong>
          <span>currently inside</span>
        </div>
      </div>

      <StaffHeader />
      <StaffNavbar />

      <main className="staff-page-content evacuee-content">
        <section className="evacuee-scan-panel">
          <div className="evacuee-panel-heading">
            <div>
              <span className="evacuee-eyebrow">FAST ATTENDANCE</span>
              <h2>Scan evacuee QR</h2>
              <p>Scan the evacuee's assigned code, or enter its code manually.</p>
            </div>
            <span className="evacuee-scan-icon" aria-hidden="true">⌗</span>
          </div>

          <form className="evacuee-scan-form" onSubmit={handleScanSubmit}>
            <label>
              QR code
              <input
                autoComplete="off"
                value={scanValue}
                onChange={(event) => setScanValue(event.target.value)}
                placeholder="Scan or enter QR code"
                required
              />
            </label>
            <label>
              Attendance action
              <select value={scanAction} onChange={(event) => setScanAction(event.target.value)}>
                <option value="check-in">Check in — mark as inside</option>
                <option value="check-out">Check out — mark as departed</option>
              </select>
            </label>
            <div className="evacuee-scan-actions">
              <button
                className="evacuee-button evacuee-button-secondary"
                type="button"
                onClick={() => {
                  setScannerMessage("");
                  setScannerOpen(true);
                }}
              >
                Open camera
              </button>
              <button className="evacuee-button evacuee-button-primary" type="submit" disabled={isScanning}>
                {isScanning ? "Recording..." : "Record attendance"}
              </button>
            </div>
          </form>

          {scannerOpen && (
            <div className="evacuee-camera">
              <video ref={videoRef} muted playsInline aria-label="QR code camera scanner" />
              <button
                type="button"
                className="evacuee-button evacuee-button-secondary"
                onClick={() => setScannerOpen(false)}
              >
                Close camera
              </button>
            </div>
          )}
          {scannerMessage && <p className="evacuee-message" role="status">{scannerMessage}</p>}
          {scanError && <p className="evacuee-error" role="alert">{scanError}</p>}
          {scanResult && <p className="evacuee-success" role="status">{scanResult}</p>}
        </section>

        <div className="evacuee-main-grid">
          <section className="evacuee-card evacuee-registration">
            <div className="evacuee-section-heading">
              <span className="evacuee-eyebrow">NEW REGISTRATION</span>
              <h2>Register evacuee</h2>
              <p>A unique QR attendance code is generated after registration.</p>
            </div>

            {formError && <p className="evacuee-error" role="alert">{formError}</p>}

            <form className="evacuee-registration-form" onSubmit={handleSubmit}>
              <label>
                Evacuee full name
                <input name="evacuee_name" value={form.evacuee_name} onChange={handleChange} required maxLength="150" />
              </label>
              <label>
                Evacuation center
                <input name="evacuation_center" value={form.evacuation_center} onChange={handleChange} required maxLength="150" />
              </label>
              <label>
                Family head
                <input name="family_head" value={form.family_head} onChange={handleChange} maxLength="150" />
              </label>
              <label>
                Barangay ID
                <input type="number" name="barangay_id" value={form.barangay_id} onChange={handleChange} min="1" step="1" required />
              </label>
              <label>
                Gender
                <select name="gender" value={form.gender} onChange={handleChange}>
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Age <span className="evacuee-optional">(optional)</span>
                <input type="number" name="age" value={form.age} onChange={handleChange} min="0" max="120" />
              </label>
              <label className="evacuee-field-wide">
                Contact number <span className="evacuee-optional">(optional)</span>
                <input name="contact_number" value={form.contact_number} onChange={handleChange} maxLength="30" />
              </label>
              <label className="evacuee-field-wide">
                Remarks <span className="evacuee-optional">(optional)</span>
                <textarea name="remarks" value={form.remarks} onChange={handleChange} rows="3" maxLength="1000" />
              </label>
              <button className="evacuee-button evacuee-button-primary evacuee-register-button" type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving registration..." : "Register and create QR"}
              </button>
            </form>
          </section>

          <section className="evacuee-card evacuee-board">
            <div className="evacuee-section-heading evacuee-board-heading">
              <div>
                <span className="evacuee-eyebrow">LIVE ROSTER</span>
                <h2>Evacuation attendance</h2>
                <p>{insideCount} inside · {checkedOutCount} checked out</p>
              </div>
              <button
                type="button"
                className="evacuee-refresh-button"
                onClick={fetchEvacuees}
                disabled={loading}
              >
                Refresh
              </button>
            </div>

            {loadError && <p className="evacuee-error" role="alert">{loadError}</p>}
            {loading ? (
              <p className="evacuee-empty">Loading attendance records...</p>
            ) : evacuees.length === 0 ? (
              <p className="evacuee-empty">Wala pang rehistradong evacuee.</p>
            ) : (
              <div className="evacuee-roster">
                {evacuees.map((item) => (
                  <article className="evacuee-roster-card" key={item.attendance_id}>
                    <EvacueeQrImage qrCode={item.qr_code} evacueeName={item.evacuee_name} />
                    <div className="evacuee-roster-details">
                      <div className="evacuee-roster-title">
                        <h3>{item.evacuee_name}</h3>
                        <span className={`evacuee-status evacuee-status-${item.status?.toLowerCase().replace(/\s+/g, "-")}`}>
                          {item.status}
                        </span>
                      </div>
                      <p><strong>Center:</strong> {item.evacuation_center || "—"}</p>
                      <p><strong>Family head:</strong> {item.family_head || "—"}</p>
                      <p><strong>QR ID:</strong> <code>{item.qr_code || "—"}</code></p>
                      <p><strong>Last check-in:</strong> {item.check_in_time ? new Date(item.check_in_time).toLocaleString() : "—"}</p>
                      {item.status !== "Inside" && (
                        <button
                          type="button"
                          className="evacuee-card-action"
                          onClick={() => updateStatus(item.attendance_id, "Inside")}
                        >
                          Mark inside
                        </button>
                      )}
                      {item.status === "Inside" && (
                        <button
                          type="button"
                          className="evacuee-card-action"
                          onClick={() => updateStatus(item.attendance_id, "Checked Out")}
                        >
                          Check out
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <StaffFooter />
    </div>
  );
};

export default EvacueeAttendanceTracking;
