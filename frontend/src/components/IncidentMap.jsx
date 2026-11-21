import { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";

import "leaflet/dist/leaflet.css";
import api from "../services/api";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const DEFAULT_CENTER = [15.9300, 120.8500];

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

function getPosition(incident) {
  const { latitude, longitude } = incident;

  if (
    latitude === null ||
    latitude === undefined ||
    latitude === "" ||
    longitude === null ||
    longitude === undefined ||
    longitude === ""
  ) {
    return null;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return [lat, lng];
}

function MapController({ points }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 12);
      return;
    }

    const bounds = L.latLngBounds(points.map(({ position }) => position));

    if (points.length === 1) {
      map.setView(points[0].position, 13);
      return;
    }

    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
  }, [map, points]);

  useEffect(() => {
    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ pan: false, debounceMoveend: true });
    });

    observer.observe(container);
    map.invalidateSize({ pan: false });

    return () => observer.disconnect();
  }, [map]);

  return null;
}

function FitIncidentsButton({ points }) {
  const map = useMap();

  const fitIncidents = () => {
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 12);
    } else if (points.length === 1) {
      map.setView(points[0].position, 13);
    } else {
      map.fitBounds(
        L.latLngBounds(points.map(({ position }) => position)),
        { padding: [36, 36], maxZoom: 14 },
      );
    }
  };

  return (
    <button
      className="incident-map-fit"
      type="button"
      onClick={fitIncidents}
      aria-label="Fit map to incident locations"
      title="Fit map to incident locations"
    >
      Fit incidents
    </button>
  );
}

function MapClickHandler({ onSelectLocation }) {
  useMapEvents({
    click(event) {
      onSelectLocation(event.latlng);
    },
  });

  return null;
}

const initialReportForm = {
  barangay_name: "",
  incident_type: "",
  title: "",
  description: "",
  location: "",
  severity: "Medium",
};

