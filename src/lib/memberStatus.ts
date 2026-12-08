/**
 * Status keanggotaan yang informatif (aman untuk client & server).
 *
 * Status teknis di DB tetap: ACTIVE | LEAVE (cuti, tidak dipotong gaji) | INACTIVE (sudah keluar).
 * Tampilan diturunkan dari status + alasan keluar + akhir masa kerja (contractEndDate) & rencana keluar,
 * sehingga pengurus langsung tahu: aktif, cuti, akan pensiun/mutasi, pensiun, mutasi, atau keluar karena apa.
 */

export const EXIT_REASON_INFO = {
  PENSIUN: { label: "Pensiun", long: "Pensiun / purnabakti", group: "PENSIUN", noteRequired: false, hint: "Mencapai batas usia pensiun atau pensiun dini" },
  PINDAH: { label: "Mutasi", long: "Mutasi / pindah tugas ke unit kerja lain", group: "MUTASI", noteRequired: false, hint: "Isi unit tujuan pada keterangan bila diketahui" },
  MENGUNDURKAN_DIRI: { label: "Mengundurkan diri", long: "Mengundurkan diri dari keanggotaan koperasi", group: "KELUAR", noteRequired: false, hint: "Masih pegawai, tetapi berhenti menjadi anggota (sesuai AD/ART)" },
  KONTRAK_BERAKHIR: { label: "Kontrak berakhir", long: "Kontrak kerja berakhir / tidak diperpanjang", group: "KELUAR", noteRequired: false, hint: "Untuk PPNPN/outsourcing" },
  MENINGGAL: { label: "Meninggal dunia", long: "Meninggal dunia", group: "KELUAR", noteRequired: true, hint: "Simpanan dibayarkan kepada ahli waris; tulis nama ahli waris pada keterangan" },
  DIBERHENTIKAN: { label: "Diberhentikan", long: "Diberhentikan dari keanggotaan (keputusan pengurus/RAT sesuai AD/ART)", group: "KELUAR", noteRequired: true, hint: "Tulis nomor/tanggal keputusan pada keterangan" },
  LAINNYA: { label: "Keluar", long: "Alasan lain", group: "KELUAR", noteRequired: true, hint: "Keterangan wajib diisi" },
} as const;
export type ExitReason = keyof typeof EXIT_REASON_INFO;
export const EXIT_REASON_KEYS = Object.keys(EXIT_REASON_INFO) as ExitReason[];

/** Rencana yang dapat dicatat bersama tanggal akhir masa kerja. */
export const PLANNED_EXIT_REASONS: ExitReason[] = ["PENSIUN", "PINDAH", "KONTRAK_BERAKHIR", "MENGUNDURKAN_DIRI", "LAINNYA"];
export const PLANNED_LABEL: Record<string, string> = {
  PENSIUN: "Akan pensiun",
  PINDAH: "Akan mutasi",
  KONTRAK_BERAKHIR: "Kontrak akan berakhir",
  MENGUNDURKAN_DIRI: "Akan mengundurkan diri",
  LAINNYA: "Akan keluar",
};

const PLAN_NOUN: Record<string, string> = {
  PENSIUN: "pensiun",
  PINDAH: "rencana mutasi",
  KONTRAK_BERAKHIR: "kontrak s.d.",
  MENGUNDURKAN_DIRI: "rencana berhenti",
  LAINNYA: "masa kerja s.d.",
};

/** Kelompok untuk filter & rekap. */
export type StatusGroup = "AKTIF" | "AKAN_KELUAR" | "CUTI" | "PENSIUN" | "MUTASI" | "KELUAR";
export const STATUS_GROUPS: { key: StatusGroup; label: string }[] = [
  { key: "AKTIF", label: "Aktif" },
  { key: "AKAN_KELUAR", label: "Akan keluar ≤ 6 bln" },
  { key: "CUTI", label: "Cuti" },
  { key: "PENSIUN", label: "Pensiun" },
  { key: "MUTASI", label: "Mutasi" },
  { key: "KELUAR", label: "Keluar lainnya" },
];
/** Akhir masa kerja dalam jangka ini ditandai "akan keluar". */
export const UPCOMING_EXIT_DAYS = 183;

export type StatusTone = "good" | "info" | "warn" | "serious" | "muted";
export interface MemberStatusInfo {
  group: StatusGroup;
  /** true untuk AKTIF/AKAN_KELUAR/CUTI */
  isMember: boolean;
  label: string;
  detail: string | null;
  tone: StatusTone;
  icon: "active" | "leave" | "upcoming" | "overdue" | "pension" | "transfer" | "exit" | "deceased";
}

