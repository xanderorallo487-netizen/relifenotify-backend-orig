const express = require("express");
const pool = require("../config/db");
const QRCode = require("qrcode");
const { randomBytes } = require("crypto");

const router = express.Router();


// =====================================
// GET ALL EVACUEES
// =====================================

router.get("/", async (req, res) => {

  try {

    const result = await pool.query(`
      SELECT *
      FROM evacuee_attendance_tracking
      ORDER BY check_in_time DESC
    `);

    res.json(result.rows);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      error:
        "Failed to fetch evacuees"
    });

  }

});

router.get("/qr/:code", async (req, res) => {
  const code = req.params.code.trim();

  if (!code) {
    return res.status(400).json({ error: "QR code is required" });
  }

  try {
    const image = await QRCode.toBuffer(code, {
      type: "png",
      width: 240,
      margin: 1,
    });

    res.type("png").send(image);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to generate evacuee QR code" });
  }
});

router.post("/scan", async (req, res) => {
  const qrCode = typeof req.body.qr_code === "string"
    ? req.body.qr_code.trim()
    : "";
  const { action } = req.body;

  if (!qrCode || !["check-in", "check-out"].includes(action)) {
    return res.status(400).json({
      error: "A QR code and valid attendance action are required",
    });
  }

  try {
    const matches = await pool.query(
      `SELECT attendance_id
       FROM evacuee_attendance_tracking
       WHERE qr_code = $1
       ORDER BY check_in_time DESC`,
      [qrCode],
    );

    if (matches.rows.length === 0) {
      return res.status(404).json({ error: "No evacuee matches this QR code" });
    }

    if (matches.rows.length > 1) {
      return res.status(409).json({
        error: "This QR code is assigned to multiple evacuees",
      });
    }

    const attendanceId = matches.rows[0].attendance_id;
    const result = await pool.query(
      `UPDATE evacuee_attendance_tracking
       SET status = $1,
           check_in_time = CASE WHEN $2 = 'check-in' THEN CURRENT_TIMESTAMP ELSE check_in_time END,
           check_out_time = CASE WHEN $2 = 'check-out' THEN CURRENT_TIMESTAMP ELSE NULL END,
           updated_at = CURRENT_TIMESTAMP
       WHERE attendance_id = $3
       RETURNING *`,
      [
        action === "check-in" ? "Inside" : "Checked Out",
        action,
        attendanceId,
      ],
    );

    res.json({
      message: action === "check-in" ? "Evacuee checked in" : "Evacuee checked out",
      data: result.rows[0],
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to record QR attendance" });
  }
});


// =====================================
// CHECK IN EVACUEE
// =====================================

router.post("/", async (req, res) => {

  const {

    barangay_id,
    officer_id,

    evacuee_name,
    family_head,

    evacuation_center,

    qr_code,

    gender,
    age,

    contact_number,

    status,

    remarks

  } = req.body;

  if (
    typeof evacuee_name !== "string" ||
    !evacuee_name.trim() ||
    typeof evacuation_center !== "string" ||
    !evacuation_center.trim()
  ) {
    return res.status(400).json({
      error: "Evacuee name and evacuation center are required",
    });
  }

  try {

    const result = await pool.query(`
      INSERT INTO evacuee_attendance_tracking
      (
        barangay_id,
        officer_id,

        evacuee_name,
        family_head,

        evacuation_center,

        qr_code,

        gender,
        age,

        contact_number,

        status,

        remarks
      )

      VALUES
      (
        $1,$2,
        $3,$4,
        $5,
        $6,
        $7,$8,
        $9,
        $10,
        $11
      )

      RETURNING *
    `,
    [

      barangay_id,
      officer_id,

      evacuee_name,
      family_head,

      evacuation_center,

      typeof qr_code === "string" && qr_code.trim()
        ? qr_code.trim()
        : `QR-${randomBytes(8).toString("hex").toUpperCase()}`,

      gender,
      age,

      contact_number,

      status || "Inside",

      remarks,

    ]);

    res.status(201).json({

      message:
        "Evacuee checked in successfully",

      data:
        result.rows[0]

    });

  } catch (error) {

    console.error(error);

    res.status(500).json({
      error:
        "Failed to check in evacuee"
    });

  }

});


// =====================================
// UPDATE STATUS
// =====================================

router.put("/:id", async (req, res) => {

  const { id } = req.params;

  const {

    status,
    remarks

  } = req.body;

  try {

    let query = `
      UPDATE evacuee_attendance_tracking

      SET

        status = $1,
        remarks = $2,
        updated_at = CURRENT_TIMESTAMP
    `;

    if (
      status === "Checked Out"
    ) {

      query += `,
        check_out_time =
        CURRENT_TIMESTAMP
      `;

    }

    query += `
      WHERE attendance_id = $3
      RETURNING *
    `;

    const result =
      await pool.query(
        query,
        [
          status,
          remarks,
          id
        ]
      );

    res.json({

      message:
        "Evacuee status updated",

      data:
        result.rows[0]

    });

  } catch (error) {

    console.error(error);

    res.status(500).json({
      error:
        "Failed to update evacuee"
    });

  }

});

module.exports = router;