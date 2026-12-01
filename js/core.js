/* ============================================================
   CORE.JS — "Otak" aplikasi absensi PKL
   Dipakai oleh SEMUA halaman. Jangan hapus file ini.

   Apa yang ada di sini:
   1. DB      -> penyimpanan data (memakai localStorage browser)
   2. AUTH    -> login, logout, session, pengecekan role
   3. USER    -> tambah/edit/hapus akun
   4. ABSEN   -> kirim/edit absen + ATURAN KUNCI (lock)
   5. JURNAL  -> catatan kegiatan PKL
   6. REQUEST -> permintaan PKL untuk kelas 10 & 11
   7. UTIL    -> ANSI bebas, tanggal, dll.

   CATATAN PENTING:
   localStorage hanya tersimpan di SATU browser/perangkat.
   Untuk dipakai banyak orang bersamaan, nanti perlu backend
   (lihat README.md bagian "Deploy ke Publik").
   ============================================================ */

const DB_KEY = 'absensi_pkl_db_v1';   // <- ganti angka jika ingin reset data semua
const SESSION_KEY = 'absensi_pkl_session_v1';

/* ------------------------------------------------------------
   PENYIMPANAN AMAN
   GitHub Pages + beberapa browser bisa memblokir localStorage
   atau penuh (quota). Semua akses localStorage lewat wrapper ini
   supaya aplikasi tidak mati mendadak.
   ------------------------------------------------------------ */
const Loka = {
  sehat: true,
  cadangan: {},
  pesanTerakhir: '',

  peringatkan(pesan) {
    if (this.pesanTerakhir === pesan) return;
    this.pesanTerakhir = pesan;
    if (typeof UI !== 'undefined' && UI.toast) UI.toast(pesan, false);
    else console.warn('[Absensi PKL]', pesan);
  },

  get(k) {
    try { return localStorage.getItem(k); }
    catch (e) { this.sehat = false; return this.cadangan[k] ?? null; }
  },
  set(k, v) {
    try { localStorage.setItem(k, v); this.sehat = true; return true; }
    catch (e) {
      this.sehat = false;
      this.cadangan[k] = String(v);
      if (/quota|full|exceed/i.test(e.name + ' ' + e.message))
        this.peringatkan('Penyimpanan browser penuh. Kecilkan lampiran / hapus jurnal lama.');
      else
        this.peringatkan('Browser memblokir penyimpanan lokal. Data hanya bertahan di tab ini.');
      return false;
    }
  },
  hapus(k) {
    try { localStorage.removeItem(k); }
    catch (e) { delete this.cadangan[k]; this.sehat = false; }
  }
};

/* ------------------------------------------------------------
   SYNC — Sinkronisasi data ke Supabase (REST API, tanpa library)
   Jika config.js kosong, Sync.aktif = false dan aplikasi tetap
   berjalan normal memakai localStorage saja.
   ------------------------------------------------------------ */
const Sync = {
  aktif: false,
  url: '',
  kunci: '',
  tabel: 'pkl_data',
  baris: 'utama',
  jeda: 4000,
  timer: null,
  deb: null,
  sedangKirim: false,
  sedangTarik: false,
  gagalDitampilkan: false,

  init() {
    this.url = String(typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '').trim().replace(/\/+$/, '');
    this.kunci = String(typeof SUPABASE_ANON_KEY !== 'undefined' ? SUPABASE_ANON_KEY : '').trim();
    this.tabel = String(typeof SUPABASE_TABEL !== 'undefined' ? SUPABASE_TABEL : 'pkl_data');
    this.baris = String(typeof SUPABASE_BARIS !== 'undefined' ? SUPABASE_BARIS : 'utama');
    this.aktif = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(this.url) && this.kunci.length > 20;
    if (!this.aktif) return;

    this.tarikAwal();
    this.timer = setInterval(() => this.tarik(), this.jeda);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.tarik(); });
  },

  header(tambahan = {}) {
    return {
      apikey: this.kunci,
      Authorization: 'Bearer ' + this.kunci,
      'Content-Type': 'application/json',
      ...tambahan
    };
  },

  // Dipanggil setelah perubahan lokal. Debounce supaya tidak spam request.
  jadwalkanKirim() {
    if (!this.aktif) return;
    clearTimeout(this.deb);
    this.deb = setTimeout(() => this.kirim(DB._data), 300);
  },

  async ambil() {
    const r = await fetch(`${this.url}/rest/v1/${this.tabel}?id=eq.${this.baris}&select=data`, {
      headers: this.header(), cache: 'no-store'
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const baris = await r.json();
    return baris.length ? baris[0].data : null;
  },

  async kirim(data) {
    if (!this.aktif || !data || this.sedangKirim) return;
    this.sedangKirim = true;
    try {
      const salinan = JSON.parse(JSON.stringify(data));
      salinan.__versi = (Number(salinan.__versi) || 0) + 1;
      salinan.__diperbarui = new Date().toISOString();
      const r = await fetch(`${this.url}/rest/v1/${this.tabel}`, {
        method: 'POST',
        headers: this.header({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify({
          id: this.baris, data: salinan,
          versi: salinan.__versi, diperbarui: salinan.__diperbarui
        })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' — ' + (await r.text()).slice(0, 140));
      // Simpan versi terbaru ke lokal TANPA memicu kirim lagi
      DB._data.__versi = salinan.__versi;
      DB._data.__diperbarui = salinan.__diperbarui;
      Loka.set(DB_KEY, JSON.stringify(DB._data));
      this.gagalDitampilkan = false;
    } catch (e) {
      this.gagal(e);
    } finally {
      this.sedangKirim = false;
    }
  },

  async tarikAwal() {
    try {
      const data = await this.ambil();
      if (data && Number(data.__versi) > Number(DB._data?.__versi || 0)) {
        DB._data = data;
        Loka.set(DB_KEY, JSON.stringify(data));
        window.dispatchEvent(new CustomEvent('pkl-data-berubah'));
        UI.toast('Data tersinkron dari cloud.');
      } else if (!data) {
        await this.kirim(DB.load());
      }
      this.gagalDitampilkan = false;
    } catch (e) { this.gagal(e); }
  },

  async tarik() {
    if (!this.aktif || this.sedangTarik || this.sedangKirim || document.hidden) return;
    this.sedangTarik = true;
    try {
      const data = await this.ambil();
      if (data && Number(data.__versi) > Number(DB._data?.__versi || 0)) {
        DB._data = data;
        Loka.set(DB_KEY, JSON.stringify(data));
        window.dispatchEvent(new CustomEvent('pkl-data-berubah'));
        UI.toast('Data terbaru dimuat dari cloud.');
      }
      this.gagalDitampilkan = false;
    } catch (e) { this.gagal(e); }
    finally { this.sedangTarik = false; }
  },

  gagal(e) {
    if (this.gagalDitampilkan) return;
    this.gagalDitampilkan = true;
    console.warn('[Absensi PKL] Supabase:', e.message);
    UI.toast('Cloud belum tersambung. Periksa js/config.js dan aturan tabel Supabase.', false);
  }
};

/* ---------- UTIL ---------- */
const Util = {
  uid: (prefix = 'id') => prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
  // Pakai WAKTU LOKAL (bukan UTC) supaya tanggal tidak mundur saat dinihari
  today: () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  },
  jam: () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  },
  tanggalIndo: (tgl) => {
    if (!tgl) return '-';
    const [t, b, h] = tgl.split('-');
    const bulan = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
    return `${h} ${bulan[parseInt(b) - 1]} ${t}`;
  },
  // Mengamankan teks agar tidak dibaca sebagai HTML (anti-XSS sederhana)
  aman: (teks) => String(teks ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c])),
  // Hitung selisih hari antara dua tanggal
  selisihHari: (a, b) => Math.ceil(Math.abs(new Date(b) - new Date(a)) / 86400000),
  // Selisih menit: jamA - jamB (format "HH:MM")
  selisihMenit: (jamA, jamB) => {
    if (!jamA || !jamB) return 0;
    const keMenit = j => { const [h, m] = j.split(':').map(Number); return h * 60 + m; };
    return keMenit(jamA) - keMenit(jamB);
  },
};