type MemberLike = {
  status: string;
  exitReason?: string | null;
  exitDate?: string | Date | null;
  exitNote?: string | null;
  contractEndDate?: string | Date | null;
  plannedExitReason?: string | null;
  employmentType?: string | null;
};

const DAY = 86400000;
const fmt = (d: Date) => d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const toDate = (d: string | Date | null | undefined) => (d ? new Date(d) : null);

/** Rencana keluar default bila belum dipilih: outsourcing → kontrak berakhir, lainnya → pensiun. */
export function plannedReasonOf(m: MemberLike): string | null {
  if (!m.contractEndDate) return null;
  return m.plannedExitReason || (m.employmentType === "OUTSOURCING" || m.employmentType === "PPNPN" ? "KONTRAK_BERAKHIR" : "PENSIUN");
}

function countdown(days: number) {
  if (days <= 0) return "hari ini";
  if (days < 45) return `${days} hari lagi`;
  return `± ${Math.round(days / 30.4)} bulan lagi`;
}

export function memberStatusInfo(m: MemberLike, now = new Date()): MemberStatusInfo {
  if (m.status === "INACTIVE") {
    const r = (m.exitReason && m.exitReason in EXIT_REASON_INFO ? m.exitReason : "LAINNYA") as ExitReason;
    const info = EXIT_REASON_INFO[r];
    const exitDate = toDate(m.exitDate);
    const detail = [exitDate ? `sejak ${fmt(exitDate)}` : null, m.exitNote?.trim() || null].filter(Boolean).join(" · ") || null;
    return {
      group: info.group as StatusGroup,
      isMember: false,
      label: info.label,
      detail,
      tone: "muted",
      icon: r === "PENSIUN" ? "pension" : r === "PINDAH" ? "transfer" : r === "MENINGGAL" ? "deceased" : "exit",
    };
  }
  if (m.status === "LEAVE") {
    return { group: "CUTI", isMember: true, label: "Cuti", detail: "tidak dipotong gaji sementara", tone: "info", icon: "leave" };
  }
  const end = toDate(m.contractEndDate);
  if (end) {
    const days = Math.ceil((end.getTime() - now.getTime()) / DAY);
    const reason = plannedReasonOf(m) ?? "LAINNYA";
    const what = PLAN_NOUN[reason] ?? "masa kerja berakhir";
    if (days < 0) {
      return { group: "AKAN_KELUAR", isMember: true, label: "Lewat akhir masa kerja", detail: `${what} ${fmt(end)} — segera proses anggota keluar`, tone: "serious", icon: "overdue" };
    }
    if (days <= UPCOMING_EXIT_DAYS) {
      return { group: "AKAN_KELUAR", isMember: true, label: PLANNED_LABEL[reason] ?? "Akan keluar", detail: `${fmt(end)} · ${countdown(days)}`, tone: "warn", icon: "upcoming" };
    }
    return { group: "AKTIF", isMember: true, label: "Aktif", detail: `${what} ${fmt(end)}`, tone: "good", icon: "active" };
  }
  return { group: "AKTIF", isMember: true, label: "Aktif", detail: null, tone: "good", icon: "active" };
}

/** Rekap status untuk CALK, ringkasan pengawasan, dan kinerja. */
export function summarizeMemberStatuses(members: MemberLike[], now = new Date()) {
  const groups: Record<StatusGroup, number> = { AKTIF: 0, AKAN_KELUAR: 0, CUTI: 0, PENSIUN: 0, MUTASI: 0, KELUAR: 0 };
  const exitBy: Record<string, number> = {};
  let overdue = 0;
  for (const m of members) {
    const s = memberStatusInfo(m, now);
    groups[s.group]++;
    if (s.icon === "overdue") overdue++;
    if (!s.isMember) exitBy[s.label] = (exitBy[s.label] ?? 0) + 1;
  }
  const exited = groups.PENSIUN + groups.MUTASI + groups.KELUAR;
  const exitText = Object.entries(exitBy).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l.toLowerCase()} ${n}`).join(", ");
  const text = [
    `aktif ${groups.AKTIF + groups.AKAN_KELUAR}${groups.AKAN_KELUAR ? ` (${groups.AKAN_KELUAR} akan berakhir masa kerjanya dalam 6 bulan)` : ""}`,
    groups.CUTI ? `cuti ${groups.CUTI}` : "",
    exited ? `telah keluar ${exited} (${exitText})` : "",
  ].filter(Boolean).join("; ");
  return { groups, exitBy, exited, overdue, text };
}
