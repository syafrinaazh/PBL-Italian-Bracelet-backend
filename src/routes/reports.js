const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { imageUrl } = require('../middleware/upload');

router.use(auth);

const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli',
  'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// GET /api/reports/summary
router.get('/summary', async (req, res) => {
  const now = new Date();
  const awalBulan = new Date(now.getFullYear(), now.getMonth(), 1);
  const bulanDepan = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const awal6Bulan = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  // Senin sampai Minggu pada minggu ini
  const senin = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));

  const [orders] = await db.query(
    'SELECT created_at, total FROM orders WHERE created_at >= ?',
    [awal6Bulan]
  );

  const dailyData = HARI.map((label, i) => {
    const hari = new Date(senin.getFullYear(), senin.getMonth(), senin.getDate() + i);
    const value = orders.filter(
      (o) => new Date(o.created_at).toDateString() === hari.toDateString()
    ).length;
    return { label, value };
  });

  const monthlyData = Array.from({ length: 6 }, (_, i) => {
    const bulan = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const total = orders
      .filter((o) => {
        const d = new Date(o.created_at);
        return d.getMonth() === bulan.getMonth() && d.getFullYear() === bulan.getFullYear();
      })
      .reduce((sum, o) => sum + Number(o.total), 0);
    return {
      label: BULAN[bulan.getMonth()].slice(0, 3).replace('Agu', 'Agu'),
      value: Math.round(total / 100000) / 10, // dalam juta, 1 desimal
    };
  });

  const [items] = await db.query(
    `SELECT oi.product_name, oi.qty, p.image, c.name AS category
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     LEFT JOIN products p ON p.id = oi.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE o.created_at >= ? AND o.created_at < ?`,
    [awalBulan, bulanDepan]
  );

  const perKategori = {};
  const perCharm = {};
  let totalQty = 0;

  for (const it of items) {
    const qty = Number(it.qty);
    const kategori = it.category || 'Lainnya';
    perKategori[kategori] = (perKategori[kategori] || 0) + qty;
    totalQty += qty;

    perCharm[it.product_name] ||= {
      name: it.product_name,
      sold: 0,
      icon: it.product_name.slice(0, 2).toUpperCase(),
      image: imageUrl(it.image) || undefined,
    };
    perCharm[it.product_name].sold += qty;
  }

  const categories = Object.entries(perKategori)
    .sort((a, b) => b[1] - a[1])
    .map(([name, qty]) => ({ name, percent: Math.round((qty / totalQty) * 100) }));

  const topCharms = Object.values(perCharm)
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 3);

  res.json({
    period: `${BULAN[now.getMonth()]} ${now.getFullYear()}`,
    dailyData,
    monthlyData,
    categories,
    topCharms,
  });
});

module.exports = router;