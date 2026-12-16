const path = require('path');
const dotenv = require('dotenv');

// Muat .env dari beberapa lokasi yang mungkin (nilai yang sudah terisi tidak ditimpa).
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, './.env') });

const express = require('express');
// Supaya error di route async masuk ke penangan error (bukan bikin server hang)
try { require('express-async-errors'); } catch (e) { /* tidak terpasang: dilewati */ }
const cors = require('cors');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const { UPLOAD_DIR } = require('./middleware/upload');
const auth = require('./middleware/auth');
const requireAdmin = require('./middleware/requireAdmin');

const admin = [auth, requireAdmin]; // login + harus role admin

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET belum diisi di file .env');
  process.exit(1);
}

const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000', credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use('/api/uploads', express.static(UPLOAD_DIR, { maxAge: '365d', immutable: true }));

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/shop', require('./routes/shop'));                        // untuk aplikasi MOBILE
app.use('/api/categories', ...admin, require('./routes/categories'));  // untuk web ADMIN
app.use('/api/products', ...admin, require('./routes/products'));
app.use('/api/enhance', ...admin, require('./routes/enhance'));
app.use('/api/orders', ...admin, require('./routes/orders'));
app.use('/api/reports', ...admin, require('./routes/reports'));
app.use('/api/stats', ...admin, require('./routes/stats'));
app.use('/api/ai', ...admin, require('./routes/ai'));

app.use((req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan' }));

// Penangan error terpusat
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran gambar maksimal 2 MB' : err.message;
    return res.status(400).json({ message: msg });
  }
  if (err.status === 400) return res.status(400).json({ message: err.message });
  console.error('ERROR SERVER:', err); // error asli muncul di terminal backend
  res.status(500).json({ message: 'Terjadi kesalahan pada server' });
});

// Default 4000 supaya tidak bentrok dengan frontend Next.js (port 3000)
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server jalan di http://localhost:${PORT}`));