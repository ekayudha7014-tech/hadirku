const express = require('express');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const DB_FILE = path.join(__dirname, 'hadirku.db');
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ extended: true }));
app.use(session({
  secret: 'hadirku-secret-demo',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 } // 8 hours
}));
app.use('/public', express.static(path.join(__dirname, 'public')));

// Ensure DB
const dbExists = fs.existsSync(DB_FILE);
const db = new sqlite3.Database(DB_FILE);

db.serialize(() => {
  if (!dbExists) {
    db.run(`CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      password_hash TEXT,
      fullname TEXT,
      role TEXT DEFAULT 'user'
    )`);
    db.run(`CREATE TABLE attendances (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      date TEXT,
      checkin_time TEXT,
      checkout_time TEXT,
      checkin_photo TEXT,
      checkout_photo TEXT,
      checkin_lat REAL,
      checkin_lon REAL,
      checkout_lat REAL,
      checkout_lon REAL,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )`);
    const adminPass = bcrypt.hashSync('12345', 10);
    const adminId = uuidv4();
    db.run(`INSERT INTO users (id, username, password_hash, fullname, role) VALUES (?, ?, ?, ?, ?)`,
      [adminId, 'admin', adminPass, 'Administrator', 'admin']);
    console.log('Database initialized with admin/admin (password 12345)');
  }
});

// Helpers
function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  return res.status(401).json({ error: 'Unauthorized' });
}
function requireAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') return next();
  return res.status(403).json({ error: 'Forbidden: admin only' });
}
function todayDateStr() {
  const d = new Date();
  return d.toISOString().split('T')[0];
}

// Routes: serve pages
app.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/public/login.html');
  if (req.session.user.role === 'admin') return res.redirect('/public/admin.html');
  return res.redirect('/public/user.html');
});

// Auth API
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username and password required' });
  db.get('SELECT id, username, password_hash, fullname, role FROM users WHERE username = ?', [username], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(400).json({ error: 'Invalid credentials' });
    if (!bcrypt.compareSync(password, row.password_hash)) return res.status(400).json({ error: 'Invalid credentials' });
    req.session.user = { id: row.id, username: row.username, fullname: row.fullname, role: row.role };
    res.json({ ok: true, user: req.session.user });
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.json({ user: null });
  return res.json({ user: req.session.user });
});

// Admin: manage users
app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  db.all('SELECT id, username, fullname, role FROM users ORDER BY username', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ users: rows });
  });
});

app.post('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  const { username, password, fullname } = req.body;
  if (!username || !password || !fullname) return res.status(400).json({ error: 'username, password and fullname required' });
  const id = uuidv4();
  const hash = bcrypt.hashSync(password, 10);
  db.run('INSERT INTO users (id, username, password_hash, fullname, role) VALUES (?, ?, ?, ?, ?)',
    [id, username, hash, fullname, 'user'],
    function (err) {
      if (err) {
        if (err.message.includes('UNIQUE')) return res.status(400).json({ error: 'username already exists' });
        return res.status(500).json({ error: err.message });
      }
      res.json({ ok: true, id });
    });
});

// Admin: reset password
app.post('/api/admin/users/:id/reset', requireAuth, requireAdmin, (req, res) => {
  const userId = req.params.id;
  const newPassword = req.body.password || '12345';
  const hash = bcrypt.hashSync(newPassword, 10);
  db.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: 'user not found' });
    res.json({ ok: true, password: newPassword });
  });
});

// Admin: attendance report (JSON)
app.get('/api/admin/attendances', requireAuth, requireAdmin, (req, res) => {
  const q = `SELECT a.id, a.user_id, u.username, u.fullname, a.date, a.checkin_time, a.checkout_time,
             a.checkin_photo, a.checkout_photo, a.checkin_lat, a.checkin_lon, a.checkout_lat, a.checkout_lon
             FROM attendances a
             LEFT JOIN users u ON u.id = a.user_id
             ORDER BY a.date DESC, u.username`;
  db.all(q, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ attendances: rows });
  });
});

