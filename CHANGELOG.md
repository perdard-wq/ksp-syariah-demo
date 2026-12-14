# Riwayat Versi — Aplikasi KSP Syariah

Format nomor versi **1.x.y**:
- **x** naik bila ada **fitur baru** atau perubahan aturan;
- **y** naik bila hanya **perbaikan (bug fix)** atau perapian tampilan.

Nomor versi yang terpasang tampil di bawah menu samping aplikasi.
Riwayat sebelum v1.17.0 disusun ulang dari catatan pengembangan; riwayat kode (git) dimulai di v1.17.0.

Cara mencatat perubahan berikutnya: tulis di bagian **Belum dirilis**, lalu jalankan `npm run rilis -- minor` (fitur) atau `npm run rilis -- patch` (perbaikan).

---

## Belum dirilis

### Fitur baru
- (belum ada)

### Perbaikan
- (belum ada)

---

## v1.20.0 — 15-12-2026 · Kartu Tanda Anggota + QR verifikasi
### Fitur baru
- **Kartu Tanda Anggota** ukuran KTP (85,6 × 54 mm), siap cetak bolak-balik: sisi depan berisi logo & nama koperasi, foto, NIP, nomor anggota, nama, status keanggotaan, kota & tanggal, serta QR tanda tangan elektronik Ketua Koperasi dengan latar pengaman bergaris seperti KTP/SIM; sisi belakang bergaya sci-fi berisi saldo simpanan, pinjaman berjalan, dan baris kode mesin.
- Dibuka dari Portal Anggota (tombol **Kartu Anggota**) atau oleh pengurus dari daftar Anggota & Simpanan (tombol **Kartu**). Kartu anggota yang sudah keluar diberi cap "TIDAK BERLAKU".
- **QR verifikasi**: dipindai dengan HP, membuka halaman yang menyatakan kartu sah/tidak dan status keanggotaan terkini; nama disamarkan dan tanpa NIP atau nominal. Kartu yang diubah atau dipalsukan terdeteksi.
- Pengaturan baru **Kota Koperasi** (bawaan: Kota Contoh) untuk tempat penandatanganan.


## v1.19.0 — 15-12-2026 · Foto koperasi & foto anggota
### Fitur baru
- **Foto koperasi** (Pengaturan → Logo, Stempel & Foto, oleh Ketua/Sekretaris): tampil sebagai banner di Beranda dan Portal Anggota.
- **Foto anggota**: anggota bisa mengunggah fotonya sendiri dari Portal Anggota; Sekretaris bisa mengunggah/mengganti/menghapus lewat form Ubah. Foto tampil di daftar anggota, kartu pengguna di menu samping, dan pojok kanan atas.
- Foto otomatis dipotong persegi, diperkecil, dan **lokasi/metadata (EXIF/GPS) dihapus** sebelum disimpan. Hanya JPG/PNG asli yang diterima (maks. 2 MB untuk anggota, 3 MB untuk koperasi).
- Foto hanya bisa dilihat oleh pemiliknya dan pengurus/pengawas yang sudah login; tidak disimpan di folder publik. Setiap unggah/hapus tercatat di jejak audit.
- Folder foto ikut dicadangkan (terenkripsi) oleh backup harian.
### Perubahan aturan
- Pemberitahuan privasi diperbarui (foto wajah bersifat opsional); semua pengguna diminta menyetujui ulang saat login berikutnya.



## v1.18.0 — 15-12-2026 · Tema pilihan Vice City
### Fitur baru
- Tema warna pilihan **Vice City** (pink senja, teal laut, navy malam, hijau palem) di menu ⋮, untuk mode terang dan gelap; tema biru-putih tetap bawaan. Warna teks dan tombol dipilih agar tetap mudah dibaca (kontras minimal 4,5:1), dan cetakan/PDF tetap berwarna netral.