/* ---------- DAFTAR PILIHAN (tinggal edit di sini untuk tambah options) ---------- */
const OPSI = {
  kelas: ['10', '11', '12'],
  jurusan: ['RPL', 'Akutansi', 'Perhotelan'],
  waliKelas: ['10', '11', '12'],
  mapel: [
    'Bahasa Indonesia', 'Seni Budaya', 'PKn', 'Basa Sunda', 'Bahasa Jepang',
    'Guru Jurusan RPL', 'DKV', 'PKK', 'Guru Jurusan Akutansi', 'Matematika',
    'Guru Jurusan Hotel', 'Olahraga', 'Basis Data', 'Informatika', 'BK',
    'Agama', 'Sejarah'
  ],
  statusAbsen: ['hadir', 'izin', 'sakit'],
  statusPeriksa: ['belum', 'sedang', 'setuju', 'tidak'],
};

/* ---------- 1. DATABASE ---------- */
const DB = {
  _data: null,

  // Data awal (seed). DIHAPUS otomatis setelah halaman pertama dibuka.
  _seed() {
    return {
      users: [
        {
          id: 'u_admin', username: 'admin', password: 'admin123', role: 'admin',
          nama: 'Administrator', aktif: true, dibuat: new Date().toISOString()
        },
        {
          id: 'u_pembimbing', username: 'pembimbing', password: 'pkl123', role: 'pembimbing',
          nama: 'Bu Sari (Contoh)', aktif: true,
          waliKelas: '12', jurusanWali: 'RPL',
          mapel: ['Guru Jurusan RPL', 'Basis Data'],
          dibuat: new Date().toISOString()
        },
        {
          id: 'u_instruktur', username: 'instruktur', password: 'pkl123', role: 'instruktur',
          nama: 'Pak Bambang (Contoh)', aktif: true,
          instansi: 'PT Contoh Sejahtera', dibuat: new Date().toISOString()
        },
        {
          id: 'u_murid', username: 'murid', password: 'pkl123', role: 'murid',
          nama: 'Andi Pratama (Contoh)', aktif: true,
          pembimbingId: 'u_pembimbing', instrukturId: 'u_instruktur',
          kelas: '12', jurusan: 'RPL',
          tempatPkl: 'PT Contoh Sejahtera',
          jamMasukPerusahaan: '08:00', jamPulangPerusahaan: '16:00',
          toleransiTelat: 15, toleransiLembur: 30,
          mulai: '2026-01-05', selesai: '2026-06-30',
          dibuat: new Date().toISOString()
        }
      ],
      absens: [],
      jurnals: [],
      requests: [],
      laporans: [],
      log: []
    };
  },

  load() {
    if (this._data) return this._data;
    const mentah = Loka.get(DB_KEY);
    if (!mentah) {
      this._data = this._seed();
      this.simpan();
    } else {
      try { this._data = JSON.parse(mentah); }
      catch (e) { console.error('Data rusak, reset:', e); this._data = this._seed(); this.simpan(); }
    }
    this._migrasi();
    return this._data;
  },

  // Data lama (sebelum fitur penugasan) otomatis diberi pembimbing & instruktur
  _migrasi() {
    if (!Array.isArray(this._data.laporans)) { this._data.laporans = []; }
    const users = this._data.users || [];
    const pembimbing = users.find(u => u.role === 'pembimbing');
    const instruktur = users.find(u => u.role === 'instruktur');
    let berubah = false;
    users.forEach(u => {
      if (u.role !== 'murid') return;
      if (!u.pembimbingId && pembimbing) { u.pembimbingId = pembimbing.id; berubah = true; }
      if (!u.instrukturId && instruktur) { u.instrukturId = instruktur.id; berubah = true; }
      if (!u.jamMasukPerusahaan) { u.jamMasukPerusahaan = '08:00'; berubah = true; }
      if (!u.jamPulangPerusahaan) { u.jamPulangPerusahaan = '16:00'; berubah = true; }
      if (u.toleransiTelat === undefined) { u.toleransiTelat = 15; berubah = true; }
      if (u.toleransiLembur === undefined) { u.toleransiLembur = 30; berubah = true; }
    });
    if (berubah) this.simpan();
  },

  simpan() {
    Loka.set(DB_KEY, JSON.stringify(this._data));
    // Beri tahu halaman lain (tab berbeda) bahwa data berubah
    window.dispatchEvent(new CustomEvent('pkl-data-berubah'));
    // Dorong ke cloud bila Supabase sudah dikonfigurasi
    Sync.jadwalkanKirim();
  },

  get(tabel) { return this.load()[tabel] || []; },
  set(tabel, isi) { this.load()[tabel] = isi; this.simpan(); },

  reset() { Loka.hapus(DB_KEY); this._data = null; this.load(); },

  catat(aktivitas, user) {
    const d = this.load();
    d.log.unshift({ id: Util.uid('log'), aktivitas, oleh: user?.nama || 'Sistem', waktu: new Date().toISOString() });
    d.log = d.log.slice(0, 100);
    this.simpan();
  }
};

