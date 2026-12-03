/**
 * Parameter penilaian & target Kinerja Koperasi (aman dipakai di client maupun server).
 *
 * Ambang default = rekomendasi aplikasi yang lazim dipakai untuk KSP/KSPPS skala kecil berbasis potong gaji,
 * merujuk pola aspek penilaian kesehatan usaha simpan pinjam koperasi (permodalan, kualitas aktiva produktif,
 * efisiensi, likuiditas, kemandirian & pertumbuhan, jatidiri). Ini ACUAN INTERNAL, bukan skor resmi;
 * pengurus dapat menyesuaikan sesuai RAT/rencana kerja, dan setiap perubahan tercatat di audit trail.
 */
export type RuleKind = "min" | "max" | "range";
export type Rule = { kind: RuleKind; good: number; fair: number; goodHi?: number; fairHi?: number };
export type ParamDef = {
  key: string;
  label: string;
  unit: "%" | "hari" | "bulan";
  rule: Rule;
  /** batas atas skala grafik bullet */
  scaleMax: number;
  scaleMin?: number;
  why: string;
};

export const PARAM_DEFS: ParamDef[] = [
  { key: "modal", label: "Modal sendiri terhadap total aset", unit: "%", rule: { kind: "min", good: 20, fair: 10 }, scaleMax: 60,
    why: "Modal sendiri ≥ 20% membuat koperasi tidak bergantung pada utang/titipan dan mampu menyerap kerugian pinjaman macet." },
  { key: "npl", label: "Pinjaman bermasalah (> 90 hari)", unit: "%", rule: { kind: "max", good: 5, fair: 10 }, scaleMax: 20,
    why: "Batas 5% adalah ambang umum kredit bermasalah lembaga keuangan; pada potong gaji idealnya mendekati 0%." },
  { key: "cadangan", label: "Cadangan terhadap pinjaman bermasalah", unit: "%", rule: { kind: "min", good: 100, fair: 50 }, scaleMax: 150,
    why: "Cadangan 100% berarti seluruh pinjaman bermasalah sudah ditutup penyisihan, sehingga SHU tidak terkoreksi tiba-tiba." },
  { key: "tagih", label: "Ketertagihan angsuran", unit: "%", rule: { kind: "min", good: 95, fair: 85 }, scaleMax: 100, scaleMin: 50,
    why: "Dengan potong gaji, angsuran tertagih ≥ 95% realistis; di bawah 85% menandakan masalah payroll atau anggota keluar." },
  { key: "efisiensi", label: "Beban terhadap pendapatan", unit: "%", rule: { kind: "max", good: 70, fair: 90 }, scaleMax: 120,
    why: "Beban ≤ 70% pendapatan menyisakan ≥ 30% sebagai SHU; di atas 90% koperasi hampir tidak menghasilkan sisa usaha." },
  { key: "kas", label: "Kas & bank terhadap kewajiban", unit: "%", rule: { kind: "range", good: 10, goodHi: 25, fair: 5, fairHi: 40 }, scaleMax: 60,
    why: "Kas 10–25% cukup untuk penarikan simpanan; terlalu tinggi berarti dana menganggur yang seharusnya disalurkan ke anggota." },
  { key: "ldr", label: "Pinjaman terhadap dana anggota", unit: "%", rule: { kind: "range", good: 75, goodHi: 100, fair: 50, fairHi: 110 }, scaleMax: 130,
    why: "75–100% berarti simpanan anggota tersalurkan optimal tanpa harus meminjam dari luar." },
  { key: "roa", label: "SHU terhadap total aset (disetahunkan)", unit: "%", rule: { kind: "min", good: 5, fair: 2 }, scaleMax: 15,
    why: "Imbal hasil aset ≥ 5% per tahun setara/melampaui bagi hasil deposito syariah, sehingga anggota mendapat manfaat nyata." },
  { key: "roe", label: "SHU terhadap modal sendiri (disetahunkan)", unit: "%", rule: { kind: "min", good: 10, fair: 5 }, scaleMax: 30,
    why: "Imbal hasil modal ≥ 10% menjaga daya tarik simpanan pokok/wajib bagi anggota." },
  { key: "tumbuhAset", label: "Pertumbuhan aset sejak awal tahun", unit: "%", rule: { kind: "min", good: 0, fair: -5 }, scaleMax: 30, scaleMin: -20,
    why: "Aset minimal tidak menyusut; target tumbuh dapat diatur pada Target Tahunan." },
  { key: "tumbuhAnggota", label: "Pertumbuhan bersih anggota", unit: "%", rule: { kind: "min", good: 0, fair: -5 }, scaleMax: 20, scaleMin: -20,
    why: "Anggota masuk minimal sama dengan yang keluar (pensiun/mutasi)." },
  { key: "jatidiri", label: "Pendapatan dari pelayanan anggota", unit: "%", rule: { kind: "min", good: 90, fair: 75 }, scaleMax: 100, scaleMin: 50,
    why: "Jatidiri koperasi: usaha terutama melayani anggota, bukan pihak luar." },
  { key: "partisipasi", label: "Anggota yang memanfaatkan pembiayaan", unit: "%", rule: { kind: "min", good: 30, fair: 15 }, scaleMax: 80,
    why: "Partisipasi ≥ 30% menunjukkan layanan koperasi benar-benar dirasakan anggota." },
  { key: "proses", label: "Waktu pengajuan sampai pencairan", unit: "hari", rule: { kind: "max", good: 3, fair: 7 }, scaleMax: 14,
    why: "Layanan ≤ 3 hari kerja bersaing dengan pinjaman online; > 7 hari mendorong anggota mencari pinjaman lain." },
  { key: "tutupBuku", label: "Keterlambatan tutup buku", unit: "bulan", rule: { kind: "max", good: 0, fair: 1 }, scaleMax: 4,
    why: "Buku bulan lalu sudah dikunci paling lambat bulan berjalan agar laporan dapat diawasi tepat waktu." },
];

