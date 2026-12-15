/**
 * Daftar nama bank untuk pilihan rekening koperasi. Bank BUMN didahulukan.
 * `syariah` = bagi hasil diakui sebagai pendapatan; bank konvensional = bunga masuk dana non-halal.
 * Nomor rekening sengaja tidak disediakan: diisi Bendahara dari buku tabungan/rekening koran.
 */
export interface BankOption {
  name: string;
  group: "BUMN" | "SYARIAH" | "LAIN";
  syariah: boolean;
}

export const BANK_OPTIONS: BankOption[] = [
  { name: "Bank Rakyat Indonesia (BRI)", group: "BUMN", syariah: false },
  { name: "Bank Mandiri", group: "BUMN", syariah: false },
  { name: "Bank Negara Indonesia (BNI)", group: "BUMN", syariah: false },
  { name: "Bank Tabungan Negara (BTN)", group: "BUMN", syariah: false },
  { name: "Bank Syariah Indonesia (BSI)", group: "SYARIAH", syariah: true },
  { name: "BTN Syariah", group: "SYARIAH", syariah: true },
  { name: "Bank Muamalat Indonesia", group: "SYARIAH", syariah: true },
  { name: "Bank Pembangunan Daerah (BPD) Syariah", group: "SYARIAH", syariah: true },
  { name: "Bank Pembangunan Daerah (BPD)", group: "LAIN", syariah: false },
  { name: "Bank Central Asia (BCA)", group: "LAIN", syariah: false },
];

export const BANK_GROUP_LABEL: Record<BankOption["group"], string> = {
  BUMN: "Bank BUMN",
  SYARIAH: "Bank syariah",
  LAIN: "Bank lain",
};

export const findBank = (name: string | null | undefined) => BANK_OPTIONS.find((b) => b.name === name);

/** Rekening contoh untuk data demo: bank BUMN, nomor rekening kosong. */
export const DEMO_BANK_ACCOUNTS = [
  { code: "1102", label: "Rekening Penerimaan Potongan Gaji", bankName: "Bank Rakyat Indonesia (BRI)", isSyariah: false },
  { code: "1103", label: "Rekening Pencairan Pinjaman", bankName: "Bank Mandiri", isSyariah: false },
  { code: "1104", label: "Rekening Cadangan", bankName: "Bank Negara Indonesia (BNI)", isSyariah: false },
] as const;
export const DEMO_MAIN_BANK = "Bank Syariah Indonesia (BSI)";