/* ---------- 2. AUTH ---------- */
const Auth = {
  current() {
    const id = Loka.get(SESSION_KEY);
    if (!id) return null;
    return DB.get('users').find(u => u.id === id && u.aktif) || null;
  },

  login(username, password) {
    const u = DB.get('users').find(x =>
      x.username.toLowerCase() === String(username).toLowerCase().trim() &&
      x.password === password
    );
    if (!u) return { ok: false, pesan: 'Username atau password salah.' };
    if (!u.aktif) return { ok: false, pesan: 'Akun ini sudah dinonaktifkan.' };
    Loka.set(SESSION_KEY, u.id);
    DB.catat('Login', u);
    return { ok: true, user: u };
  },

  logout() {
    const u = this.current();
    if (u) DB.catat('Logout', u);
    Loka.hapus(SESSION_KEY);
    sessionStorage.removeItem('pkl_admin_asal'); // bersihkan mode "lihat sebagai"
    location.href = 'index.html';
  },

  // Dipanggil di setiap halaman. Jika tidak sesuai, tendang ke login.
  harus(roleYangDiizinkan) {
    const u = this.current();
    if (!u) { location.href = 'index.html'; return null; }
    const daftar = Array.isArray(roleYangDiizinkan) ? roleYangDiizinkan : [roleYangDiizinkan];
    if (!daftar.includes(u.role)) { location.href = `${u.role}.html`; return null; }
    return u;
  },

  // Ganti password (dipakai halaman lupa password)
  gantiPassword(username, passwordBaru) {
    const users = DB.get('users');
    const u = users.find(x => x.username.toLowerCase() === String(username).toLowerCase().trim());
    if (!u) return { ok: false, pesan: 'Username tidak ditemukan.' };
    if (String(passwordBaru).length < 5) return { ok: false, pesan: 'Password minimal 5 karakter.' };
    u.password = passwordBaru;
    DB.set('users', users);
    DB.catat('Password direset', u);
    return { ok: true };
  }
};

/* ---------- 3. USER (Kelola Akun) ---------- */
const User = {
  semua(role) {
    const users = DB.get('users');
    return role ? users.filter(u => u.role === role) : users;
  },
  cari(id) { return DB.get('users').find(u => u.id === id); },

  /* ----- PENUGASAN & HAK AKSES ----- */
  // Murid yang dibimbing oleh seorang pembimbing
  muridBinaan(id) {
    return this.semua('murid').filter(m => m.pembimbingId === id);
  },
  // Murid yang dipantau oleh seorang instruktur
  muridPantauan(id) {
    return this.semua('murid').filter(m => m.instrukturId === id);
  },
  // Tetapkan / ubah pembimbing dan/atau instruktur seorang murid
  tugaskan(muridId, bagian, value) {
    const users = DB.get('users');
    const m = users.find(u => u.id === muridId && u.role === 'murid');
    if (!m) return { ok: false, pesan: 'Murid tidak ditemukan.' };
    if (!['pembimbing', 'instruktur'].includes(bagian)) return { ok: false, pesan: 'Jenis penugasan tidak valid.' };
    const field = bagian === 'pembimbing' ? 'pembimbingId' : 'instrukturId';
    if (value && !users.some(u => u.id === value && u.role === bagian))
      return { ok: false, pesan: 'Akun ' + bagian + ' tidak ditemukan.' };
    m[field] = value || null;
    DB.set('users', users);
    DB.catat(`Tugaskan ${bagian} murid ${m.username}: ${value ? this.cari(value)?.nama : '-'}`, Auth.current());
    return { ok: true, murid: m };
  },

  tambah(data) {
    const users = DB.get('users');
    if (users.some(u => u.username.toLowerCase() === data.username.toLowerCase().trim()))
      return { ok: false, pesan: 'Username sudah dipakai.' };
    const baru = { ...data, id: Util.uid('u'), aktif: true, dibuat: new Date().toISOString() };
    // Murid baru otomatis mendapat pembimbing & instruktur pertama bila tidak dipilih
    if (baru.role === 'murid') {
      const pem = users.find(u => u.role === 'pembimbing');
      const ins = users.find(u => u.role === 'instruktur');
      if (!baru.pembimbingId && pem) baru.pembimbingId = pem.id;
      if (!baru.instrukturId && ins) baru.instrukturId = ins.id;
    }
    users.push(baru);
    DB.set('users', users);
    DB.catat('Tambah akun: ' + baru.username, Auth.current());
    return { ok: true, user: baru };
  },

  edit(id, data) {
    const users = DB.get('users');
    const i = users.findIndex(u => u.id === id);
    if (i < 0) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    if (users.some(u => u.id !== id && u.username.toLowerCase() === String(data.username).toLowerCase().trim()))
      return { ok: false, pesan: 'Username sudah dipakai akun lain.' };
    users[i] = { ...users[i], ...data };
    DB.set('users', users);
    DB.catat('Edit akun: ' + users[i].username, Auth.current());
    return { ok: true, user: users[i] };
  },

  hapus(id) {
    const users = DB.get('users');
    const u = users.find(x => x.id === id);
    if (!u) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    if (u.role === 'admin' && users.filter(x => x.role === 'admin').length <= 1)
      return { ok: false, pesan: 'Minimal harus ada satu akun admin.' };
    DB.set('users', users.filter(x => x.id !== id));
    DB.catat('Hapus akun: ' + u.username, Auth.current());
    return { ok: true };
  },

  // Admin "masuk" sebagai akun lain (hanya admin yang boleh)
  lihatSebagai(id) {
    if (Auth.current()?.role !== 'admin') return { ok: false, pesan: 'Hanya admin.' };
    const target = this.cari(id);
    if (!target) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    sessionStorage.setItem('pkl_admin_asal', Auth.current().id);
    Loka.set(SESSION_KEY, target.id);
    DB.catat('Admin ganti akun -> ' + target.username, target);
    return { ok: true };
  },

  kembaliKeAdmin() {
    const asal = sessionStorage.getItem('pkl_admin_asal');
    if (asal) {
      Loka.set(SESSION_KEY, asal);
      sessionStorage.removeItem('pkl_admin_asal');
      location.href = 'admin.html';
    } else location.href = 'index.html';
  }
};