function IncidentMap({ incidents = [], onIncidentCreated }) {
  const [tileError, setTileError] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [reportForm, setReportForm] = useState(initialReportForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reportError, setReportError] = useState("");
  const points = useMemo(
    () => incidents.flatMap((incident, index) => {
      const position = getPosition(incident);
      return position
        ? [{ incident, index, position }]
        : [];
    }),
    [incidents],
  );
  const unmappedCount = incidents.length - points.length;

  const handleSelectLocation = ({ lat, lng }) => {
    setSelectedLocation({ lat, lng });
    setReportForm(initialReportForm);
    setReportError("");
  };

  const handleReportSubmit = async (event) => {
    event.preventDefault();
    if (!selectedLocation) return;

    setReportError("");

    const user = (() => {
      try {
        return JSON.parse(localStorage.getItem("user") || "null");
      } catch {
        return null;
      }
    })();

    if (!user?.id) {
      setReportError("Hindi makita ang officer account ID. Mag-sign in muli.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await api.post("/incident-reports", {
        ...reportForm,
        barangay_id: null,
        barangay_name: reportForm.barangay_name.trim(),
        officer_id: user.id,
        latitude: selectedLocation.lat,
        longitude: selectedLocation.lng,
        status: "Pending",
      });

      onIncidentCreated?.(response.data.report);
      setSelectedLocation(null);
      setReportForm(initialReportForm);
    } catch (error) {
      const serverMessage = error.response?.data?.error;
      if (
        error.response?.status === 500 &&
        serverMessage === "Failed to create incident report"
      ) {
        setReportError(
          "The server database has not been updated for Barangay names yet. Run the incident_reports_barangay_name.sql migration and redeploy the backend.",
        );
      } else {
        setReportError(
          serverMessage || "Hindi na-save ang incident report. Subukan muli.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="incident-map-shell">
      <div className="incident-map-status" aria-live="polite">
        <span className="incident-map-status-dot" />
        {points.length} of {incidents.length} incidents mapped
        <span className="incident-map-click-hint">Click map to report</span>
        {unmappedCount > 0 && (
          <span className="incident-map-unmapped">
            {unmappedCount} missing valid GPS coordinates
          </span>
        )}
      </div>

      <MapContainer
        center={DEFAULT_CENTER}
        zoom={12}
        scrollWheelZoom
        className="incident-map-canvas"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          eventHandlers={{
            tileerror: () => setTileError(true),
            tileload: () => setTileError(false),
          }}
        />
        <MapController points={points} />
        <FitIncidentsButton points={points} />
        <MapClickHandler onSelectLocation={handleSelectLocation} />

        {points.map(({ incident, index, position }) => (
          <Marker
            key={incident.id ?? incident.incident_id ?? `${index}-${position.join(",")}`}
            position={position}
          >
            <Popup>
              <div className="incident-map-popup">
                <h3>{incident.incident_type || incident.title || "Incident"}</h3>
                <p><strong>Barangay:</strong> {incident.barangay_name || incident.barangay || "Not specified"}</p>
                <p><strong>Location:</strong> {incident.location || "Not specified"}</p>
                <p><strong>Status:</strong> {incident.status || "Unknown"}</p>
                {incident.description && <p>{incident.description}</p>}
                <p className="incident-map-coordinates">
                  {position[0].toFixed(5)}, {position[1].toFixed(5)}
                </p>
              </div>
            </Popup>
          </Marker>
        ))}
        {selectedLocation && (
          <Marker position={[selectedLocation.lat, selectedLocation.lng]} />
        )}
      </MapContainer>

      {selectedLocation && (
        <div
          className="incident-report-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSubmitting) {
              setSelectedLocation(null);
            }
          }}
        >
          <form
            className="incident-report-dialog"
            onSubmit={handleReportSubmit}
            role="dialog"
            aria-modal="true"
            aria-labelledby="incident-report-title"
          >
            <div className="incident-report-dialog-heading">
              <div>
                <span className="incident-report-eyebrow">NEW MAP REPORT</span>
                <h2 id="incident-report-title">Report an incident</h2>
                <p>Pin location selected. Add details to save this report.</p>
              </div>
              <button
                type="button"
                className="incident-report-close"
                aria-label="Close incident report form"
                disabled={isSubmitting}
                onClick={() => setSelectedLocation(null)}
              >
                ×
              </button>
            </div>

            <div className="incident-report-coordinate">
              <span>PIN COORDINATES</span>
              <strong>
                {selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)}
              </strong>
            </div>

            {reportError && <p className="incident-report-error" role="alert">{reportError}</p>}

            <div className="incident-report-fields">
              <label>
                Incident type
                <select
                  required
                  value={reportForm.incident_type}
                  onChange={(event) => setReportForm({ ...reportForm, incident_type: event.target.value })}
                >
                  <option value="">Select type</option>
                  <option>Flood</option>
                  <option>Fire</option>
                  <option>Landslide</option>
                  <option>Road Accident</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Report title
                <input
                  required
                  maxLength="150"
                  value={reportForm.title}
                  onChange={(event) => setReportForm({ ...reportForm, title: event.target.value })}
                  placeholder="Short incident summary"
                />
              </label>
              <label>
                Barangay name
                <input
                  required
                  value={reportForm.barangay_name}
                  onChange={(event) => setReportForm({ ...reportForm, barangay_name: event.target.value })}
                  maxLength="150"
                  placeholder="Enter barangay"
                />
              </label>
              <label>
                Specific location / landmark
                <input
                  required
                  maxLength="200"
                  value={reportForm.location}
                  onChange={(event) => setReportForm({ ...reportForm, location: event.target.value })}
                  placeholder="Enter nearby landmark or address"
                />
              </label>
              <label>
                Severity
                <select
                  value={reportForm.severity}
                  onChange={(event) => setReportForm({ ...reportForm, severity: event.target.value })}
                >
                  <option>Low</option>
                  <option>Medium</option>
                  <option>High</option>
                  <option>Critical</option>
                </select>
              </label>
              <label className="incident-report-field-wide">
                Description
                <textarea
                  required
                  rows="3"
                  maxLength="2000"
                  value={reportForm.description}
                  onChange={(event) => setReportForm({ ...reportForm, description: event.target.value })}
                  placeholder="Describe what happened and any immediate needs"
                />
              </label>
            </div>

            <div className="incident-report-actions">
              <button
                type="button"
                className="incident-report-cancel"
                disabled={isSubmitting}
                onClick={() => setSelectedLocation(null)}
              >
                Cancel
              </button>
              <button type="submit" className="incident-report-submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving report..." : "Save incident report"}
              </button>
            </div>
          </form>
        </div>
      )}

      {incidents.length === 0 && (
        <div className="incident-map-empty">
          No incidents to display yet. Click a map location to create the first report.
        </div>
      )}

      {points.length === 0 && incidents.length > 0 && (
        <div className="incident-map-empty">
          Incident records are available, but none have valid GPS coordinates to map.
        </div>
      )}

      {tileError && (
        <div className="incident-map-tile-error" role="status">
          Map tiles are unavailable. Check your internet connection and try again.
        </div>
      )}
    </div>
  );
}

export default IncidentMap;
