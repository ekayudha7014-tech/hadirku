```markdown
# Hadirku (Demo Presensi Online)

Aplikasi demo sederhana "Hadirku" — backend Node.js + SQLite dan frontend HTML/JS.

Fitur utama:
- Login admin: username `admin`, password `12345`.
- Admin dashboard:
  - Manajemen user: tambah user (username, password, fullname).
  - Reset password user.
  - Laporan presensi: nama, waktu datang/pulang, foto datang/pulang (base64), lokasi (lat/lon).
  - Export CSV: admin dapat mengekspor laporan presensi ke file CSV melalui tombol "Export CSV".
- User:
  - Lihat & edit biodata.
  - Absen datang & absen pulang menggunakan kamera realtime (getUserMedia) dan GPS (navigator.geolocation).

Cara menjalankan:
1. Pastikan Node.js (v14+) sudah terpasang.
2. Ekstrak/clone proyek ini.
3. Jalankan:
   - npm install
   - npm start
4. Buka browser ke `http://localhost:3000`
   - Admin: buka `http://localhost:3000/public/login.html` lalu login admin.
   - Untuk user, setelah admin menambahkan user, login dengan kredensial user.

Catatan:
- Foto disimpan sebagai base64 di database (untuk demo). Pada produksi sebaiknya disimpan di storage file/Cloud.
- Geolocation akan meminta izin di browser. Pastikan menggunakan HTTPS untuk beberapa browser (localhost OK).
- Ini aplikasi demo, tidak untuk produksi tanpa penambahan validasi dan keamanan.
```