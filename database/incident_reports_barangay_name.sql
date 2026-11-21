BEGIN;

ALTER TABLE incident_reports
  ADD COLUMN IF NOT EXISTS barangay_name VARCHAR(150);

ALTER TABLE incident_reports
  ALTER COLUMN barangay_id DROP NOT NULL;

COMMIT;
