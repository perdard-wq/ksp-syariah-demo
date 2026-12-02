# KSP Syariah — Aplikasi Penatausahaan Koperasi Simpan Pinjam (Demo)

Aplikasi web untuk mengelola koperasi simpan pinjam syariah karyawan satu kantor: simpanan, pinjaman berjenjang, pembiayaan barang, potongan gaji (payroll), pembukuan otomatis, laporan keuangan, SHU, dan pengawasan.

> **Penafian.** Repositori ini adalah versi **demo**. Seluruh data adalah **data dummy**. Nama jabatan, nominal, dan ketentuan simpan pinjam di dalamnya hanyalah **contoh kebijakan (referensi)** yang disamarkan — **bukan** ketentuan resmi koperasi atau instansi mana pun.

## Fitur utama

| Kelompok | Fitur |
|---|---|
| **Anggota** | Portal saldo simpanan pokok/wajib/sukarela, pengajuan pinjaman & pembiayaan (dengan batas dan simulasi cicilan), jadwal angsuran, pengajuan pelunasan dipercepat, formulir simpanan sukarela bertanda tangan |
| **Pengurus** | Alur berjenjang: pengajuan → verifikasi → persetujuan → pencairan (tanpa bisa memproses milik sendiri), surat perjanjian & kuitansi siap cetak, pinjaman kantor, data anggota & impor Excel |
| **Bendahara** | Rekap potongan gaji bulanan, buku kas (multi-rekening bank syariah/konvensional), rekonsiliasi bank, aset tetap & penyusutan, penyisihan piutang per kolektibilitas, tutup buku & kunci periode, hapus buku & pemulihannya, penjualan/pelepasan aset, koreksi dengan jurnal balik |
| **Laporan** | Laporan keuangan lengkap (posisi keuangan, perhitungan hasil usaha anggota/non-anggota, perubahan ekuitas, arus kas metode langsung, dana kebajikan, CALK), cut-off per tanggal bebas, laporan SHU dengan penetapan RAT (dan pembatalannya), **SHU tertunda** tahun lalu termasuk anggota yang sudah keluar (dasar keputusan RAT atau berita acara yang disetujui Pengawas), kartu anggota, ekspor Excel |
| **Pelaporan** | Paket pelaporan **ODS Mandiri** (Permenkop UKM 2/2024 Ps 10): keputusan pelaporan, jadwal & status per KUK, paket Excel/JSON siap unggah, daftar kelengkapan, catatan tanda terima |
| **Pengawas** | Ringkasan pengawasan dengan temuan otomatis (jurnal tidak seimbang, pemisahan tugas, tunggakan, rekonsiliasi, tenggat laporan) persetujuan berita acara SHU tertunda, dan audit trail |
| **Keamanan** | Akun per anggota (username = NIP), password sementara wajib diganti, kunci akun setelah gagal login, sesi bertanda tangan HMAC, perlindungan CSRF, CSP, audit trail |

Prinsip syariah yang diterapkan: dana sosial & bunga bank konvensional dicatat sebagai **dana kebajikan** (bukan pendapatan), SHU dibagi berdasarkan keputusan Rapat Anggota.

## Teknologi
Next.js 15 (App Router) · React 19 · Tailwind CSS 4 · Prisma 6 · PostgreSQL · TypeScript.

## Mencoba demo
Akun demo (password `ksp12345`): `ketua`, `wakilketua`, `bendahara`, `sekretaris`, `verifikatur`, `pengawas`, `siti` (anggota), `admin`.
Pada mode demo, unggah file, unduh backup, ganti password, dan pengelolaan akun dinonaktifkan; data direset otomatis setiap hari.

## Menjalankan secara lokal
```bash
npm install
cp .env.example .env            # isi DATABASE_URL & SESSION_SECRET
npx prisma migrate deploy
npx tsx prisma/seed.ts --with-demo-members
npx tsx prisma/seed-demo-sep-nov.ts   # 10 transaksi contoh Sep–Nov 2026
npm run dev
```

### Mode demo / hosting di sub-path
| Variabel | Kapan | Fungsi |
|---|---|---|
| `NEXT_PUBLIC_BASE_PATH=/nama` | saat build | aplikasi berjalan di `https://domain/nama` |
| `NEXT_PUBLIC_DEMO_MODE=1` | saat build | tampilkan akun demo & spanduk demo |
| `DEMO_MODE=1` | saat berjalan | matikan fitur sensitif, izinkan reset data |

`scripts/demo-start.sh` menunggu database, mengisi data dummy bila kosong, mereset tiap 24 jam, dan membuat kunci sesi acak saat menyala.

## Lisensi
Kode ini dibagikan untuk keperluan belajar dan demo komunitas.
