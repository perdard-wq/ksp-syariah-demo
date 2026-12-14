// Pemberitahuan privasi (UU 27/2022 tentang Pelindungan Data Pribadi). Dipakai halaman /privasi dan layar persetujuan.
// Naikkan PRIVACY_NOTICE_VERSION bila isi berubah: semua pengguna akan diminta membaca ulang saat login berikutnya.
export const PRIVACY_NOTICE_VERSION = "2026-12-15"; // + foto anggota

export type PrivacySection = { title: string; items: string[] };

export function privacySections(coop: string): PrivacySection[] {
  return [
    {
      title: "Pengendali data",
      items: [
        `${coop} (Pengurus) adalah pengendali data pribadi anggota di aplikasi ini. Pengawas mengawasi pelaksanaannya.`,
        "Pertanyaan, permintaan, atau pengaduan tentang data pribadi disampaikan kepada Sekretaris koperasi.",
      ],
    },
    {
      title: "Data yang diproses",
      items: [
        "Identitas keanggotaan: nama, NIP, unit kerja, jabatan, status kepegawaian, tanggal masuk, nomor HP (bila diisi).",
        "Data keuangan pribadi: saldo dan mutasi simpanan, pinjaman/pembiayaan, angsuran, potongan gaji, dan SHU. Data ini termasuk data pribadi yang bersifat spesifik (UU 27/2022 Pasal 4 ayat (2)) sehingga dijaga lebih ketat.",
        "Data akun & jejak penggunaan: username, waktu login, dan aksi yang dilakukan di aplikasi (audit trail).",
        "Dokumen pendukung yang diunggah pengurus (mis. formulir, bukti pencairan).",
        "Foto wajah anggota (opsional), diunggah sendiri oleh anggota atau oleh Sekretaris, untuk mengenali anggota saat verifikasi dan pelayanan. Lokasi dan metadata kamera dihapus otomatis. Foto hanya dapat dilihat anggota yang bersangkutan, pengurus, dan Pengawas; anggota dapat mengganti atau menghapusnya kapan saja di Portal Anggota.",
      ],
    },
    {
      title: "Tujuan dan dasar pemrosesan",
      items: [
        "Menjalankan hak dan kewajiban keanggotaan sesuai AD/ART: simpanan, pinjaman/pembiayaan, potongan gaji, pembagian SHU (dasar: pemenuhan perjanjian keanggotaan).",
        "Memenuhi kewajiban hukum koperasi: pembukuan, laporan keuangan, RAT, dan pelaporan kepada Kementerian Koperasi (dasar: kewajiban hukum).",
        "Menjaga keamanan dan akuntabilitas: audit trail, pengawasan, dan pencegahan kecurangan (dasar: kepentingan yang sah).",
        "Data tidak dijual, tidak dipakai untuk pemasaran, dan tidak dipakai untuk keputusan otomatis tanpa peninjauan pengurus.",
      ],
    },
    {
      title: "Siapa yang dapat melihat",
      items: [
        "Anggota: hanya data miliknya sendiri.",
        "Pengurus: sebatas tugasnya (mis. Bendahara untuk simpanan & angsuran, Verifikatur untuk verifikasi pengajuan). Pengawas: hanya-baca untuk pengawasan.",
        "Administrator sistem: mengelola akun & backup, tanpa akses transaksi atau data keuangan anggota.",
        "Pihak luar hanya bila diwajibkan peraturan (mis. pelaporan koperasi, pemeriksaan) atau untuk pemotongan gaji oleh pengelola gaji kantor.",
      ],
    },
    {
      title: "Penyimpanan dan pengamanan",
      items: [
        "Data disimpan di server koperasi di jaringan kantor; akses jaringan memakai HTTPS (terenkripsi).",
        "Password disimpan dalam bentuk hash; akun terkunci otomatis setelah gagal login berulang; setiap aksi tercatat di audit trail.",
        "Backup harian dienkripsi (AES-256) dan diuji pemulihannya secara berkala.",
        "Catatan keuangan dan bukti transaksi disimpan 10 tahun sesuai ketentuan dokumen perusahaan; setelah itu dimusnahkan dengan berita acara. Akun login dinonaktifkan saat keanggotaan berakhir.",
      ],
    },
    {
      title: "Hak Anda sebagai pemilik data (UU 27/2022 Pasal 5 s.d. 13)",
      items: [
        "Melihat dan memperoleh salinan data Anda (menu Portal Anggota / kartu anggota).",
        "Meminta pembetulan data yang keliru melalui Sekretaris.",
        "Meminta pembatasan atau penghapusan data yang tidak lagi diperlukan, sepanjang tidak bertentangan dengan kewajiban pembukuan dan peraturan.",
        "Mengajukan keberatan atau pengaduan bila menurut Anda data diproses tidak sesuai pemberitahuan ini.",
      ],
    },
    {
      title: "Bila terjadi kebocoran data",
      items: [
        "Pengurus akan memberitahukan secara tertulis kepada anggota yang terdampak paling lambat 3 x 24 jam sejak kebocoran diketahui, berisi data yang terdampak, waktu dan cara terjadinya, serta langkah penanganan (UU 27/2022 Pasal 46).",
      ],
    },
  ];
}
