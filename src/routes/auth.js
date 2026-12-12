const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const auth = require('../middleware/auth');

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: 24 * 60 * 60 * 1000, // 1 hari
};

const sign = (u) =>
  jwt.sign({ id: u.id, email: u.email, role: u.role || 'customer' }, process.env.JWT_SECRET, {
    expiresIn: '1d',
  });

// POST /api/auth/register  (dipakai aplikasi mobile)
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body || {};
  const nama = String(name ?? '').trim();
  const mail = String(email ?? '').trim().toLowerCase();
  if (!nama || !mail || !password) {
    return res.status(400).json({ message: 'Nama, email, dan password wajib diisi' });
  }
  if (!/^\S+@\S+\.\S+$/.test(mail)) {
    return res.status(400).json({ message: 'Format email tidak valid' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ message: 'Password minimal 6 karakter' });
  }
  const [exist] = await db.query('SELECT id FROM users WHERE email = ?', [mail]);
  if (exist[0]) return res.status(409).json({ message: 'Email sudah terdaftar' });

  const hash = await bcrypt.hash(String(password), 10);
  const [r] = await db.query(
    "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer')",
    [nama, mail, hash]
  );
  res.status(201).json({ id: r.insertId, message: 'Pendaftaran berhasil' });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ message: 'Email dan password wajib diisi' });
  }
  const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [
    String(email).trim().toLowerCase(),
  ]);
  const user = rows[0];
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!ok) return res.status(401).json({ message: 'Email atau password salah' });

  const token = sign(user);
  res.cookie('token', token, COOKIE_OPTIONS); // untuk web admin (Next.js)
  res.json({
    token, // untuk Flutter: kirim sebagai header "Authorization: Bearer <token>"
    user: { id: user.id, name: user.name, email: user.email, role: user.role || 'customer' },
  });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token', { path: '/' });
  res.json({ message: 'Berhasil logout' });
});

router.get('/me', auth, async (req, res) => {
  const [rows] = await db.query('SELECT id, name, email, role FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0]) return res.status(404).json({ message: 'User tidak ditemukan' });
  res.json(rows[0]);
});

module.exports = router;