/* ---------- 3b. ATURAN WAKTU PKL (real-time) ----------
   Jam masuk / pulang perusahaan dan toleransi diatur admin
   lewat form akun murid. Semua perhitungan memakai waktu setempat.
*/
const Aturan = {
  batasTelat(murid) { return Number(murid?.toleransiTelat ?? 15); },
  batasLembur(murid) { return Number(murid?.toleransiLembur ?? 30); },

  // telat > 0 berarti datang lebih lambat; lembur > 0 berarti pulang lebih lama
  hitung(a, murid) {
    const telat = Util.selisihMenit(a.jamMasuk, murid?.jamMasukPerusahaan || '08:00');
    const lembur = Util.selisihMenit(a.jamPulang, murid?.jamPulangPerusahaan || '16:00');
    const h = { telat, lembur, status: a.status || 'hadir', alasan: '', perluLapor: false };

    // Izin/sakit wajib ada keterangan, kalau tidak → alfa
    if (h.status === 'izin' || h.status === 'sakit') {
      if (!a.keterangan) {
        h.status = 'alfa';
        h.alasan = 'Izin/sakit tanpa keterangan dianggap alfa.';
      }
      return h;
    }

    // Tidak ada catatan jam masuk & pulang sampai selesai PKL → alfa
    if (!a.jamMasuk || !a.jamPulang) {
      h.status = 'alfa';
      h.alasan = 'Tidak ada keterangan jam masuk/pulang hingga selesai PKL → alfa.';
      return h;
    }

    // Telat melebihi batas → tidak absen, kecuali pembimbing menyetujui hari ini
    if (telat > this.batasTelat(murid)) {
      if (a.telatDisetujui) {
        h.alasan = `Telat ${telat} menit disetujui ${a.telatOleh || 'pembimbing'}.`;
      } else {
        h.status = 'alfa';
        h.alasan = `Telat ${telat} menit melebihi batas ${this.batasTelat(murid)} menit → tidak absen.`;
      }
    }

    // Lembur melebihi batas → wajib dilaporkan pembimbing ke instruktur
    if (lembur > this.batasLembur(murid)) {
      h.perluLapor = true;
      h.alasan += (h.alasan ? ' ' : '') +
        `Pulang lembur ${lembur} menit melebihi batas ${this.batasLembur(murid)} menit.`;
    }
    return h;
  },

  terapkan(a, murid) {
    const h = this.hitung(a, murid);
    a.statusAkhir = h.status;
    a.telatMenit = h.telat;
    a.lemburMenit = h.lembur;
    a.perluLapor = h.perluLapor;
    a.catatanOtomatis = h.alasan;
    return h;
  }
};

