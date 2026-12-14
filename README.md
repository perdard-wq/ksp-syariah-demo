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
| **Kinerja** | 17 indikator per aspek (permodalan, kualitas pinjaman, efisiensi, likuiditas, rentabilitas & pertumbuhan, jatidiri, kepatuhan) dengan grafik zona baik/cukup/perhatian, donat status, skor per aspek, kolektibilitas, grafik bulanan; **ambang penilaian dapat diatur** (dengan rekomendasi & alasannya) dan **target tahunan** dengan progres terhadap laju bulan berjalan |
| **Status anggota** | Aktif, cuti, **akan pensiun/mutasi/kontrak berakhir** (6 bulan sebelumnya, dengan hitung mundur), pensiun, mutasi, mengundurkan diri, meninggal (ahli waris), diberhentikan; saringan per status, rekap di CALK & kinerja, temuan pengawasan untuk pinjaman yang melewati akhir masa kerja |
| **Kuasa persetujuan** | Pejabat yang berhalangan memberi kuasa (atau pengurus mengajukan kuasa) maks. 30 hari; persetujuan/pencairan oleh penerima kuasa tercatat **"a.n."** di audit trail & dokumen; Pengawas/Admin tidak dapat menerima kuasa; satu orang tetap hanya satu tahap per pinjaman |
| **Kartu Tanda Anggota** | Kartu ukuran KTP siap cetak bolak-balik: depan bergaya KTP/SIM (logo, foto, NIP, nomor, status, latar pengaman guilloche) dengan **QR tanda tangan elektronik** Ketua; belakang bergaya sci-fi berisi saldo simpanan & pinjaman berjalan. QR membuka halaman verifikasi publik (sah/tidak berlaku/palsu, nama disamarkan) |
| **Foto** | Foto koperasi sebagai banner Beranda & Portal; foto anggota diunggah sendiri atau oleh Sekretaris, dipotong otomatis, **metadata lokasi (EXIF/GPS) dihapus**, tidak disimpan di folder publik (unggah dinonaktifkan di demo) |
| **Tema** | Mode terang/gelap dan tema pilihan **Vice City** (pink senja, teal, navy) dengan kontras teks ≥ 4,5:1 |
| **Dokumen** | Logo koperasi di kop dan stempel di tanda tangan pengurus (perjanjian, kuitansi, formulir sukarela, kartu pinjaman kantor, laporan), bisa ditampilkan/disembunyikan per dokumen |
| **Keamanan** | Akun per anggota (username = NIP), password sementara wajib diganti, kunci akun setelah gagal login, sesi bertanda tangan HMAC, perlindungan CSRF, CSP, audit trail, pemberitahuan privasi (UU PDP), backup terenkripsi AES-256-GCM, Admin sistem sebagai peninjau hanya-baca (pemisahan tugas) |

Prinsip syariah yang diterapkan: dana sosial & bunga bank konvensional dicatat sebagai **dana kebajikan** (bukan pendapatan), SHU dibagi berdasarkan keputusan Rapat Anggota.

## Tampilan (data dummy)

| Kinerja Koperasi | Kuasa Persetujuan |
|---|---|
| ![Kinerja](screenshots/kinerja-terang.png) | ![Kuasa](screenshots/kuasa-persetujuan.png) |
| **Perjanjian dengan logo & stempel** | **Beranda (mode tinjau Admin)** |
| ![Perjanjian](screenshots/perjanjian-logo-stempel.png) | ![Beranda](screenshots/beranda-admin-biru.png) |
| **Status anggota (pensiun/mutasi/keluar)** | **Ringkasan Pengawasan** |
| ![Status anggota](screenshots/anggota-status.png) | ![Pengawasan](screenshots/pengawasan-status-anggota.png) |
| **Kartu Tanda Anggota (depan & belakang)** | **Verifikasi QR di HP** |
| ![Kartu anggota](screenshots/kartu-anggota.png) | ![Verifikasi kartu](screenshots/kartu-verifikasi.png) |
| **Portal Anggota dengan foto koperasi** | **Tema Vice City** |
| ![Foto koperasi di Portal](screenshots/foto-portal.png) | ![Tema Vice City](screenshots/tema-vice-beranda.png) |

Riwayat fitur dan perbaikan per versi: [CHANGELOG.md](CHANGELOG.md) (versi saat ini tampil di bawah menu samping aplikasi).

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
