# 📘 ABSENSI PKL DIGITAL — Panduan Lengkap

Website absensi PKL berbasis **HTML + CSS + JavaScript murni** (tanpa framework),
dengan tampilan **liquid glass** bertema hijau, putih, dan pink kemerahan.
Responsif untuk **desktop maupun mobile**.

> 🔒 **Kredensial akun sengaja TIDAK ditampilkan di halaman website mana pun.**
> Semua username/password hanya tercantum di README ini (bagian 3).
>
> ✨ Halaman awal sengaja dibuat sangat minimal: hanya identitas dan form masuk.
> Penjelasan fitur, daftar akun, dan panduan seluruhnya ada di README ini.

---

## 1. DAFTAR FILE & FUNGSINYA

```
absensi-pkl/
├── index.html        → Beranda + Login + Lupa password
├── admin.html        → Panel admin: kelola akun, analisis, ganti akun
├── pembimbing.html   → Panel pembimbing: periksa siswa, approval, edit absen
├── instruktur.html   → Panel instruktur: setuju / tidak setuju
├── murid.html        → Panel murid: absen, jurnal, riwayat, analisis, request PKL
├── css/
│   └── style.css     → SEMUA tampilan & warna (ubah di sini untuk ganti tema)
├── js/
│   └── core.js       → Database, login, aturan absen, analisis (otak aplikasi)
├── assets/           → Tempat simpan gambar/logo jika diperlukan
└── README.md         → Panduan ini
```

---

## 2. CARA MENJALANKAN (SEBELUM PUBLISH)

### Opsi A — Paling cepat
Klik 2x file `index.html`. Browser akan langsung membuka halaman login.

### Opsi B — Disarankan (server lokal)
Buka terminal di folder `absensi-pkl`, lalu jalankan salah satu:

```bash
# Jika punya Python
python -m http.server 8080
```

```bash
# Jika punya Node.js
npx serve .
```

Lalu buka `http://localhost:8080` di browser.

> Kenapa server lokal lebih baik? Karena beberapa fitur (file upload, `location.href`)
> lebih stabil lewat `http://` dibanding `file://`.

---

## 3. AKUN CONTOH (langsung bisa dipakai)

| Role | Username | Password | Keterangan |
|---|---|---|---|
| Admin | `admin` | `admin123` | Kelola akun, analisis, ganti akun |
| Pembimbing | `pembimbing` | `pkl123` | Wali kelas 12 RPL + guru RPL & Basis Data |
| Instruktur | `instruktur` | `pkl123` | Instansi: PT Contoh Sejahtera |
| Murid | `murid` | `pkl123` | Kelas 12 RPL, PKL di PT Contoh Sejahtera |

Kredensial **sengaja tidak ditampilkan di halaman website mana pun** — hanya ada di README ini.
Ketik manual username & password di halaman masuk. Password bisa diganti lewat menu **Lupa password?**.

> Akses awal: Role ditentukan oleh username yang kamu pakai. Masuk sebagai `admin`, `pembimbing`,
> `instruktur`, atau `murid` akan otomatis membuka panel masing-masing.

---

## 4. ALUR FITUR PER ROLE

### 👑 Admin (`admin.html`)
- **Kelola Akun**: Tambah, Edit, Hapus akun (admin/pembimbing/instruktur/murid).
- **Form akun dinamis**: field berubah mengikuti role yang dipilih:
  - Murid → kelas, jurusan, tempat PKL, tanggal mulai & selesai
  - Pembimbing → wali kelas (10/11/12), jurusan wali, pilihan mapel (bisa banyak)
  - Instruktur → nama instansi
- **Analisis**: distribusi akun, ringkasan sistem, tabel absen per murid,
  ringkasan pembimbing & instruktur.
- **🔗 Penugasan** (tab baru): menentukan **pembimbing & instruktur untuk tiap murid**.
  Bisa diubah dari tabel (dropdown langsung tersimpan), dari form akun murid, atau lewat
  kartu beban tiap pembimbing/instruktur. Perubahan langsung membatasi hak akses & riwayat.
  Murid baru otomatis mendapat pembimbing & instruktur pertama bila tidak dipilih (data lama juga dimigrasikan otomatis).
- **Ganti Akun** 👁 → tombol khusus admin untuk melihat tampilan sebagai akun lain.
  Kembali ke admin via tombol **↩ Kembali ke Admin** di header.
- **Log aktivitas**: 100 aktivitas terakhir.

