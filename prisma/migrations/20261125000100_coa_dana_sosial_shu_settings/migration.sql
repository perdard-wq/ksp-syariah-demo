-- =====================================================================
-- Migrasi data referensi: COA Dana Sosial & SHU + parameter AD/ART
-- Idempoten: aman dijalankan pada database yang sudah berisi data.
-- =====================================================================

-- 1. Akun COA baru ----------------------------------------------------
--    2103 & 2104 diminta eksplisit. 2105-2107 & 3202 dibutuhkan agar
--    penetapan (closing) SHU bisa dibukukan sesuai pos alokasi AD/ART.
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_2103', '2103', 'Dana Sosial & Kebajikan / Qardhul Hasan', 'LIABILITY', 'CREDIT'),
  ('acc_2104', '2104', 'Utang Pembagian SHU Anggota',             'LIABILITY', 'CREDIT'),
  ('acc_2105', '2105', 'Dana Pengurus & Pengelola (Alokasi SHU)', 'LIABILITY', 'CREDIT'),
  ('acc_2106', '2106', 'Dana Pendidikan Perkoperasian',           'LIABILITY', 'CREDIT'),
  ('acc_2107', '2107', 'Dana Pembangunan Daerah Kerja',           'LIABILITY', 'CREDIT'),
  ('acc_3202', '3202', 'Cadangan Koperasi (Alokasi SHU)',         'EQUITY',    'CREDIT')
ON CONFLICT ("code") DO UPDATE
  SET "name" = EXCLUDED."name",
      "category" = EXCLUDED."category",
      "normalBalance" = EXCLUDED."normalBalance";

-- 2. Parameter AD/ART, plafon, pengingat & SHU ------------------------
INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('coopAddress', 'Jl. Contoh No. 1, Kota', 'Alamat Koperasi',
   'Alamat yang tampil pada kop surat cetakan laporan & e-Statement', 'UMUM', 'TEXT', CURRENT_TIMESTAMP),
  ('coopLegalNumber', 'Badan Hukum No. -', 'Nomor Badan Hukum',
   'Nomor badan hukum / NIK koperasi untuk kop surat', 'UMUM', 'TEXT', CURRENT_TIMESTAMP),
  ('adArtDocumentUrl', '', 'Dokumen AD/ART (PDF)',
   'Diisi otomatis saat Pengurus mengunggah PDF AD/ART di tab Pengaturan', 'UMUM', 'TEXT', CURRENT_TIMESTAMP),
  ('adArtDocumentName', '', 'Nama File AD/ART',
   'Nama file asli PDF AD/ART yang terakhir diunggah', 'UMUM', 'TEXT', CURRENT_TIMESTAMP),
  ('cashLoanSavingMultiplier', '5', 'Kelipatan Simpanan untuk Plafon Tunai (x)',
   'Plafon tunai = MIN(kelipatan x total simpanan anggota, plafon nominal maksimal) dikurangi sisa pokok pinjaman berjalan',
   'PINJAMAN_TUNAI', 'NUMBER', CURRENT_TIMESTAMP),
  ('dueReminderDaysBefore', '3', 'Pengingat Jatuh Tempo (Hari Sebelum)',
   'Notifikasi otomatis dikirim ke anggota sekian hari sebelum tanggal jatuh tempo angsuran', 'PAYROLL', 'NUMBER', CURRENT_TIMESTAMP),
  ('shuReservePercent',        '25', 'SHU: Cadangan Koperasi (%)',          'Porsi SHU bersih untuk cadangan (akun 3202)',                         'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuSavingServicePercent',  '20', 'SHU: Jasa Simpanan Anggota (%)',      'Dibagi ke anggota sesuai proporsi saldo simpanan (akun 2104)',        'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuLoanServicePercent',    '25', 'SHU: Jasa Pinjaman Anggota (%)',      'Dibagi ke anggota sesuai partisipasi margin/laba ditahan (akun 2104)', 'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuBoardPercent',          '10', 'SHU: Dana Pengurus & Pengelola (%)',  'Akun 2105',                                                            'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuEducationPercent',      '10', 'SHU: Dana Pendidikan (%)',            'Akun 2106',                                                            'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuSocialPercent',          '5', 'SHU: Dana Sosial (%)',                'Akun 2103',                                                            'SHU', 'PERCENT', CURRENT_TIMESTAMP),
  ('shuDevelopmentPercent',     '5', 'SHU: Dana Pembangunan Daerah Kerja (%)', 'Akun 2107',                                                         'SHU', 'PERCENT', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- 3. Hapus parameter SHU versi lama (3 pos) yang digantikan 7 pos di atas
DELETE FROM "CooperativeSetting"
WHERE "key" IN ('shuMemberSavingSharePercent', 'shuMemberLoanSharePercent', 'shuReserveSharePercent');