## v1.17.0 — 03-12-2026 · Status anggota pensiun/mutasi/keluar
### Fitur baru
- Status anggota yang jelas: Aktif, Akan pensiun/mutasi/kontrak berakhir (6 bulan sebelumnya, dengan hitung mundur), Lewat akhir masa kerja, Cuti, Pensiun, Mutasi, Mengundurkan diri, Meninggal dunia, Diberhentikan.
- Saringan status dengan jumlah di daftar anggota; form Ubah mencatat rencana keluar; form Keluar terisi otomatis dari rencana, keterangan wajib untuk meninggal (ahli waris) dan diberhentikan (dasar keputusan).
- Rekap status di CALK, Kartu Pegawai, Kinerja, dan Beranda Sekretaris/Bendahara.
- Temuan pengawasan baru: anggota lewat akhir masa kerja masih aktif, anggota akan keluar ≤ 6 bulan, pinjaman yang cicilannya melewati akhir masa kerja.
- Nomor versi tampil di bawah menu samping; riwayat versi (berkas ini) dan pencatatan versi lokal.
### Perbaikan
- Anggota yang sudah keluar tidak lagi menampilkan potongan rutin (tertulis "tidak dipotong").
- Ringkasan Pengawasan tidak lagi menampilkan "0 cuti" / "0 keluar".

## v1.16.0 — 03-12-2026 · Kuasa persetujuan, logo & stempel, target Kinerja
### Fitur baru
- Kuasa persetujuan: pejabat memberi kuasa atau pengurus lain mengajukan kuasa (maks. 30 hari); persetujuan tercatat "a.n." pemberi kuasa.
- Unggah logo koperasi dan stempel; tampil di kop surat, perjanjian, formulir sukarela, dan pinjaman kantor (bisa dimatikan per cetakan).
- Kinerja: target tahunan dan pengaturan ambang "baik/cukup" per indikator, lengkap dengan alasan rekomendasinya; grafik zona, donat status, skor per aspek.
- Data demo tambahan untuk tampilan publik.
### Perbaikan
- Pemisahan tugas diperketat: satu orang hanya satu tahap per pinjaman (verifikasi/persetujuan/pencairan), termasuk bila lewat kuasa; pinjaman kantor: penyetuju ≠ pencair.
- Gambar logo/stempel tidak tampil pada demo yang berjalan di sub-alamat.

## v1.15.0 — 03-12-2026 · Tema biru-putih, Admin peninjau, menu Kinerja
### Fitur baru
- Tema warna biru-putih (terang dan gelap).
- Akun Admin dapat meninjau seluruh menu dalam mode hanya-baca.
- Menu Kinerja Koperasi: 17 indikator per aspek dengan status Baik/Cukup/Perlu perhatian.

## v1.14.0 — 03-12-2026 · Beranda
### Fitur baru
- Beranda berisi kartu modul berwarna dengan ikon beranimasi dan daftar pekerjaan yang menunggu sesuai peran.

## v1.13.0 — 03-12-2026 · Pengamanan lanjutan
### Fitur baru
- Admin dipisahkan dari transaksi keuangan (pemisahan tugas).
- Pemberitahuan privasi sesuai UU PDP yang wajib dibaca setelah login.
- Backup terenkripsi, uji pulih backup terjadwal, HTTPS di jaringan kantor, uji keamanan otomatis.
### Perbaikan
- Satu rute laporan SHU memeriksa isian sebelum memeriksa login; urutannya diperbaiki.
- Pustaka Excel dinaikkan ke versi yang menutup celah keamanan.

## v1.12.0 — 02-12-2026 · Akad sesuai SOP, Berita Acara Pengawas, Pelaporan ODS
### Fitur baru
- Akad pinjaman dan pembiayaan mengikuti SOP simpan pinjam.
- SHU tertunda dapat didasarkan pada Berita Acara yang disetujui Pengawas.
- Pelaporan ODS mandiri: jadwal, daftar kelengkapan, paket Excel, dan catatan penyampaian.
- Impor anggota memakai NIP sebagai kunci pencocokan.