### 🧑‍🏫 Pembimbing (`pembimbing.html`)
- Profil role tambahan: wali kelas atau guru mapel, jurusan wali, daftar mapel, daftar murid binaan.
- **Hanya melihat & memproses absen murid yang ditugaskan kepadanya** (dari tab Penugasan admin).
- **Periksa Absen**: filter Belum / Sedang / Setuju / Tidak Setuju.
- Tombol **⏳ Periksa** → status jadi *sedang diperiksa*.
- Tombol **✓ Setuju** / **✗ Tolak** → status final.
- **✏️ Edit absensi** (tanggal, status, jam, keterangan) — tidak berlaku jika terkunci.
- Tab **Data Siswa** dan **Laporan**.

### 🏢 Instruktur (`instruktur.html`)
- **Setuju** atau **Tidak Setuju** absen murid.
- **Hanya melihat & memutuskan absen murid yang ditugaskan kepadanya.**
- Tidak bisa mengedit data absen (sesuai permintaan).
- Daftar murid pantauan dengan ringkasan absennya.

### 👨‍🎓 Murid (`murid.html`)
**Kelas 12 (PKL berjalan):**
- Kirim absen: tanggal, status (hadir/izin/sakit), keterangan, jam masuk, jam pulang,
  lampiran foto/video.
- 8 indikator status: belum/sedang/setuju/tidak untuk **pembimbing dan instruktur**,
  lengkap dengan **nama pembimbing & instruktur yang ditugaskan** (mis. Pa Willy).
- Riwayat absen + tombol **Edit** (hanya jika belum terkunci).
- Jurnal kegiatan (tambah, edit, hapus).
- Analisis absen, rekap jurnal, rekap kegiatan.

**Kelas 10 & 11 (tahap pendaftaran):**
- Hanya melihat informasi tempat PKL & periode.
- Form **Ajukan Permintaan PKL** + status menunggu/disetujui/ditolak.
- Fitur absen & jurnal **sengaja disembunyikan**.

---

## 5. ATURAN KUNCI ABSEN (Paling Penting)

Logika ada di `js/core.js` → `Absen.bisaEdit()` dan `Absen.alasanKunci()`.

| Kondisi | Bisa diedit? | Penjelasan |
|---|---|---|
| Sebelum jam pulang | ✅ Ya | Murid boleh edit berulang |
| Lewat jam pulang | ❌ Terkunci | Otomatis, tidak ada tombol hapus |
| Hadir → diubah jadi sakit/izin, lalu **disetujui pembimbing + instruktur** | ❌ Terkunci permanen | Kunci langsung aktif |
| Ditolak salah satu pihak | ✅ Masih bisa | Murid perbaiki lalu kirim ulang |
| Setiap kali diedit | ⚠️ Status approval reset ke **belum** | Supaya pembimbing/instruktur meninjau ulang |

> Sesuai permintaan: **tidak ada tombol hapus absen** di halaman murid.
> Tombol hapus hanya ada untuk **jurnal** dan **akun (admin)**.

---

## 6. PENJELASAN KODE — APA YANG HARUS KAMU UBAH?

### `css/style.css`
| Bagian | Fungsi | Cara mengubah |
|---|---|---|
| `:root` | Semua warna & ukuran | Ganti `--hijau`, `--pink`, `--radius`, `--kaca-blur` |
| `.kaca` / `.kaca-tebal` | **Liquid glass** (isi kaca, tepian cahaya, sapuan kilau) | Ubah `--kaca-isi`, `--kaca-tepian`, `backdrop-filter` |
| `.blob` + `@keyframes melayang` | Orba cair melayang di belakang | Ubah ukuran/warna/kecepatan `17s` |
| `.field-ikon`, `.kartu-masuk`, `.lensa-masuk` | Tampilan halaman masuk | Ubah padding, radius, ukuran lensa |
| `--spring` di `:root` | Easing **memantul** ala iOS | Ubah `cubic-bezier(.2, 1.35, .35, 1)` |
| `.kartu` / `.kartu-masuk` | Tilt 3D mengikuti kursor (`--rx`, `--ry`) | Ubah batas `6deg` / `8deg` di `core.js` |
| `@keyframes` (`denyut`, `kilau`, `ripple`, `toastMasuk`, `modalMasuk`, `munculNaik`) | Semua animasi | Ubah durasi/arah animasi |
| `.progress > div::after` | Kilau pada progress bar | Ubah durasi `2.6s` |
| `.toast*` | Notifikasi melayang | Ubah posisi `top/right` |
| `.btn-*`, `.status`, `tbody tr:hover` | Tombol, badge, efek tabel | Tambah class baru di sini |
| `@media (max-width:...)` | Tampilan mobile | Sesuaikan breakpoint |
| `@media (prefers-reduced-motion)` | Matikan animasi untuk pengguna tertentu | Jangan dihapus (aksesibilitas) |