/* ---------- 4. ABSEN ---------- */
const Absen = {
  semua() { return DB.get('absens'); },
  milik(muridId) { return DB.get('absens').filter(a => a.muridId === muridId); },
  cari(id) { return DB.get('absens').find(a => a.id === id); },

  // HANYA absen milik murid binaan pembimbing ini yang boleh terlihat
  untukPembimbing(user) {
    const ids = new Set(User.muridBinaan(user.id).map(m => m.id));
    return DB.get('absens').filter(a => ids.has(a.muridId));
  },
  // HANYA absen milik murid pantauan instruktur ini yang boleh terlihat
  untukInstruktur(user) {
    const ids = new Set(User.muridPantauan(user.id).map(m => m.id));
    return DB.get('absens').filter(a => ids.has(a.muridId));
  },

  // Hitung ulang status otomatis (telat / alfa / lembur) berdasarkan profil murid
  terapkanOtomatis(a) {
    return Aturan.terapkan(a, User.cari(a.muridId) || {});
  },

  // Pembimbing mengubah status telat menjadi hadir (HANYA untuk absen hari ini)
  setujuiTelat(id, alasan) {
    const semua = DB.get('absens');
    const a = semua.find(x => x.id === id);
    if (!a) return { ok: false, pesan: 'Absen tidak ditemukan.' };
    const hak = this._hak(a, 'pembimbing');
    if (!hak.ok) return hak;
    if (a.tanggal !== Util.today())
      return { ok: false, pesan: 'Persetujuan keterlambatan hanya berlaku untuk absen hari ini.' };
    if (!String(alasan || '').trim())
      return { ok: false, pesan: 'Alasan persetujuan wajib diisi.' };
    a.telatDisetujui = true;
    a.telatOleh = Auth.current()?.nama || 'Pembimbing';
    a.telatAlasan = String(alasan).trim();
    a.telatWaktu = new Date().toISOString();
    this.terapkanOtomatis(a);
    DB.set('absens', semua);
    DB.catat('Setujui keterlambatan ' + a.tanggal, Auth.current());
    return { ok: true, absen: a };
  },

  // Cek hak akses: apakah actor berhak memproses absen ini?
  _hak(a, pihak) {
    const actor = Auth.current();
    const murid = User.cari(a.muridId);
    if (!actor) return { ok: false, pesan: 'Sesi berakhir. Silakan masuk ulang.' };
    if (pihak === 'pembimbing' && murid?.pembimbingId !== actor.id)
      return { ok: false, pesan: 'Murid ini bukan binaan Anda.' };
    if (pihak === 'instruktur' && murid?.instrukturId !== actor.id)
      return { ok: false, pesan: 'Murid ini bukan tanggung jawab Anda.' };
    return { ok: true };
  },

  /* ATURAN KUNCI — bagian paling penting
     Sebuah absen TIDAK bisa diedit jika:
     a) sudah melewati jam pulang yang diisi murid pada hari itu, ATAU
     b) status diubah dari hadir -> sakit/izin dan SUDAH disetujui
        pembimbing DAN instruktur (langsung terkunci permanen), ATAU
     c) flag locked sudah true (misal setelah approval selesai).
  */
  bisaEdit(a) {
    if (!a) return false;
    if (a.locked) return false;

    // Aturan (b): perubahan hadir -> sakit/izin yang sudah disetujui dua pihak
    if (a.diubahDariHadir && a.status !== 'hadir' &&
        a.statusPembimbing === 'setuju' && a.statusInstruktur === 'setuju') return false;

    // Aturan (a): lewat jam pulang
    if (a.jamPulang) {
      const batas = new Date(`${a.tanggal}T${a.jamPulang}:00`);
      if (new Date() > batas) return false;
    }
    return true;
  },

  alasanKunci(a) {
    if (!a) return '';
    if (a.locked) return a.alasanKunci || 'Absen sudah dikunci permanen.';
    if (a.diubahDariHadir && a.status !== 'hadir' &&
        a.statusPembimbing === 'setuju' && a.statusInstruktur === 'setuju')
      return 'Perubahan hadir → ' + a.status + ' sudah disetujui pembimbing dan instruktur, sehingga dikunci permanen.';
    if (a.jamPulang && new Date() > new Date(`${a.tanggal}T${a.jamPulang}:00`))
      return 'Sudah melewati batas jam pulang (' + a.jamPulang + '), tidak bisa diedit lagi.';
    return '';
  },

  kirim(data, muridId) {
    const semua = DB.get('absens');
    const lama = semua.find(a => a.muridId === muridId && a.tanggal === data.tanggal);

    if (lama) {
      if (!this.bisaEdit(lama)) return { ok: false, pesan: this.alasanKunci(lama) };
      const diubah = lama.status === 'hadir' && data.status !== 'hadir';
      Object.assign(lama, data, {
        diubahDariHadir: lama.diubahDariHadir || diubah,
        // Setiap kali diedit, status pemeriksaan KEMBALI ke "belum"
        statusPembimbing: 'belum',
        statusInstruktur: 'belum',
        statusPembimbing_oleh: null,
        statusInstruktur_oleh: null,
        diedit: new Date().toISOString()
      });
      // Hitung ulang status real-time (telat / alfa / lembur)
      this.terapkanOtomatis(lama);
      DB.set('absens', semua);
      DB.catat('Edit absen ' + data.tanggal, Auth.current());
      return { ok: true, absen: lama, pesan: 'Absen berhasil diperbarui. Status pemeriksaan diulang dari awal.' };
    }

    const baru = {
      id: Util.uid('abs'), muridId, ...data,
      statusPembimbing: 'belum', statusInstruktur: 'belum',
      diubahDariHadir: false, locked: false,
      dibuat: new Date().toISOString()
    };
    this.terapkanOtomatis(baru);
    semua.push(baru);
    DB.set('absens', semua);
    DB.catat('Kirim absen ' + data.tanggal, Auth.current());
    return { ok: true, absen: baru, pesan: 'Absen berhasil dikirim.' };
  },

  // Pembimbing / instruktur mengubah status pemeriksaan
  periksa(id, pihak, status) {
    const semua = DB.get('absens');
    const a = semua.find(x => x.id === id);
    if (!a) return { ok: false, pesan: 'Absen tidak ditemukan.' };
    if (!OPSI.statusPeriksa.includes(status)) return { ok: false, pesan: 'Status tidak valid.' };
    const hak = this._hak(a, pihak);
    if (!hak.ok) return hak;
    const field = pihak === 'pembimbing' ? 'statusPembimbing' : 'statusInstruktur';
    a[field] = status;
    a[`${field}_waktu`] = new Date().toISOString();
    a[`${field}_oleh`] = Auth.current()?.nama || '-';

    // Jika kedua pihak setuju dan absen pernah diubah hadir->sakit/izin -> kunci
    if (a.statusPembimbing === 'setuju' && a.statusInstruktur === 'setuju' &&
        a.diubahDariHadir && a.status !== 'hadir') {
      a.locked = true;
      a.alasanKunci = 'Perubahan status disetujui kedua pihak — absen dikunci permanen.';
    }
    DB.set('absens', semua);
    DB.catat(`Periksa absen ${a.tanggal}: ${pihak} = ${status}`, Auth.current());
    return { ok: true, absen: a };
  },

  // Pembimbing bisa edit data absen (kecuali terkunci)
  editPembimbing(id, data) {
    const semua = DB.get('absens');
    const a = semua.find(x => x.id === id);
    if (!a) return { ok: false, pesan: 'Absen tidak ditemukan.' };
    const hak = this._hak(a, 'pembimbing');
    if (!hak.ok) return hak;
    if (a.locked) return { ok: false, pesan: 'Absen terkunci, tidak bisa diedit.' };
    Object.assign(a, data, { dieditOlehPembimbing: Auth.current()?.nama });
    this.terapkanOtomatis(a);
    DB.set('absens', semua);
    DB.catat('Pembimbing edit absen ' + a.tanggal, Auth.current());
    return { ok: true };
  }
};