export type TargetKey = "shu" | "penyaluran" | "pendapatan" | "anggotaBaru" | "totalAset" | "danaAnggota";
export const TARGET_DEFS: { key: TargetKey; label: string; unit: "Rp" | "orang"; flow: boolean; hint: string }[] = [
  { key: "shu", label: "SHU tahun berjalan", unit: "Rp", flow: true, hint: "Sesuai rencana kerja yang disahkan RAT" },
  { key: "penyaluran", label: "Penyaluran pinjaman & pembiayaan", unit: "Rp", flow: true, hint: "Total pokok yang dicairkan dalam setahun" },
  { key: "pendapatan", label: "Pendapatan usaha", unit: "Rp", flow: true, hint: "Total pendapatan jasa/margin & lain-lain" },
  { key: "anggotaBaru", label: "Anggota baru", unit: "orang", flow: true, hint: "Jumlah anggota yang bergabung dalam setahun" },
  { key: "totalAset", label: "Total aset akhir tahun", unit: "Rp", flow: false, hint: "Posisi neraca 31 Desember" },
  { key: "danaAnggota", label: "Simpanan anggota akhir tahun", unit: "Rp", flow: false, hint: "Simpanan pokok + wajib + sukarela" },
];

export type TargetSet = Partial<Record<TargetKey, number>>;
export type KinerjaParams = { rules: Record<string, Rule>; targets: Record<string, TargetSet> };
export const KINERJA_PARAM_KEY = "kinerjaParameter";

export const defaultRules = (): Record<string, Rule> => Object.fromEntries(PARAM_DEFS.map((d) => [d.key, { ...d.rule }]));

/** Validasi aturan: urutan ambang harus logis untuk jenisnya. Mengembalikan pesan galat atau null. */
export function validateRule(def: ParamDef, r: Rule): string | null {
  const nums = [r.good, r.fair, r.goodHi, r.fairHi].filter((x) => x !== undefined) as number[];
  if (nums.some((x) => !Number.isFinite(x) || Math.abs(x) > 10000)) return `${def.label}: angka tidak valid`;
  if (r.kind !== def.rule.kind) return `${def.label}: jenis ambang tidak boleh diubah`;
  if (r.kind === "min" && !(r.good >= r.fair)) return `${def.label}: batas "baik" harus ≥ batas "cukup"`;
  if (r.kind === "max" && !(r.good <= r.fair)) return `${def.label}: batas "baik" harus ≤ batas "cukup"`;
  if (r.kind === "range") {
    if (r.goodHi === undefined || r.fairHi === undefined) return `${def.label}: rentang belum lengkap`;
    if (!(r.fair <= r.good && r.good <= r.goodHi && r.goodHi <= r.fairHi)) return `${def.label}: urutan harus cukup-bawah ≤ baik-bawah ≤ baik-atas ≤ cukup-atas`;
  }
  return null;
}

/** Gabungkan nilai tersimpan (JSON) dengan default; nilai rusak/tidak valid diabaikan. */
export function mergeParams(raw: unknown): KinerjaParams {
  const rules = defaultRules();
  const targets: Record<string, TargetSet> = {};
  if (raw && typeof raw === "object") {
    const r = raw as { rules?: Record<string, Rule>; targets?: Record<string, TargetSet> };
    for (const d of PARAM_DEFS) {
      const v = r.rules?.[d.key];
      if (v && typeof v === "object" && validateRule(d, { ...v, kind: d.rule.kind }) === null) rules[d.key] = { ...v, kind: d.rule.kind };
    }
    for (const [y, t] of Object.entries(r.targets ?? {})) {
      if (!/^\d{4}$/.test(y) || !t || typeof t !== "object") continue;
      const clean: TargetSet = {};
      for (const td of TARGET_DEFS) {
        const n = Number((t as TargetSet)[td.key]);
        if (Number.isFinite(n) && n > 0) clean[td.key] = Math.round(n);
      }
      if (Object.keys(clean).length) targets[y] = clean;
    }
  }
  return { rules, targets };
}

export type KinerjaStatus = "BAIK" | "CUKUP" | "PERHATIAN" | "NA";
export function gradeRule(v: number | null, r: Rule): KinerjaStatus {
  if (v === null || !Number.isFinite(v)) return "NA";
  if (r.kind === "min") return v >= r.good ? "BAIK" : v >= r.fair ? "CUKUP" : "PERHATIAN";
  if (r.kind === "max") return v <= r.good ? "BAIK" : v <= r.fair ? "CUKUP" : "PERHATIAN";
  if (v >= r.good && v <= (r.goodHi ?? r.good)) return "BAIK";
  return v >= r.fair && v <= (r.fairHi ?? r.fair) ? "CUKUP" : "PERHATIAN";
}

const fmt = (n: number, unit: string) => `${n.toLocaleString("id-ID", { maximumFractionDigits: 1 })}${unit === "%" ? "%" : ` ${unit}`}`;
export function describeRule(r: Rule, unit: string): string {
  if (r.kind === "min") return `≥ ${fmt(r.good, unit)} baik · ≥ ${fmt(r.fair, unit)} cukup`;
  if (r.kind === "max") return `≤ ${fmt(r.good, unit)} baik · ≤ ${fmt(r.fair, unit)} cukup`;
  return `${fmt(r.good, unit)}–${fmt(r.goodHi!, unit)} baik · ${fmt(r.fair, unit)}–${fmt(r.fairHi!, unit)} cukup`;
}
