const crypto = require("crypto");
const express = require("express");
const QRCode = require("qrcode");

const pool = require("../config/db");
const verifyToken = require("../middleware/authMiddleware");
const requireRole = require("../middleware/requireRole");

const router = express.Router();
const staffOnly = [verifyToken, requireRole("admin", "staff")];

function getTokenHash(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }

  return crypto.createHash("sha256").update(token).digest("hex");
}

router.get("/", ...staffOnly, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, beneficiary_code, full_name, barangay, contact_number,
              relief_status, resident_id IS NOT NULL AS resident_linked
       FROM beneficiaries
       ORDER BY full_name`
    );

    return res.json({ success: true, beneficiaries: result.rows });
  } catch (error) {
    return next(error);
  }
});

router.get("/qr/:code", ...staffOnly, async (req, res, next) => {
  const code = req.params.code;
  if (!code || code.length > 256) {
    return res.status(400).json({
      success: false,
      message: "Invalid QR code value.",
    });
  }

  try {
    const qr = await QRCode.toDataURL(code);
    return res.json({ success: true, qr });
  } catch (error) {
    return next(error);
  }
});

router.post("/link/:id", ...staffOnly, async (req, res, next) => {
  const beneficiaryId = Number(req.params.id);
  const residentId = Number(req.body?.residentId);

  if (!Number.isInteger(beneficiaryId) || beneficiaryId < 1 ||
      !Number.isInteger(residentId) || residentId < 1 ||
      req.body?.identityVerified !== true) {
    return res.status(400).json({
      success: false,
      message: "A valid resident ID and confirmed in-person identity check are required.",
    });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const beneficiaryResult = await client.query(
      `SELECT id, resident_id, relief_status
       FROM beneficiaries
       WHERE id = $1
       FOR UPDATE`,
      [beneficiaryId]
    );

    if (beneficiaryResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Beneficiary not found.",
      });
    }

    const beneficiary = beneficiaryResult.rows[0];
    if (String(beneficiary.relief_status).toLowerCase() === "claimed") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "A completed handoff cannot be relinked.",
      });
    }
    if (beneficiary.resident_id !== null) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "This beneficiary is already linked to a resident account.",
      });
    }

    const residentResult = await client.query(
      "SELECT id FROM residents WHERE id = $1",
      [residentId]
    );
    if (residentResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        success: false,
        message: "Resident account not found.",
      });
    }

    await client.query(
      "UPDATE beneficiaries SET resident_id = $1 WHERE id = $2",
      [residentId, beneficiaryId]
    );
    await client.query(
      `INSERT INTO beneficiary_dispatch_audit
         (beneficiary_id, resident_id, staff_user_id, action)
       VALUES ($1, $2, $3, 'identity_linked')`,
      [beneficiaryId, residentId, Number(req.user.id)]
    );
    await client.query("COMMIT");

    return res.json({
      success: true,
      message: "Resident account linked after identity verification.",
    });
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Beneficiary link rollback failed:", rollbackError);
      }
    }
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "This resident account is already linked to another beneficiary.",
      });
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/preview", ...staffOnly, async (req, res, next) => {
  const tokenHash = getTokenHash(req.body?.token);
  if (!tokenHash) {
    return res.status(400).json({
      success: false,
      message: "A valid QR token is required.",
    });
  }

  try {
    const result = await pool.query(
      `SELECT b.id, b.beneficiary_code, b.full_name, b.barangay
       FROM beneficiary_qr_tokens AS t
       JOIN beneficiaries AS b ON b.id = t.beneficiary_id
       WHERE t.token_hash = $1
         AND revoked_at IS NULL
         AND redeemed_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP
         AND b.resident_id IS NOT NULL
         AND LOWER(b.relief_status) <> 'claimed'`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "QR token is invalid, expired, or already used.",
      });
    }

    return res.json({ success: true, beneficiary: result.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.post("/redeem", ...staffOnly, async (req, res, next) => {
  const tokenHash = getTokenHash(req.body?.token);
  if (!tokenHash) {
    return res.status(400).json({
      success: false,
      message: "A valid QR token is required.",
    });
  }

  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const tokenReference = await client.query(
      `SELECT beneficiary_id
       FROM beneficiary_qr_tokens
       WHERE token_hash = $1`,
      [tokenHash]
    );

    if (tokenReference.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "QR token is invalid, expired, or already used.",
      });
    }

    const beneficiaryId = tokenReference.rows[0].beneficiary_id;
    const beneficiaryResult = await client.query(
      `SELECT id, relief_status, resident_id
       FROM beneficiaries
       WHERE id = $1
       FOR UPDATE`,
      [beneficiaryId]
    );
    const beneficiary = beneficiaryResult.rows[0];
    if (!beneficiary || !beneficiary.resident_id ||
        String(beneficiary.relief_status).toLowerCase() === "claimed") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "QR token is invalid, expired, or already used.",
      });
    }

    const tokenResult = await client.query(
      `SELECT id
       FROM beneficiary_qr_tokens AS t
       WHERE token_hash = $1
         AND beneficiary_id = $2
         AND t.revoked_at IS NULL
         AND t.redeemed_at IS NULL
         AND t.expires_at > CURRENT_TIMESTAMP
       FOR UPDATE`,
      [tokenHash, beneficiaryId]
    );

    if (tokenResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "QR token is invalid, expired, or already used.",
      });
    }

    const tokenId = tokenResult.rows[0].id;
    const staffUserId = Number(req.user.id);

    await client.query(
      `UPDATE beneficiary_qr_tokens
       SET redeemed_at = CURRENT_TIMESTAMP, redeemed_by_user_id = $2
       WHERE id = $1`,
      [tokenId, staffUserId]
    );
    await client.query(
      `UPDATE beneficiaries
       SET relief_status = 'Claimed'
       WHERE id = $1`,
      [beneficiaryId]
    );
    await client.query(
      `INSERT INTO relief_claims (beneficiary_id, claimed_at, claimed_by)
       VALUES ($1, CURRENT_TIMESTAMP, $2)`,
      [beneficiaryId, staffUserId]
    );
    await client.query(
      `INSERT INTO beneficiary_dispatch_audit
         (beneficiary_id, staff_user_id, action)
       VALUES ($1, $2, 'handoff_completed')`,
      [beneficiaryId, staffUserId]
    );
    await client.query("COMMIT");

    return res.json({ success: true, message: "Handoff recorded." });
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Beneficiary redemption rollback failed:", rollbackError);
      }
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