## v1.11.0 — 02-12-2026 · SHU Tertunda
### Fitur baru
- Pencatatan, pembayaran, dan pengalihan SHU tahun buku lama, termasuk untuk eks-anggota.

## v1.10.0 — 02-12-2026 · Pemulihan hapus buku, pelepasan aset, tampilan HP
### Fitur baru
- Pemulihan pinjaman yang sudah dihapus buku; penjualan/penghapusan aset tetap; pembatalan penetapan SHU oleh Ketua.
- Laporan keuangan cut-off per tanggal.
- Tampilan HP: navigasi bawah dan kartu ringkas.
### Perbaikan
- Jurnal penutup SHU dan pembaliknya tidak lagi terhitung ganda di laporan hasil usaha dan perhitungan SHU.
- Istilah lama "Pinjaman Pribadi/Barang" dirapikan menjadi Pinjaman/Pembiayaan.

## v1.9.0 — 27-11-2026 · Penyesuaian SOP Simpan Pinjam
### Fitur baru
- Plafon, tenor, syarat keanggotaan, dan pembaruan pinjaman mengikuti SOP; perjanjian dan kuitansi pinjaman dapat dicetak.
- Jasa pembiayaan 5% dibayar sekali, tidak lagi ditambahkan ke utang.
### Perubahan aturan
- Persetujuan oleh Ketua, atau Wakil Ketua/Sekretaris bila Ketua berhalangan; batas Rp15 juta untuk Wakil dihapus.

## v1.8.0 — 27-11-2026 · Kepatuhan SAK EP & multi-bank
### Fitur baru
- Banyak rekening kas/bank dan rekonsiliasi bank bulanan; pemisahan dana non-halal.
- Laporan keuangan lengkap (posisi keuangan, hasil usaha, perubahan ekuitas, arus kas, dana kebajikan, CALK).
- Tutup buku: penyusutan, penyisihan piutang, hapus buku, kunci periode; lampiran bukti transaksi.

## v1.7.0 — 26-11-2026 · Paket pemasangan di PC kantor
### Fitur baru
- Skrip pemasangan, pemindahan data, pembaruan, dan cek kesehatan untuk PC kantor (Windows).

## v1.6.0 — 26-11-2026 · Keamanan akun & server
### Fitur baru
- Akun anggota massal (username = NIP), aturan password, kunci akun setelah salah password, sesi yang dapat dibatalkan, perlindungan CSRF dan header keamanan.

## v1.5.0 — 26-11-2026 · Penyempurnaan akuntansi
### Fitur baru
- Kategori kas untuk aset tetap dan penyaluran dana; koreksi transaksi dengan jurnal balik (tanpa menghapus).
- Rekonsiliasi buku pembantu vs buku besar; pembayaran SHU dengan dasar keputusan RAT.

## v1.4.0 — 26-11-2026 · Pelunasan dipercepat
### Fitur baru
- Anggota mengajukan pelunasan; Bendahara melunasi penuh; rekap potongan gaji ditandai untuk dihitung ulang.

## v1.3.0 — 26-11-2026 · Otoritas menu per peran
### Fitur baru
- Menu sesuai peran; Ringkasan Pengawasan dengan temuan otomatis; Audit Trail dengan ekspor Excel.

## v1.2.0 — 26-11-2026 · Formulir sukarela & dokumentasi
### Fitur baru
- Formulir simpanan sukarela dengan tanda tangan di layar; dokumentasi kegiatan (foto/PDF); menu samping dapat diciutkan.
### Perubahan aturan
- Admin pinjaman barang diakui saat penyerahan barang.

## v1.1.0 — 25-11-2026 · Impor data awal
### Fitur baru
- Impor daftar potongan dari Excel (anggota, kanal gaji, pinjaman berjalan) dan pembaruan NIP.

## v1.0.0 — sebelum 25-11-2026 · Versi dasar
- Simpanan pokok/wajib/sukarela, pinjaman dan pembiayaan barang, payroll potongan gaji, buku kas, SHU, pengingat jatuh tempo, AD/ART.