/* ---------- 5. JURNAL ---------- */
const Jurnal = {
  semua() { return DB.get('jurnals'); },
  milik(muridId) { return DB.get('jurnals').filter(j => j.muridId === muridId); },
  cari(id) { return DB.get('jurnals').find(j => j.id === id); },

  simpan(data, muridId, id) {
    const semua = DB.get('jurnals');
    if (id) {
      const j = semua.find(x => x.id === id);
      if (!j) return { ok: false, pesan: 'Jurnal tidak ditemukan.' };
      Object.assign(j, data, { diedit: new Date().toISOString() });
      DB.set('jurnals', semua);
      DB.catat('Edit jurnal: ' + data.judul, Auth.current());
      return { ok: true, jurnal: j, pesan: 'Jurnal diperbarui.' };
    }
    const baru = { id: Util.uid('jur'), muridId, ...data, dibuat: new Date().toISOString() };
    semua.push(baru);
    DB.set('jurnals', semua);
    DB.catat('Tambah jurnal: ' + data.judul, Auth.current());
    return { ok: true, jurnal: baru, pesan: 'Jurnal disimpan.' };
  },

  hapus(id) {
    DB.set('jurnals', DB.get('jurnals').filter(j => j.id !== id));
    DB.catat('Hapus jurnal', Auth.current());
    return { ok: true };
  }
};

/* ---------- 6. REQUEST PKL (khusus kelas 10 & 11) ---------- */
const Request = {
  semua() { return DB.get('requests'); },
  milik(muridId) { return DB.get('requests').filter(r => r.muridId === muridId); },

  kirim(data, muridId) {
    const semua = DB.get('requests');
    const ada = semua.find(r => r.muridId === muridId && r.tempat === data.tempat);
    if (ada) return { ok: false, pesan: 'Kamu sudah mengajukan permintaan ke tempat ini. Tunggu respons.' };
    semua.push({
      id: Util.uid('req'), muridId, ...data,
      status: 'menunggu', dibuat: new Date().toISOString()
    });
    DB.set('requests', semua);
    DB.catat('Ajukan PKL ke ' + data.tempat, Auth.current());
    return { ok: true, pesan: 'Permintaan PKL terkirim. Status: menunggu.' };
  },

  putuskan(id, status) {
    const semua = DB.get('requests');
    const r = semua.find(x => x.id === id);
    if (!r) return { ok: false, pesan: 'Permintaan tidak ditemukan.' };
    r.status = status; // 'disetujui' | 'ditolak'
    r.diputusOleh = Auth.current()?.nama;
    DB.set('requests', semua);
    return { ok: true };
  }
};

/* ---------- 6b. LAPORAN LEMBUR (pembimbing -> instruktur) ---------- */
const Laporan = {
  semua() { return DB.get('laporans'); },
  untukInstruktur(id) { return DB.get('laporans').filter(l => l.instrukturId === id); },
  dariPembimbing(id) { return DB.get('laporans').filter(l => l.pembimbingId === id); },

  kirim(absenId, alasan) {
    const a = Absen.cari(absenId);
    if (!a) return { ok: false, pesan: 'Absen tidak ditemukan.' };
    const hak = Absen._hak(a, 'pembimbing');
    if (!hak.ok) return hak;
    if (!String(alasan || '').trim()) return { ok: false, pesan: 'Alasan laporan wajib diisi.' };
    const semua = DB.get('laporans');
    if (semua.some(l => l.absenId === absenId && l.status === 'menunggu'))
      return { ok: false, pesan: 'Laporan untuk absen ini masih menunggu tanggapan.' };
    const murid = User.cari(a.muridId);
    const baru = {
      id: Util.uid('lap'), absenId, muridId: a.muridId,
      pembimbingId: Auth.current().id, pembimbingNama: Auth.current().nama,
      instrukturId: murid?.instrukturId || null,
      alasan: String(alasan).trim(), status: 'menunggu',
      dibuat: new Date().toISOString()
    };
    semua.unshift(baru);
    DB.set('laporans', semua);
    DB.catat(`Lapor lembur ${a.tanggal} ke instruktur`, Auth.current());
    return { ok: true, laporan: baru };
  },

  putuskan(id, status, catatan = '') {
    const semua = DB.get('laporans');
    const l = semua.find(x => x.id === id);
    if (!l) return { ok: false, pesan: 'Laporan tidak ditemukan.' };
    if (Auth.current()?.id !== l.instrukturId)
      return { ok: false, pesan: 'Laporan ini bukan untuk akun kamu.' };
    l.status = status === 'setuju' ? 'ditindaklanjuti' : 'ditolak';
    l.catatanInstruktur = String(catatan || '').trim();
    l.diputusOleh = Auth.current().nama;
    l.diputusWaktu = new Date().toISOString();
    DB.set('laporans', semua);
    DB.catat(`Laporan lembur ${l.status}`, Auth.current());
    return { ok: true, laporan: l };
  }
};

/* ---------- 7. ANALISIS ---------- */
const Analisis = {
  // Ringkasan absen untuk satu murid
  absenMurid(muridId) {
    const semua = Absen.milik(muridId);
    const setuju = p => semua.filter(a => a[p] === 'setuju').length;
    const persen = semua.length ? Math.round(setuju('statusPembimbing') / semua.length * 100) : 0;
    return {
      total: semua.length,
      hadir: semua.filter(a => (a.statusAkhir || a.status) === 'hadir').length,
      izin: semua.filter(a => (a.statusAkhir || a.status) === 'izin').length,
      sakit: semua.filter(a => (a.statusAkhir || a.status) === 'sakit').length,
      alfa: semua.filter(a => (a.statusAkhir || a.status) === 'alfa').length,
      telat: semua.filter(a => Number(a.telatMenit) > 0).length,
      lembur: semua.filter(a => a.perluLapor).length,
      setujuPembimbing: setuju('statusPembimbing'),
      setujuInstruktur: setuju('statusInstruktur'),
      sedangDiperiksa: semua.filter(a => a.statusPembimbing === 'sedang' || a.statusInstruktur === 'sedang').length,
      belumDiperiksa: semua.filter(a => a.statusPembimbing === 'belum' || a.statusInstruktur === 'belum').length,
      tidakSetuju: semua.filter(a => a.statusPembimbing === 'tidak' || a.statusInstruktur === 'tidak').length,
      persenDisetujui: persen
    };
  },

  // Ringkasan khusus seorang pembimbing (hanya murid binaannya)
  pembimbing(user) {
    const ids = new Set(User.muridBinaan(user.id).map(m => m.id));
    const abs = DB.get('absens').filter(a => ids.has(a.muridId));
    return {
      murid: ids.size,
      total: abs.length,
      setuju: abs.filter(a => a.statusPembimbing === 'setuju').length,
      sedang: abs.filter(a => a.statusPembimbing === 'sedang').length,
      belum: abs.filter(a => a.statusPembimbing === 'belum').length,
      tidak: abs.filter(a => a.statusPembimbing === 'tidak').length
    };
  },

  // Ringkasan khusus seorang instruktur (hanya murid pantauannya)
  instruktur(user) {
    const ids = new Set(User.muridPantauan(user.id).map(m => m.id));
    const abs = DB.get('absens').filter(a => ids.has(a.muridId));
    return {
      murid: ids.size,
      total: abs.length,
      setuju: abs.filter(a => a.statusInstruktur === 'setuju').length,
      belum: abs.filter(a => a.statusInstruktur === 'belum').length,
      tidak: abs.filter(a => a.statusInstruktur === 'tidak').length
    };
  },

  // Ringkasan seluruh sistem (untuk admin)
  global() {
    const users = DB.get('users');
    return {
      admin: users.filter(u => u.role === 'admin').length,
      pembimbing: users.filter(u => u.role === 'pembimbing').length,
      instruktur: users.filter(u => u.role === 'instruktur').length,
      murid: users.filter(u => u.role === 'murid').length,
      muridAktif: users.filter(u => u.role === 'murid' && u.kelas === '12').length,
      muridDaftar: users.filter(u => u.role === 'murid' && u.kelas !== '12').length,
      totalAbsen: DB.get('absens').length,
      totalJurnal: DB.get('jurnals').length,
      totalRequest: DB.get('requests').length
    };
  }
};

