-- Kota tempat penandatanganan dokumen koperasi (dipakai Kartu Tanda Anggota). Data saja, tanpa perubahan struktur.
INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('coopCity', 'Kota Contoh', 'Kota Koperasi',
   'Kota tempat penandatanganan yang tampil di Kartu Tanda Anggota (mis. "Kota Contoh, 15 Desember 2026")',
   'UMUM', 'TEXT', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
