const express = require("express");
const router = express.Router();
const db = require("../db");
const { generateInventoryInsight } = require("../services/aiService");

async function ensureAiInsightsTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS ai_insights (
      id INT AUTO_INCREMENT PRIMARY KEY,
      source VARCHAR(64) NOT NULL,
      focus_note VARCHAR(500) DEFAULT '',
      summary TEXT NOT NULL,
      insight_json JSON NOT NULL,
      is_verified TINYINT(1) NOT NULL DEFAULT 0,
      verified_by VARCHAR(120) DEFAULT NULL,
      verified_at DATETIME DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

function parseInsightJson(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// GET /api/ai/insights
router.get("/insights", async (req, res) => {
  try {
    await ensureAiInsightsTable();
    const [rows] = await db.query(
      `SELECT id, source, focus_note, summary, insight_json, is_verified, verified_by, verified_at, created_at
       FROM ai_insights
       ORDER BY id DESC
       LIMIT 20`
    );

    const data = rows.map((r) => ({
      ...r,
      is_verified: Boolean(r.is_verified),
      insight: parseInsightJson(r.insight_json),
    }));

    res.json({ insights: data });
  } catch (err) {
    console.error("GET /api/ai/insights error:", err);
    res.status(500).json({ message: "Gagal mengambil riwayat insight AI." });
  }
});

// POST /api/ai/insights
router.post("/insights", async (req, res) => {
  try {
    await ensureAiInsightsTable();
    const focusNote =
      typeof req.body?.focus_note === "string" ? req.body.focus_note : "";

    const [products] = await db.query(
      `SELECT p.id, p.name, p.stock, p.price, c.name AS category_name
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ORDER BY p.id ASC LIMIT 100`
    );

    const [orders] = await db.query(
      `SELECT id, status, total FROM orders ORDER BY id DESC LIMIT 50`
    );

    // Sertakan item per pesanan (tanpa data pelanggan) supaya AI bisa melihat
    // komponen yang sering dibeli bersamaan untuk ide paket.
    if (orders.length) {
      const [items] = await db.query(
        `SELECT order_id, product_name, qty FROM order_items WHERE order_id IN (?)`,
        [orders.map((o) => o.id)]
      );
      const byOrder = new Map();
      for (const it of items) {
        if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
        byOrder.get(it.order_id).push(it);
      }
      for (const o of orders) o.items = byOrder.get(o.id) || [];
    }

    const result = await generateInventoryInsight({
      products,
      orders,
      focusNote,
    });

    const [insertRes] = await db.query(
      `INSERT INTO ai_insights (source, focus_note, summary, insight_json, is_verified)
       VALUES (?, ?, ?, ?, 0)`,
      [
        result.source,
        focusNote.slice(0, 500),
        result.data.summary,
        JSON.stringify(result.data),
      ]
    );

    res.status(201).json({
      id: insertRes.insertId,
      source: result.source,
      is_verified: false,
      insight: result.data,
    });
  } catch (err) {
    console.error("POST /api/ai/insights error:", err);
    res
      .status(500)
      .json({ message: err.message || "Gagal membuat insight AI." });
  }
});

// PATCH /api/ai/insights/:id/verify
router.patch("/insights/:id/verify", async (req, res) => {
  try {
    await ensureAiInsightsTable();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "ID insight tidak valid." });
    }

    const verifiedBy =
      typeof req.body?.verified_by === "string" && req.body.verified_by.trim()
        ? req.body.verified_by.trim().slice(0, 120)
        : req.user?.email || "Admin";

    const [upd] = await db.query(
      `UPDATE ai_insights
       SET is_verified = 1, verified_by = ?, verified_at = NOW()
       WHERE id = ?`,
      [verifiedBy, id]
    );
    if (!upd.affectedRows) {
      return res.status(404).json({ message: "Insight tidak ditemukan." });
    }

    res.json({ id, is_verified: true, verified_by: verifiedBy });
  } catch (err) {
    console.error("PATCH /api/ai/insights/:id/verify error:", err);
    res.status(500).json({ message: "Gagal memverifikasi insight AI." });
  }
});

module.exports = router;