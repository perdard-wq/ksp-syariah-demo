/** Sub-bagian CALK yang dapat disesuaikan pengurus. GANTI hanya untuk bagian naratif. */
export const CALK_SECTIONS = {
  a: { title: "Umum", narrative: true },
  b: { title: "Dasar penyusunan", narrative: true },
  c: { title: "Kebijakan akuntansi signifikan", narrative: true },
  d: { title: "Kas dan setara kas", narrative: false },
  e: { title: "Piutang pinjaman menurut kolektibilitas", narrative: false },
  f: { title: "Aset tetap", narrative: false },
  g: { title: "Pihak berelasi (pengurus & pengawas)", narrative: false },
  h: { title: "Peristiwa penting", narrative: true },
  i: { title: "Rekonsiliasi bank akhir periode", narrative: false },
  j: { title: "Penjelasan lain", narrative: true },
} as const;
export type CalkSection = keyof typeof CALK_SECTIONS;
export const CALK_SECTION_KEYS = Object.keys(CALK_SECTIONS) as CalkSection[];

export interface CalkNoteView {
  mode: "GANTI" | "TAMBAH";
  text: string;
  reason: string;
  scope: "PERIODE" | "SEMUA";
  updatedByName: string | null;
  updatedAt: string;
}

/** Kunci periode laporan; sama untuk tampilan layar, ekspor Excel, dan penyimpanan catatan. */
export function calkPeriodKey(p: { type: string; year: number; month?: number; from?: string; to?: string }) {
  if (p.type === "BULAN") return `BULAN-${p.year}-${String(p.month ?? 1).padStart(2, "0")}`;
  if (p.type === "TANGGAL") return `TANGGAL-${p.from ?? ""}_${p.to ?? ""}`;
  return `${p.type}-${p.year}`;
}

/** Bagian j dan bagian non-naratif hanya boleh TAMBAH; bagian naratif boleh GANTI. */
export function allowedMode(section: CalkSection, mode: string) {
  if (mode === "TAMBAH") return true;
  return mode === "GANTI" && CALK_SECTIONS[section].narrative;
}