/* ---------- 8. UI HELPER (dipakai bersama) ---------- */
const UI = {
  statusBadge(status) {
    const peta = {
      belum: ['s-belum', 'Belum diperiksa'],
      sedang: ['s-sedang', 'Sedang diperiksa'],
      setuju: ['s-setuju', 'Disetujui'],
      tidak: ['s-tidak', 'Tidak disetujui'],
      menunggu: ['s-pending', 'Menunggu'],
      disetujui: ['s-setuju', 'Disetujui'],
      ditolak: ['s-tidak', 'Ditolak'],
      hadir: ['s-setuju', 'Hadir'],
      izin: ['s-sedang', 'Izin'],
      sakit: ['s-tidak', 'Sakit'],
      alfa: ['s-tidak', 'Alfa'],
      telat: ['s-sedang', 'Telat'],
      selesai: ['s-selesai', 'Absen selesai hari ini'],
      locked: ['s-kunci', 'Terkunci']
    };
    const [kelas, teks] = peta[status] || ['s-belum', status];
    return `<span class="status ${kelas}">${teks}</span>`;
  },

  notif(id, pesan, sukses = true) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = pesan;
    el.className = 'alert aktif ' + (sukses ? 'sukses' : 'gagal');
    setTimeout(() => { if (el.textContent === pesan) el.className = 'alert'; }, 4500);
  },

  isiSelect(id, daftar, dipilih) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = daftar.map(x => {
      const val = typeof x === 'object' ? x.value : x;
      const teks = typeof x === 'object' ? x.label : x;
      return `<option value="${Util.aman(val)}" ${val === dipilih ? 'selected' : ''}>${Util.aman(teks)}</option>`;
    }).join('');
  },

  header(user, judulHalaman) {
    const peta = { admin: 'Admin', pembimbing: 'Pembimbing', instruktur: 'Instruktur', murid: 'Murid' };
    return `
      <header class="header">
        <div class="brand">
          <div class="logo">✦</div>
          <div>${judulHalaman}<br><span style="font-size:10px;font-weight:600;color:var(--teks-muda)">Absensi PKL Digital</span></div>
        </div>
        <div class="header-kanan">
          <div class="badge-user">${Util.aman(user.nama)} <span>· ${peta[user.role]}</span></div>
          ${sessionStorage.getItem('pkl_admin_asal') ? '<button class="btn btn-kaca btn-kecil" onclick="User.kembaliKeAdmin()">↩ Kembali ke Admin</button>' : ''}
          <button class="btn btn-pink btn-kecil" onclick="Auth.logout()">Keluar</button>
        </div>
      </header>`;
  },

  kosong(ikon, pesan) {
    return `<div class="kosong"><span class="ikon">${ikon}</span>${pesan}</div>`;
  }
};

/* ---------- 9. ANIMASI & INTERAKSI TAMBAHAN ---------- */

// Toast menggantikan alert() bawaan
UI.toast = function (pesan, sukses = true) {
  let tempat = document.getElementById('toastTempat');
  if (!tempat) {
    tempat = document.createElement('div');
    tempat.id = 'toastTempat';
    tempat.className = 'toast-tempat';
    document.body.appendChild(tempat);
  }
  const el = document.createElement('div');
  el.className = 'toast ' + (sukses ? 'sukses' : 'gagal');
  el.innerHTML = `<span style="font-size:17px">${sukses ? '✓' : '!'}</span><span>${Util.aman(pesan)}</span>`;
  tempat.appendChild(el);
  setTimeout(() => el.remove(), 3800);
};

// Dialog konfirmasi berbentuk kaca (menggantikan confirm())
UI.konfirmasi = function (pesan, judul = 'Konfirmasi') {
  return new Promise(resolve => {
    const latar = document.createElement('div');
    latar.className = 'modal-latar aktif';
    latar.innerHTML = `
      <div class="kaca-tebal modal" style="max-width:420px">
        <div class="modal-head"><h3>${Util.aman(judul)}</h3></div>
        <p style="font-size:14px;line-height:1.7;color:var(--teks-muda)">${Util.aman(pesan)}</p>
        <div class="baris-aksi" style="margin-top:22px;justify-content:flex-end">
          <button class="btn btn-kaca" data-tidak>Batal</button>
          <button class="btn btn-pink" data-ya>Ya, lanjutkan</button>
        </div>
      </div>`;
    document.body.appendChild(latar);
    const selesai = val => { latar.remove(); resolve(val); };
    latar.querySelector('[data-ya]').onclick = () => selesai(true);
    latar.querySelector('[data-tidak]').onclick = () => selesai(false);
    latar.addEventListener('click', e => { if (e.target === latar) selesai(false); });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { document.removeEventListener('keydown', esc); selesai(false); }
    });
  });
};

