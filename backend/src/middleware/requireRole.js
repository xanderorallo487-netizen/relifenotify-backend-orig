const pool = require("../config/db");

module.exports = (...allowedRoles) => async (req, res, next) => {
  const userId = Number(req.user?.id);
  if (!Number.isInteger(userId) || userId < 1) {
    return res.status(401).json({
      success: false,
      message: "Invalid session.",
    });
  }

  try {
    const result = await pool.query(
      "SELECT role FROM users WHERE id = $1",
      [userId]
    );
    const currentRole = result.rows[0]?.role;

    if (!currentRole || currentRole !== req.user.role ||
        !allowedRoles.includes(currentRole)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to perform this action.",
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};
