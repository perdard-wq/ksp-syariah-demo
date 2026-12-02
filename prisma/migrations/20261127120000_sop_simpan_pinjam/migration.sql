-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "verificationNote" TEXT;


-- ===== Contoh kebijakan simpan pinjam (referensi) sebagai acuan =====
-- Pendapatan jasa pembiayaan (Pasal 6: jasa = bagian keuntungan koperasi, dibayar sekali saat pengajuan)
INSERT INTO "Account" ("id", "code", "name", "category", "normalBalance") VALUES
  ('acc_4104', '4104', 'Pendapatan Jasa Pembiayaan', 'REVENUE', 'CREDIT')
ON CONFLICT ("code") DO NOTHING;

-- Pasal 2.3: simpanan pokok Rp50.000
UPDATE "CooperativeSetting" SET "value" = '50000' WHERE "key" = 'defaultPrincipalSaving';

-- Pasal 3 & 4: batas per kelompok pegawai, bukan kelipatan simpanan
UPDATE "CooperativeSetting" SET "value" = '0', "label" = 'Kelipatan Simpanan untuk Plafon Pinjaman (x, 0 = tidak dipakai)',
  "description" = 'SOP tidak memakai kelipatan simpanan; batas pinjaman = nominal maksimal per kelompok pegawai, dengan syarat sisa penghasilan dicek Subkoordinator Keuangan kantor. Isi > 0 hanya bila pengurus menetapkan batas tambahan.'
  WHERE "key" = 'cashLoanSavingMultiplier';
UPDATE "CooperativeSetting" SET "label" = 'Plafon Pinjaman ASN (Rp)', "description" = 'SOP Pasal 3.4: pinjaman ASN (PNS/CPNS/PPPK) maksimal Rp15.000.000, lunas maksimal 12 bulan.' WHERE "key" = 'maxCashLoanPlafon';
UPDATE "CooperativeSetting" SET "label" = 'Biaya Administrasi Pinjaman (%)', "description" = 'SOP Pasal 6.6: 2% dari nilai pinjaman yang disetujui, dipotong sekali saat pencairan.' WHERE "key" = 'cashLoanAdminPercent';
UPDATE "CooperativeSetting" SET "label" = 'Tenor Maksimal Pinjaman (Bulan)' WHERE "key" = 'maxCashTenorMonths';
UPDATE "CooperativeSetting" SET "label" = 'Biaya Jasa Pembiayaan (%)', "description" = 'SOP Pasal 6.7: 5% dari nilai pembiayaan yang disetujui, dibayar sekali saat proses pembiayaan (tidak ditambahkan ke utang). Pendapatan 4104.' WHERE "key" = 'goodsLoanAdminPercent';
UPDATE "CooperativeSetting" SET "label" = 'Tenor Maksimal Pembiayaan ASN (Bulan)', "description" = 'SOP Pasal 4.4: maksimal 12 bulan.' WHERE "key" = 'maxGoodsTenorMonths';
UPDATE "CooperativeSetting" SET "label" = 'Batas Persetujuan Wakil Ketua (tidak dipakai)', "description" = 'SOP Pasal 5.2: bila Ketua berhalangan, Wakil Ketua atau Sekretaris menandatangani tanpa batas nominal. Parameter ini tidak lagi dipakai.' WHERE "key" = 'wakilKetuaApprovalLimit';

INSERT INTO "CooperativeSetting" ("key", "value", "label", "description", "category", "valueType", "updatedAt") VALUES
  ('maxCashLoanPlafonNonAsn', '7500000', 'Plafon Pinjaman PPNPN & Outsourcing (Rp)', 'SOP Pasal 3.5: maksimal Rp7.500.000, lunas maksimal 12 bulan.', 'PINJAMAN_TUNAI', 'NUMBER', CURRENT_TIMESTAMP),
  ('maxGoodsPlafonAsn', '20000000', 'Plafon Pembiayaan ASN (Rp)', 'SOP Pasal 4.4: pembiayaan ASN maksimal Rp20.000.000.', 'PINJAMAN_BARANG', 'NUMBER', CURRENT_TIMESTAMP),
  ('maxGoodsPlafonNonAsn', '10000000', 'Plafon Pembiayaan PPNPN & Outsourcing (Rp)', 'SOP Pasal 4.5: maksimal Rp10.000.000.', 'PINJAMAN_BARANG', 'NUMBER', CURRENT_TIMESTAMP),
  ('maxGoodsTenorNonAsnMonths', '15', 'Tenor Maksimal Pembiayaan PPNPN & Outsourcing (Bulan)', 'SOP Pasal 4.5: maksimal 15 bulan (tetap dibatasi akhir masa kerja/kontrak).', 'PINJAMAN_BARANG', 'NUMBER', CURRENT_TIMESTAMP),
  ('renewalMinInstallmentsCash', '6', 'Pinjaman Ulang: Minimal Angsuran Terbayar (kali)', 'SOP Pasal 3.7: pinjaman kembali setelah sekurang-kurangnya 6 kali angsuran; sisa pinjaman lama dilunasi.', 'PINJAMAN_TUNAI', 'NUMBER', CURRENT_TIMESTAMP),
  ('renewalMinInstallmentsGoods', '8', 'Pembiayaan Ulang: Minimal Angsuran Terbayar (kali)', 'SOP Pasal 4.7: pembiayaan kembali setelah sekurang-kurangnya 8 kali angsuran; sisa pembiayaan lama dilunasi.', 'PINJAMAN_BARANG', 'NUMBER', CURRENT_TIMESTAMP),
  ('minMembershipMonths', '1', 'Masa Keanggotaan Minimal Sebelum Meminjam (Bulan)', 'SOP Pasal 3.3 & 4.3: minimal 1 bulan menjadi anggota dan sudah membayar simpanan pokok & wajib.', 'UMUM', 'NUMBER', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
UPDATE "CooperativeSetting" SET "label" = 'Syarat Pembaruan (% cicilan, tidak dipakai)', "description" = 'Digantikan jumlah angsuran minimal sesuai SOP (6 kali pinjaman, 8 kali pembiayaan).' WHERE "key" = 'renewalMinPaidPercent';

-- Pasal 2.4: nama jabatan mengikuti SOP
UPDATE "PositionGrade" SET "name" = 'Anggota Tim / TU / PPPK' WHERE "code" = 'AT';
UPDATE "PositionGrade" SET "name" = 'PPNPN / Outsourcing' WHERE "code" = 'OUTSOURCING';