// Input teks berbentuk kaca (menggantikan prompt() bawaan)
UI.prompt = function (judul, pesan, nilaiAwal = '') {
  return new Promise(resolve => {
    const latar = document.createElement('div');
    latar.className = 'modal-latar aktif';
    latar.innerHTML = `
      <div class="kaca-tebal modal" style="max-width:460px">
        <div class="modal-head"><h3>${Util.aman(judul)}</h3></div>
        <p style="font-size:13px;line-height:1.7;color:var(--teks-muda)">${Util.aman(pesan)}</p>
        <input id="promptIsian" style="margin-top:12px" value="${Util.aman(nilaiAwal)}" placeholder="Tulis alasan di sini…">
        <div class="baris-aksi" style="margin-top:20px;justify-content:flex-end">
          <button class="btn btn-kaca" data-tidak>Batal</button>
          <button class="btn btn-pink" data-ya>Kirim</button>
        </div>
      </div>`;
    document.body.appendChild(latar);
    const input = latar.querySelector('#promptIsian');
    input.focus();
    const selesai = val => { latar.remove(); resolve(val); };
    latar.querySelector('[data-ya]').onclick = () => selesai(input.value.trim() || null);
    latar.querySelector('[data-tidak]').onclick = () => selesai(null);
    latar.addEventListener('click', e => { if (e.target === latar) selesai(null); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); selesai(input.value.trim() || null); }
      if (e.key === 'Escape') selesai(null);
    });
  });
};

// Kilau + kemiringan 3D kaca mengikuti kursor (di-throttle dengan requestAnimationFrame)
let antrianKursor = null;
let kursorTerakhir = null;
document.addEventListener('pointermove', e => {
  kursorTerakhir = { x: e.clientX, y: e.clientY, target: e.target };
  if (antrianKursor) return;
  antrianKursor = requestAnimationFrame(() => {
    antrianKursor = null;
    if (!kursorTerakhir) return;
    const { x, y, target } = kursorTerakhir;
    const el = target.closest && target.closest('.kaca, .kaca-tebal');
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (x - r.left) / r.width;
    const py = (y - r.top) / r.height;
    el.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
    el.style.setProperty('--my', (py * 100).toFixed(1) + '%');
    el.style.setProperty('--rx', ((0.5 - py) * 6).toFixed(2) + 'deg');
    el.style.setProperty('--ry', ((px - 0.5) * 8).toFixed(2) + 'deg');
  });
}, { passive: true });

// Kembali ke posisi datar saat kursor keluar
document.addEventListener('pointerout', e => {
  const el = e.target.closest && e.target.closest('.kaca, .kaca-tebal');
  if (!el || (e.relatedTarget && el.contains(e.relatedTarget))) return;
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
}, { passive: true });

// Efek riak pada semua tombol
document.addEventListener('pointerdown', e => {
  const btn = e.target.closest && e.target.closest('.btn');
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const riak = document.createElement('span');
  riak.className = 'ripple';
  riak.style.left = (e.clientX - r.left) + 'px';
  riak.style.top = (e.clientY - r.top) + 'px';
  btn.appendChild(riak);
  setTimeout(() => riak.remove(), 720);
}, { passive: true });

// Angka pada kartu statistik berjalan saat muncul
(function () {
  function jalankan(el) {
    if (el.dataset.dianimasikan) return;
    el.dataset.dianimasikan = '1';
    const asli = el.textContent.trim();
    const angka = parseFloat(asli.replace(/[^\d.-]/g, ''));
    if (!isFinite(angka)) return;
    const akhir = asli;
    const akhiran = asli.replace(/[\d]/g, '').trim();
    const mulai = performance.now();
    function langkah(now) {
      const p = Math.min(1, (now - mulai) / 750);
      const val = Math.round(angka * (1 - Math.pow(1 - p, 3)));
      el.textContent = String(val) + akhiran;
      if (p < 1) requestAnimationFrame(langkah);
      else el.textContent = akhir;
    }
    requestAnimationFrame(langkah);
  }
  const observer = new MutationObserver(() =>
    document.querySelectorAll('.angka').forEach(jalankan));
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () =>
    document.querySelectorAll('.angka').forEach(jalankan));
})();

/* ---------- 10. SINKRONISASI & STATUS GABUNGAN ---------- */

// Ringkasan 5 indikator yang tampil di halaman murid
UI.statusGabung = function (a) {
  if (!a) return 'belum';
  if (a.locked || (a.statusPembimbing === 'setuju' && a.statusInstruktur === 'setuju')) return 'selesai';
  if (a.statusPembimbing === 'tidak' || a.statusInstruktur === 'tidak') return 'tidak';
  if (a.statusPembimbing === 'sedang' || a.statusInstruktur === 'sedang') return 'sedang';
  if (a.statusPembimbing === 'setuju' || a.statusInstruktur === 'setuju') return 'sedang';
  return 'belum';
};

// Halaman mendaftarkan fungsi render agar ikut menyegar saat data berubah
UI.penyegar = [];
UI.daftarkanPenyegar = fn => UI.penyegar.push(fn);
window.addEventListener('pkl-data-berubah', () => {
  UI.penyegar.forEach(fn => { try { fn(); } catch (e) { console.warn('[Absensi PKL] gagal segar:', e); } });
});

// Tab lain mengubah data? Muat ulang data di tab ini (mencegah data hilang/tertutup)
window.addEventListener('storage', e => {
  if (e.key === DB_KEY) {
    DB._data = null;
    DB.load();
    UI.toast('Data disinkronkan dari tab lain.');
    window.dispatchEvent(new CustomEvent('pkl-data-berubah'));
  }
  if (e.key === SESSION_KEY) location.reload();
});

document.addEventListener('DOMContentLoaded', () => {
  if (!Loka.sehat) UI.toast('Penyimpanan browser tidak tersedia. Gunakan mode biasa, bukan incognito.', false);
});

// Biar pesan error JS tetap terlihat saat development
window.addEventListener('error', e => console.warn('[Absensi PKL]', e.message));

// Aktifkan sinkronisasi cloud bila config.js sudah diisi
Sync.init();
