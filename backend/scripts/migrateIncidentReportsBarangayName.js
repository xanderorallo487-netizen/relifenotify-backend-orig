const pool = require("../src/config/db");

async function migrate() {
  let client;

  try {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(`
      ALTER TABLE incident_reports
      ADD COLUMN IF NOT EXISTS barangay_name VARCHAR(150)
    `);
    await client.query(`
      ALTER TABLE incident_reports
      ALTER COLUMN barangay_id DROP NOT NULL
    `);
    await client.query("COMMIT");
    console.log("Incident report barangay name migration completed");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Database migration rollback failed:", rollbackError);
      }
    }

    console.error("Incident report barangay name migration failed:", error);
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

migrate();
