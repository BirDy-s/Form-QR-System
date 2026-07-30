const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const QRCode = require('qrcode');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database('./database.sqlite', (err) => {
  if (err) console.error('Gagal buka database:', err.message);
  else console.log('Terhubung ke database SQLite.');
});

db.run(`
  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode_id TEXT UNIQUE,
    name TEXT,
    total_access INTEGER,
    is_checked_in BOOLEAN DEFAULT 0,
    checked_in_at DATETIME NULL
  )
`);

// ==========================================
// API 1: SUBMIT REGISTRASI (ID: A001, A002...)
// ==========================================
app.post('/api/register', (req, res) => {
  const { name, total_access } = req.body;
  
  if (!name || total_access === undefined) {
    return res.status(400).json({ error: 'Seluruh kolom wajib diisi!' });
  }

  const totalPeople = parseInt(total_access, 10);
  if (totalPeople < 1) {
    return res.status(400).json({ error: 'Jumlah orang minimal 1!' });
  }

  db.get('SELECT MAX(id) as maxId FROM registrations', async (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });

    const nextIdNumber = (row && row.maxId ? row.maxId : 0) + 1;
    const barcode_id = 'A' + String(nextIdNumber).padStart(3, '0');

    try {
      const qrImageBase64 = await QRCode.toDataURL(barcode_id, {
        margin: 2,
        width: 250,
        color: { dark: '#1e293b', light: '#ffffff' }
      });

      const sql = `INSERT INTO registrations (barcode_id, name, total_access) VALUES (?, ?, ?)`;
      db.run(sql, [barcode_id, name, totalPeople], function(err) {
        if (err) return res.status(500).json({ error: 'Gagal menyimpan ke database' });
        
        res.json({
          success: true,
          data: {
            barcode_id,
            name,
            total_access: totalPeople,
            qr_image: qrImageBase64
          }
        });
      });
    } catch (error) {
      res.status(500).json({ error: 'Gagal generate QR Code' });
    }
  });
});

// ==========================================
// API 2: CEK STATUS BARCODE
// ==========================================
app.get('/api/check/:barcode_id', (req, res) => {
  const { barcode_id } = req.params;
  db.get(`SELECT * FROM registrations WHERE barcode_id = ?`, [barcode_id], (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    if (!row) return res.status(404).json({ error: 'Barcode tidak ditemukan!' });
    res.json({ success: true, data: row });
  });
});

// ==========================================
// API 3: KONFIRMASI CHECK-IN
// ==========================================
app.post('/api/check-in', (req, res) => {
  const { barcode_id } = req.body;
  
  db.get(`SELECT is_checked_in, checked_in_at FROM registrations WHERE barcode_id = ?`, [barcode_id], (err, row) => {
    if (err || !row) return res.status(404).json({ error: 'Data tidak ditemukan' });
    
    if (row.is_checked_in) {
      return res.status(400).json({ 
        error: `Registrasi sudah diverifikasi pada ${new Date(row.checked_in_at).toLocaleTimeString('id-ID')}` 
      });
    }

    const checked_in_at = new Date().toISOString();
    db.run(`UPDATE registrations SET is_checked_in = 1, checked_in_at = ? WHERE barcode_id = ?`, 
      [checked_in_at, barcode_id], 
      function(err) {
        if (err) return res.status(500).json({ error: 'Gagal memperbarui status' });
        res.json({ success: true, message: 'Verifikasi kehadiran berhasil dicatat!' });
      }
    );
  });
});

// ==========================================
// API 4: AMBIL RIWAYAT SCAN (DIPERBANYAK JADI 25)
// ==========================================
app.get('/api/history', (req, res) => {
  const sql = `SELECT barcode_id, name, total_access, checked_in_at 
               FROM registrations 
               WHERE is_checked_in = 1 
               ORDER BY checked_in_at DESC 
               LIMIT 25`;

  db.all(sql, [], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json({ success: true, data: rows });
  });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});