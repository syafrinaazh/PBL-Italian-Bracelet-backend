// Pasang SETELAH auth. Hanya akun dengan role 'admin' yang lolos.
module.exports = function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ message: 'Hanya admin yang boleh mengakses' });
  }
  next();
};