### `js/core.js`
| Bagian | Fungsi | Cara mengubah |
|---|---|---|
| `DB_KEY` (baris ~24) | Kunci penyimpanan | **Ganti angka `v1` → `v2` untuk reset seluruh data** |
| `Util` | Tanggal, ID, anti-XSS | Tambah helper di sini |
| `OPSI` | Daftar kelas, jurusan, mapel, status | **Tambah mapel/jurusan baru di sini saja** — otomatis muncul di semua halaman |
| `DB._seed()` | Akun contoh | Ubah username/password/default data di sini |
| `Auth` | Login, logout, reset password | Ubah aturan password di `gantiPassword()` |
| `User` | CRUD akun + ganti akun | Tambah field akun baru di `tambah()` & `edit()` |
| `User.muridBinaan()` / `muridPantauan()` | Daftar murid per pembimbing/instruktur | Dipakai untuk membatasi hak akses |
| `User.tugaskan()` | Ubah pembimbing/instruktur murid | Tambah validasi role di sini |
| `Absen.untukPembimbing()` / `untukInstruktur()` | Filter riwayat sesuai penugasan | Ubah di sini jika aturan hak akses diubah |
| `Absen._hak()` | Menolak approval dari guru yang bukan penanggung jawab | **Jangan dihapus** — ini pengaman utama |
| `Analisis.pembimbing()` / `instruktur()` | Ringkasan per akun | Tambah perhitungan baru di sini |
| `DB._migrasi()` | Menambahkan penugasan ke data lama otomatis | Ubah default di sini |
| `Absen.bisaEdit()` | Aturan kunci | **Ubah di sini jika aturan jam pulang/kunci diubah** |
| `Absen.kirim()` | Simpan/edit absen | Tambah field absen baru di objek `baru` |
| `Absen.periksa()` | Approval + auto-lock | Ubah siapa saja yang boleh mengunci |
| `Jurnal`, `Request`, `Analisis` | Fitur pendukung | Tambah perhitungan baru di `Analisis` |
| `UI.statusBadge()` | Warna badge status | Tambah status baru ke objek `peta` |
| `UI.toast()` | Notifikasi kaca menggantikan `alert()` | Ubah durasi `3800` ms |
| `UI.konfirmasi()` | Dialog kaca menggantikan `confirm()` | Ubah teks tombol di `innerHTML` |
| Bagian **ANIMASI & INTERAKSI** (bawah) | Kilau + tilt 3D ikut kursor, ripple tombol, angka berjalan | Ubah `pointermove`, `pointerdown`, atau durasi angka `750` |

### File halaman (`*.html`)
- Bagian `<div class="blob">` → efek background (boleh dihapus).
- `<main class="wrapper">` → konten utama.
- `<script>` di bawah → logika khusus halaman itu saja.
- **Menambah field form**: tambah `<input id="xxx">` + baca di fungsi `simpan...()`.

### Contoh: menambah jurusan baru
Edit `js/core.js`:
```js
jurusan: ['RPL', 'Akutansi', 'Perhotelan', 'Teknik Komputer'],
```
Semua dropdown di admin & murid otomatis berisi jurusan baru. ✅

### Contoh: mengubah batas ukuran lampiran
Di `murid.html`, cari:
```js
if (f.size > 1.5 * 1024 * 1024)
```
Ganti `1.5` menjadi `3` untuk batas 3 MB. ⚠️ localStorage biasanya cuma ~5 MB total.

### Contoh: mengganti password default
Di `js/core.js` → `DB._seed()`, ubah `password: 'admin123'` dll,
lalu **reset data** dengan mengganti `DB_KEY` menjadi `v2`.

---

## 7. CARA PUBLISH KE PUBLIK (AKSES DARI MANA SAJA)

### ⚠️ Bacalah dulu — batasan penting
Data disimpan dengan **localStorage**, yaitu **di browser masing-masing perangkat**.
Artinya:

- ✅ Website bisa diakses publik (siapa pun dengan link).
- ✅ Setiap perangkat menyimpan data sendiri-sendiri.
- ❌ **Data belum tersinkron** antar siswa, pembimbing, instruktur, dan admin.

Untuk **menggantikan buku absen sungguhan** yang dipakai banyak orang secara
bersamaan, kamu **perlu backend** (database online). Lihat bagian 8.