// Admin: attendance report (CSV)
app.get('/api/admin/attendances.csv', requireAuth, requireAdmin, (req, res) => {
  const q = `SELECT a.id, a.user_id, u.username, u.fullname, a.date, a.checkin_time, a.checkout_time,
             a.checkin_photo, a.checkout_photo, a.checkin_lat, a.checkin_lon, a.checkout_lat, a.checkout_lon
             FROM attendances a
             LEFT JOIN users u ON u.id = a.user_id
             ORDER BY a.date DESC, u.username`;
  db.all(q, [], (err, rows) => {
    if (err) return res.status(500).send('Error generating CSV: ' + err.message);

    // Helper to escape CSV values
    function esc(v) {
      if (v === null || v === undefined) return '';
      const s = String(v);
      if (s.includes('"')) return '"' + s.replace(/"/g, '""') + '"';
      if (s.includes(',') || s.includes('\n') || s.includes('\r')) return '"' + s + '"';
      return s;
    }

    const headers = [
      'tanggal',
      'username',
      'nama_lengkap',
      'waktu_datang',
      'waktu_pulang',
      'foto_datang',
      'foto_pulang',
      'lokasi_datang_lat',
      'lokasi_datang_lon',
      'lokasi_pulang_lat',
      'lokasi_pulang_lon'
    ];
    let csv = headers.join(',') + '\r\n';
    rows.forEach(r => {
      const row = [
        r.date,
        r.username || '',
        r.fullname || '',
        r.checkin_time || '',
        r.checkout_time || '',
        r.checkin_photo || '',
        r.checkout_photo || '',
        r.checkin_lat !== null && r.checkin_lat !== undefined ? r.checkin_lat : '',
        r.checkin_lon !== null && r.checkin_lon !== undefined ? r.checkin_lon : '',
        r.checkout_lat !== null && r.checkout_lat !== undefined ? r.checkout_lat : '',
        r.checkout_lon !== null && r.checkout_lon !== undefined ? r.checkout_lon : ''
      ];
      csv += row.map(esc).join(',') + '\r\n';
    });

    const fname = `hadirku-report-${new Date().toISOString().slice(0,10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(csv);
  });
});

// User: profile
app.get('/api/user/profile', requireAuth, (req, res) => {
  db.get('SELECT id, username, fullname, role FROM users WHERE id = ?', [req.session.user.id], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ profile: row });
  });
});

app.post('/api/user/profile', requireAuth, (req, res) => {
  const { fullname } = req.body;
  db.run('UPDATE users SET fullname = ? WHERE id = ?', [fullname, req.session.user.id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    req.session.user.fullname = fullname;
    res.json({ ok: true });
  });
});

// User: checkin
app.post('/api/user/checkin', requireAuth, (req, res) => {
  const userId = req.session.user.id;
  const { photo, lat, lon } = req.body;
  const date = todayDateStr();
  const time = new Date().toISOString();
  db.get('SELECT id FROM attendances WHERE user_id = ? AND date = ?', [userId, date], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (row) return res.status(400).json({ error: 'Sudah absen datang hari ini' });
    const id = uuidv4();
    db.run(`INSERT INTO attendances (id, user_id, date, checkin_time, checkin_photo, checkin_lat, checkin_lon)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, date, time, photo || null, lat || null, lon || null],
      function (err2) {
        if (err2) return res.status(500).json({ error: err2.message });
        res.json({ ok: true });
      });
  });
});

// User: checkout
app.post('/api/user/checkout', requireAuth, (req, res) => {
  const userId = req.session.user.id;
  const { photo, lat, lon } = req.body;
  const date = todayDateStr();
  const time = new Date().toISOString();
  db.get('SELECT id, checkout_time FROM attendances WHERE user_id = ? AND date = ?', [userId, date], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(400).json({ error: 'Belum absen datang hari ini' });
    if (row.checkout_time) return res.status(400).json({ error: 'Sudah absen pulang hari ini' });
    db.run(`UPDATE attendances SET checkout_time = ?, checkout_photo = ?, checkout_lat = ?, checkout_lon = ?
            WHERE id = ?`,
      [time, photo || null, lat || null, lon || null, row.id],
      function (err2) {
        if (err2) return res.status(500).json({ error: err2.message });
        res.json({ ok: true });
      });
  });
});

// Simple static pages
app.get('/public/login.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/public/admin.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/public/user.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'user.html')));

// Start
app.listen(PORT, () => {
  console.log(`Hadirku server running on http://localhost:${PORT}`);
});