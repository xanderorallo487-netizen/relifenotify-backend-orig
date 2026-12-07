const fs = require("fs");
const path = require("path");
const pool = require("../src/config/db");

async function migrate() {
  let client;

  try {
    const migration = await fs.promises.readFile(
      path.join(__dirname, "..", "migrations", "001_beneficiary_dispatch_qr.sql"),
      "utf8"
    );
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query(migration);
    await client.query("COMMIT");
    console.log("Beneficiary QR dispatch migration completed");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Beneficiary QR migration rollback failed:", rollbackError);
      }
    }

    console.error("Beneficiary QR dispatch migration failed:", error);
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

migrate();
