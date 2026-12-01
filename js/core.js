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
          kelas: '12', jurusan: 'RPL',
          tempatPkl: 'PT Contoh Sejahtera',
          mulai: '2026-01-05', selesai: '2026-06-30',
          dibuat: new Date().toISOString()
        }
      ],
      absens: [],
      jurnals: [],
      requests: [],
      log: []
    };
  },

  load() {
    if (this._data) return this._data;
    const mentah = localStorage.getItem(DB_KEY);
    if (!mentah) {
      this._data = this._seed();
      this.simpan();
    } else {
      try { this._data = JSON.parse(mentah); }
      catch (e) { console.error('Data rusak, reset:', e); this._data = this._seed(); this.simpan(); }
    }
    return this._data;
  },

  simpan() {
    localStorage.setItem(DB_KEY, JSON.stringify(this._data));
    // Beri tahu halaman lain (tab berbeda) bahwa data berubah
    window.dispatchEvent(new CustomEvent('pkl-data-berubah'));
  },

  get(tabel) { return this.load()[tabel] || []; },
  set(tabel, isi) { this.load()[tabel] = isi; this.simpan(); },

  reset() { localStorage.removeItem(DB_KEY); this._data = null; this.load(); },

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
    const id = localStorage.getItem(SESSION_KEY);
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
    localStorage.setItem(SESSION_KEY, u.id);
    DB.catat('Login', u);
    return { ok: true, user: u };
  },

  logout() {
    const u = this.current();
    if (u) DB.catat('Logout', u);
    localStorage.removeItem(SESSION_KEY);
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

  tambah(data) {
    const users = DB.get('users');
    if (users.some(u => u.username.toLowerCase() === data.username.toLowerCase().trim()))
      return { ok: false, pesan: 'Username sudah dipakai.' };
    const baru = { ...data, id: Util.uid('u'), aktif: true, dibuat: new Date().toISOString() };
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
    localStorage.setItem(SESSION_KEY, target.id);
    DB.catat('Admin ganti akun -> ' + target.username, target);
    return { ok: true };
  },

  kembaliKeAdmin() {
    const asal = sessionStorage.getItem('pkl_admin_asal');
    if (asal) {
      localStorage.setItem(SESSION_KEY, asal);
      sessionStorage.removeItem('pkl_admin_asal');
      location.href = 'admin.html';
    } else location.href = 'index.html';
  }
};

/* ---------- 4. ABSEN ---------- */
const Absen = {
  semua() { return DB.get('absens'); },
  milik(muridId) { return DB.get('absens').filter(a => a.muridId === muridId); },
  cari(id) { return DB.get('absens').find(a => a.id === id); },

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
      // Aturan (b): langsung kunci jika diubah jadi sakit/izin (approval akan mengunci final nanti)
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
    if (a.locked) return { ok: false, pesan: 'Absen terkunci, tidak bisa diedit.' };
    Object.assign(a, data, { dieditOlehPembimbing: Auth.current()?.nama });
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

/* ---------- 7. ANALISIS ---------- */
const Analisis = {
  // Ringkasan absen untuk satu murid
  absenMurid(muridId) {
    const semua = Absen.milik(muridId);
    const hitung = s => semua.filter(a => a.status === s).length;
    const setuju = p => semua.filter(a => a[p] === 'setuju').length;
    const persen = semua.length ? Math.round(setuju('statusPembimbing') / semua.length * 100) : 0;
    return {
      total: semua.length,
      hadir: hitung('hadir'), izin: hitung('izin'), sakit: hitung('sakit'),
      setujuPembimbing: setuju('statusPembimbing'),
      setujuInstruktur: setuju('statusInstruktur'),
      sedangDiperiksa: semua.filter(a => a.statusPembimbing === 'sedang' || a.statusInstruktur === 'sedang').length,
      belumDiperiksa: semua.filter(a => a.statusPembimbing === 'belum' || a.statusInstruktur === 'belum').length,
      tidakSetuju: semua.filter(a => a.statusPembimbing === 'tidak' || a.statusInstruktur === 'tidak').length,
      persenDisetujui: persen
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

// Kilau kaca mengikuti posisi kursor
document.addEventListener('pointermove', e => {
  const el = e.target.closest && e.target.closest('.kaca, .kaca-tebal');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
  el.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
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

// Biar pesan error JS tetap terlihat saat development
window.addEventListener('error', e => console.warn('[Absensi PKL]', e.message));