### Opsi 1 — GitHub Pages (gratis, recommended untuk demo)
1. Buat akun [github.com](https://github.com).
2. Buat repository baru, misalnya `absensi-pkl`.
3. Upload semua file/folder (`index.html`, `css/`, `js/`, dll).
4. Buka **Settings → Pages**.
5. **Build and deployment** → Source: `Deploy from a branch` → pilih `main` / `root` → Save.
6. Tunggu 1–3 menit. Link aktif:
   `https://<username>.github.io/absensi-pkl/`

### Opsi 2 — Netlify Drop (paling cepat, tanpa install)
1. Buka [app.netlify.com/drop](https://app.netlify.com/drop).
2. **Drag & drop** seluruh folder `absensi-pkl` ke halaman itu.
3. Langsung dapat link seperti `https://random-name.netlify.app`.
4. (Opsional) Settings → Site details → ganti nama situs.

### Opsi 3 — Vercel
1. Login di [vercel.com](https://vercel.com) dengan GitHub.
2. Import repository `absensi-pkl`.
3. Framework preset: **Other**, Build command kosong, Output directory: `.`
4. Deploy → dapat link `https://absensi-pkl.vercel.app`.

### Opsi 4 — Hosting sekolah / VPS (XAMPP)
1. Copy folder `absensi-pkl` ke `C:\xampp\htdocs\`.
2. Jalankan Apache via XAMPP Control Panel.
3. Akses `http://localhost/absensi-pkl/`.
4. Untuk publik, taruh di hosting cPanel dan upload ke `public_html/`.

> Setelah publish, **wajib** ganti akun contoh sebelum dipakai sungguhan (lihat bagian 6).

---

## 8. ROADMAP MENJADI SISTEM MULTI-USER (jika dipakai banyak akun)

Kalau kamu serius menggantikan buku absen dan **data harus sama di semua perangkat**,
tambahkan backend. Langkah singkatnya:

1. **Database online** → Firebase Firestore / Supabase (gratis tier).
2. Ganti fungsi di `core.js`:
   - `DB.load()` → ambil data dari Firestore
   - `DB.simpan()` → tulis ke Firestore
   - `Auth.login()` → `signInWithEmailAndPassword`
   - `DB.catat()` → koleksi `logs`
3. Upload lampiran ke **Firebase Storage**, simpan URL-nya di field `lampiran`.
4. Tambahkan aturan keamanan Firestore:
   - admin → semua koleksi
   - pembimbing → hanya baca `absens`, tulis `statusPembimbing`
   - instruktur → hanya tulis `statusInstruktur`
   - murid → hanya absen & jurnal miliknya (`muridId == uid`)
5. Reset password sungguhan pakai `sendPasswordResetEmail`.

🟢 **Kode saat ini sudah siap dipakai untuk satu perangkat / satu lab PKL.**
🟡 **Untuk lintas perangkat, lanjutkan ke backend.**

---

## 9. CHECKLIST SEBELUM PUBLISH

- [ ] Ganti semua password contoh (`admin123`, `pkl123`)
- [ ] Isi data akun murid, pembimbing, instruktur yang sebenarnya
- [ ] Sesuaikan daftar jurusan & mapel di `OPSI` (`core.js`)
- [ ] Sesuaikan tanggal mulai & selesai PKL
- [ ] Isi nama instansi instruktur **sama persis** dengan `tempatPkl` murid
- [ ] Uji alur: murid kirim → pembimbing setuju → instruktur setuju → cek kunci
- [ ] Uji edit sebelum jam pulang & setelah jam pulang
- [ ] Uji di ponsel (buka link, cek tombol & tabel bisa di-scroll)
- [ ] Uji lupa password
- [ ] Simpan backup data (klik kanan → inspect → Application → localStorage → copy)

---

## 10. TROUBLESHOOTING

| Masalah | Solusi |
|---|---|
| Halaman blank / tombol tidak jalan | Buka Console (F12). Pastikan `js/core.js` termuat (404?) |
| Login gagal padahal benar | Data localStorage mungkin lama. Ganti `DB_KEY` ke `v2` untuk reset |
| Data tidak muncul di perangkat lain | Normal — localStorage per perangkat. Butuh backend (bagian 8) |
| Upload file gagal | Ukuran > 1,5 MB. Kecilkan di `murid.html` atau kompres foto |
| Tombol "Kembali ke Admin" hilang | Tombol hanya muncul saat mode ganti akun aktif |
| Tabel mepet di HP | Sudah ada `overflow-x:auto` — geser tabel ke samping |
| Ingin reset total | Ganti `DB_KEY = 'absensi_pkl_db_v2'` di `core.js`, lalu buka ulang |

---

## 11. KONTAK & PENGEMBANGAN SELANJUTNYA

Fitur yang bisa ditambah kemudian:
- 🔔 Notifikasi real-time
- 📄 Export rekap ke PDF / Excel
- 🗓 Kalender PKL
- 🔐 Login dengan Google
- 📷 Foto selfie saat absen (geotag)

---

**Dibuat dengan HTML, CSS, dan JavaScript dasar.**
Semua kode sudah diberi komentar supaya mudah dibaca dan direvisi. 🚀
