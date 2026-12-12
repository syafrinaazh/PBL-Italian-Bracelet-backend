// Endpoint untuk APLIKASI MOBILE (pelanggan). Semua butuh login (token).
const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { imageUrl } = require('../middleware/upload');

router.use(auth);

const ONGKIR = 15000;   // harus sama dengan Pesanan.ongkir di Flutter
const LAYANAN = 1000;   // harus sama dengan Pesanan.layanan di Flutter
const METODE = ['QRIS', 'Transfer Bank'];

const httpErr = (status, message) => Object.assign(new Error(message), { status });

// GET /api/shop/products  -> daftar charm + stok (untuk Builder)
router.get('/products', async (req, res) => {
  const [rows] = await db.query(
    `SELECT p.id, p.name, p.price, p.stock, p.image, c.name AS category_name
     FROM products p LEFT JOIN categories c ON c.id = p.category_id
     ORDER BY p.id`
  );
  res.json({ data: rows.map((p) => ({ ...p, image_url: imageUrl(p.image) })) });
});

// POST /api/shop/orders
// body: { payment: 'QRIS'|'Transfer Bank', address?, items: [{ qty, charm_ids: [productId,...] }] }
router.post('/orders', async (req, res, next) => {
  const { payment, address, items } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Item pesanan kosong' });
  }
  const metode = METODE.includes(payment) ? payment : 'QRIS';

  // kebutuhan per produk (qty desain x jumlah charm yang sama di desain itu)
  const need = new Map();
  for (const it of items) {
    const qty = Number(it.qty);
    const ids = Array.isArray(it.charm_ids) ? it.charm_ids : [];
    if (!Number.isInteger(qty) || qty < 1 || qty > 20 || ids.length === 0) {
      return res.status(400).json({ message: 'Desain tidak valid (belum ada charm)' });
    }
    for (const raw of ids) {
      const id = Number(raw);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: 'ID charm tidak valid' });
      }
      need.set(id, (need.get(id) || 0) + qty);
    }
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[user]] = await conn.query('SELECT name, phone FROM users WHERE id = ?', [req.user.id]);
    if (!user) throw httpErr(401, 'Akun tidak ditemukan, silakan login ulang');

    const [prods] = await conn.query(
      'SELECT id, name, price, stock FROM products WHERE id IN (?) FOR UPDATE',
      [[...need.keys()]]
    );
    const byId = new Map(prods.map((p) => [p.id, p]));

    let subtotal = 0;
    const lines = [];
    for (const [id, qty] of need) {
      const p = byId.get(id);
      if (!p) throw httpErr(404, `Charm ID ${id} tidak ditemukan`);
      if (p.stock < qty) throw httpErr(400, `Stok ${p.name} tidak mencukupi (sisa ${p.stock})`);
      subtotal += Number(p.price) * qty;
      lines.push({ p, qty });
    }

    // orders.total = subtotal barang (agar laporan admin tetap konsisten)
    const [o] = await conn.query(
      `INSERT INTO orders
        (customer_name, phone, address, payment, status, total, user_id, shipping_cost, service_fee)
       VALUES (?, ?, ?, ?, 'Baru', ?, ?, ?, ?)`,
      [user.name, user.phone || null, address || null, metode, subtotal, req.user.id, ONGKIR, LAYANAN]
    );

    for (const { p, qty } of lines) {
      await conn.query(
        'INSERT INTO order_items (order_id, product_id, product_name, qty, price) VALUES (?,?,?,?,?)',
        [o.insertId, p.id, p.name, qty, Number(p.price)]
      );
      await conn.query('UPDATE products SET stock = stock - ? WHERE id = ?', [qty, p.id]);
    }

    await conn.commit();
    const tgl = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.status(201).json({
      id: o.insertId,
      invoice: `INV-${tgl}-${String(o.insertId).padStart(3, '0')}`,
      status: 'Baru',
      subtotal,
      shipping_cost: ONGKIR,
      service_fee: LAYANAN,
      grand_total: subtotal + ONGKIR + LAYANAN,
    });
  } catch (e) {
    await conn.rollback();
    if (e.status) return res.status(e.status).json({ message: e.message });
    next(e);
  } finally {
    conn.release();
  }
});

// GET /api/shop/orders/mine  -> pesanan milik pengguna yang login
router.get('/orders/mine', async (req, res) => {
  const [orders] = await db.query(
    `SELECT id, status, payment, total, shipping_cost, service_fee, created_at
     FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC`,
    [req.user.id]
  );
  if (!orders.length) return res.json({ data: [] });

  const [items] = await db.query(
    'SELECT order_id, product_name, qty, price FROM order_items WHERE order_id IN (?)',
    [orders.map((o) => o.id)]
  );
  const byOrder = {};
  for (const it of items) (byOrder[it.order_id] ||= []).push(it);

  res.json({
    data: orders.map((o) => ({
      ...o,
      grand_total: Number(o.total) + Number(o.shipping_cost) + Number(o.service_fee),
      items: byOrder[o.id] || [],
    })),
  });
});

module.exports = router;