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

## v1.23.0 — 15-12-2026 · Data demo Jul–Des & uji E2E Playwright
### Fitur baru
- **Uji end-to-end (E2E) otomatis**: browser Edge memakai aplikasi seperti pengguna sungguhan untuk setiap peran: pengunjung, anggota, Sekretaris, Bendahara, Verifikatur, Ketua, Wakil Ketua, Pengawas, Admin. Skenarionya mencakup siklus pinjaman tunai, formulir sukarela bertanda tangan, pinjaman kantor sampai Surat Keterangan Lunas, kas & payroll, serta pembatasan hak akses. Berjalan di database uji terpisah; jalankan dengan `npm run test:e2e`.
- **Data demo Juli–Desember 2026** dengan transaksi beragam: payroll Juli–November, pinjaman ditolak & dilunasi dipercepat, pembelian aset tetap, penarikan sukarela, dana sosial, mutasi antar rekening, pinjaman kantor lunas, formulir sukarela, saldo awal pindahan, draf payroll Desember, dan tutup buku Juli–November.
### Perbaikan
- Form **Pinjaman Kantor**: nominal bulat (mis. Rp 2.500.000) sebelumnya ditolak browser tanpa pesan yang jelas karena aturan kelipatan yang salah; kini nominal kelipatan Rp 1.000 diterima.


## v1.22.1 — 15-12-2026 · Quality gate: ESLint, keamanan akun impor, pesan gagal koneksi
### Perbaikan
- **Keamanan akun**: impor Excel anggota tidak lagi membuat akun login dengan password bawaan yang sama untuk semua orang (bisa dipakai orang lain yang tahu NIP untuk mengambil alih akun). Akun login dibuat lewat menu **Akun Pengguna** dengan password sementara acak.
- Bila koneksi ke server terputus, Laporan Keuangan, Laporan Bulanan/SHU, Kartu Anggota, dan Payroll kini menampilkan pesan "Tidak dapat terhubung ke server…" alih-alih diam/tertahan.
- Pesan error di Kartu Anggota kini berwarna merah (sebelumnya memakai warna yang tidak terdefinisi).
- Pemeriksaan mutu: pemeriksa kode (ESLint) dipasang dan bersih, pemeriksaan tipe kini juga mencakup berkas uji; perapian kecil (import tak terpakai, dependensi efek tampilan).


## v1.22.0 — 15-12-2026 · Pilihan bank BUMN & rekening dummy
### Fitur baru
- **Pilihan nama bank** saat menambah/mengubah rekening (Payroll & Buku Kas → Rekening & Rekonsiliasi Bank): bank BUMN didahulukan (BRI, Mandiri, BNI, BTN), lalu bank syariah dan bank lain, atau ketik sendiri. Status syariah/konvensional terisi otomatis sesuai bank. Nomor rekening boleh dikosongkan dulu. Ubah data rekening kini memakai form, bukan kotak isian berurutan.
- **Data demo**: rekening utama memakai nama BSI, ditambah tiga rekening contoh di BRI, Mandiri, dan BNI dengan nomor rekening kosong.


## v1.21.0 — 15-12-2026 · Saldo awal manual, penyesuaian CALK, pelunasan pinjaman kantor, kartu & tema
### Fitur baru
- **Tambah Saldo Awal** per anggota (Anggota & Simpanan → tombol **Saldo awal**): untuk simpanan pokok/wajib/sukarela yang sudah ada sebelum aplikasi dipakai. Nominal ditambahkan ke saldo sekarang, wajib diberi tanggal posisi dan keterangan sumber data, tidak bisa untuk rekening sendiri, dan Ketua serta Pengawas mendapat notifikasi.
- **Penyesuaian CALK** (Laporan → Laporan Keuangan Lengkap, bagian 6): Bendahara, Sekretaris, atau Ketua dapat mengganti narasi bagian umum, dasar penyusunan, kebijakan akuntansi, dan peristiwa penting, atau menambah penjelasan di bawah bagian yang berisi angka bila ada perbedaan dengan kondisi riil. Ada bagian baru "Penjelasan lain". Berlaku untuk periode itu saja atau semua periode, wajib disertai alasan, tercatat di Audit Trail, ikut terbawa ke ekspor Excel, dan bisa dikembalikan ke isi otomatis. Angka tetap dari pembukuan.
- **Penatausahaan pelunasan pinjaman kantor**: saringan Diajukan/Berjalan/Lewat jatuh tempo/Lunas beserta jumlahnya, ringkasan pelunasan tahun berjalan, pilihan rekening penerima pembayaran, dan **Surat Keterangan Lunas** yang bisa dicetak dari kartu pinjaman berstatus lunas.
- Menu **Ubah Simpanan Sukarela** (sebelumnya "Formulir Sukarela") dan tombol pintasnya di Portal Anggota, supaya anggota mudah mengajukan perubahan potongan sukarela ke Bendahara.
- Perintah `npm run dev:demo` untuk mencoba aplikasi di laptop dengan data contoh dan tombol akun demo; data asli tidak dipakai. Kembali ke data asli dengan `npm run dev`.
### Perbaikan
- **Kartu Tanda Anggota** dirapikan: kotak segi enam di tanda tangan dihapus (QR polos, blok tanda tangan ringkas); sisi belakang kini selaras dengan sisi depan (latar terang, garis pengaman, warna sama) dengan pita magnetik di atas dan **barcode nomor anggota** di bawah, menggantikan baris kode mesin.
- **Tema Vice City** disesuaikan dengan warna resmi situs GTA VI (gradasi logo biru periwinkle–ungu–magenta–pink–koral–peach, aksen pink, emas, dan biru langit, latar malam navy-ungu); kontras teks tetap memenuhi standar keterbacaan. Grafik memakai pasangan biru–koral (terang) dan biru langit–emas (gelap) yang aman bagi buta warna.
- Rekening bank tanpa nama bank tidak lagi tertulis "null" di CALK bagian kas.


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
