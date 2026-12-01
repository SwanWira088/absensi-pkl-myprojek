/* ============================================================
   CONFIG.JS — Pengaturan Supabase (sinkron data lintas perangkat)
   ------------------------------------------------------------
   CARA PAKAI (sekali saja):
   1. Buka https://supabase.com → New project (gratis).
   2. SQL Editor → jalankan SQL ini:

      create table if not exists pkl_data (
        id text primary key,
        data jsonb not null,
        versi bigint default 0,
        diperbarui timestamptz default now()
      );
      alter table pkl_data enable row level security;
      create policy "izin baca" on pkl_data for select to anon using (true);
      create policy "izin tulis" on pkl_data for all to anon using (true) with check (true);

   3. Project Settings → API → salin `Project URL` dan `anon public key`.
   4. Tempel keduanya di bawah ini, lalu upload ulang ke GitHub Pages.

   Jika dikosongkan, aplikasi tetap berjalan dengan localStorage
   (data hanya tersimpan di perangkat masing-masing).
   ============================================================ */

const SUPABASE_URL = '';
const SUPABASE_ANON_KEY = '';

// Nama tabel & baris penyimpanan. Tidak perlu diubah jika mengikuti SQL di atas.
const SUPABASE_TABEL = 'pkl_data';
const SUPABASE_BARIS = 'utama';
