import { Prisma, PrismaClient } from "@prisma/client";
import { logAudit } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { badRequest, forbidden } from "./errors";
import { buildFinancialStatements, REPORT_TYPES, reportingSchedule, reportRange, type ReportType } from "./statements";

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * PELAPORAN ODS MANDIRI (Online Data System Kemenkop).
 * Permenkop UKM 2/2024 Ps 10: laporan keuangan disampaikan lewat sistem pelaporan elektronik; manual hanya pengecualian
 * (tanpa jaringan telekomunikasi, koperasi baru ≤ 2 bulan beroperasi, atau keadaan kahar).
 * Kemenkop belum menerbitkan API/format impor publik, sehingga aplikasi menyiapkan PAKET siap unggah/isi (Excel + JSON berskema)
 * dan mencatat bukti penyampaian. Pemetaan kolom terpusat di buildOdsPackage() agar mudah disesuaikan bila format resmi terbit.
 */

export const ODS_DECIDERS = {
  KEPALA_UNIT_KERJA: "Kepala Unit Kerja (Kepala Kantor)",
  PENGAWAS: "Pengawas Koperasi",
  KETUA: "Ketua Koperasi",
} as const;
export type OdsDecider = keyof typeof ODS_DECIDERS;

export const ODS_PERIODS: ReportType[] = ["TW1", "SEM1", "TW3", "TAHUN"];
/** Tanggal lokal YYYY-MM-DD (bukan UTC, agar 1 Jan WIB tidak menjadi 31 Des). */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const ODS_SCHEMA = "ksp-syariah/ods-paket@1";

const audit = (tx: Prisma.TransactionClient, actor: SessionUser, action: string, entityType: string, entityId: string, details: Record<string, unknown>) =>
  logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action, entityType, entityId, details });

/** Catat keputusan memenuhi kewajiban pelaporan lewat ODS Mandiri. Keputusan aktif sebelumnya otomatis digantikan. */
export async function recordOdsDecision(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; decidedByRole: OdsDecider; decidedByName: string; decisionNo: string; decisionDate: Date; note?: string }
) {
  if (!hasAnyRole(p.actor, ["KETUA", "SEKRETARIS", "PENGAWAS"])) throw forbidden("Keputusan pelaporan dicatat oleh Ketua, Sekretaris, atau Pengawas");
  if (!(p.decidedByRole in ODS_DECIDERS)) throw badRequest("Pemberi keputusan tidak dikenal");
  const name = p.decidedByName.trim();
  const no = p.decisionNo.trim();
  if (name.length < 3) throw badRequest("Nama pejabat yang memutuskan wajib diisi");
  if (no.length < 3) throw badRequest("Nomor surat/notulen keputusan wajib diisi");
  if (Number.isNaN(p.decisionDate.getTime()) || p.decisionDate > new Date()) throw badRequest("Tanggal keputusan tidak valid");
  await tx.odsDecision.updateMany({ where: { isActive: true }, data: { isActive: false } });
  const d = await tx.odsDecision.create({
    data: { decidedByRole: p.decidedByRole, decidedByName: name, decisionNo: no, decisionDate: p.decisionDate, note: p.note?.trim() || null, recordedById: p.actor.id },
  });
  await audit(tx, p.actor, "ODS_DECISION", "OdsDecision", d.id, { decidedByRole: p.decidedByRole, decidedByName: name, decisionNo: no });
  return d;
}

/** Hentikan keputusan aktif (Ketua). Riwayat tetap tersimpan. */
export async function deactivateOdsDecision(tx: Prisma.TransactionClient, p: { actor: SessionUser; reason: string }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Hanya Ketua yang dapat menghentikan keputusan pelaporan");
  if (p.reason.trim().length < 10) throw badRequest("Alasan wajib diisi (min. 10 karakter)");
  const d = await tx.odsDecision.findFirst({ where: { isActive: true } });
  if (!d) throw badRequest("Tidak ada keputusan aktif");
  await tx.odsDecision.update({ where: { id: d.id }, data: { isActive: false } });
  await audit(tx, p.actor, "ODS_DECISION_STOP", "OdsDecision", d.id, { reason: p.reason.trim() });
  return { id: d.id };
}

/** Catat bahwa laporan periode tertentu sudah disampaikan (nomor tanda terima ODS / bukti manual). */
export async function recordOdsSubmission(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; type: ReportType; year: number; submittedAt: Date; receiptNo?: string; channel: "ODS_MANDIRI" | "MANUAL"; note?: string }
) {
  if (!hasAnyRole(p.actor, ["KETUA", "BENDAHARA", "SEKRETARIS"])) throw forbidden("Pencatatan penyampaian oleh Ketua, Bendahara, atau Sekretaris");
  if (!ODS_PERIODS.includes(p.type)) throw badRequest("Jenis laporan tidak dikenal");
  const decision = await tx.odsDecision.findFirst({ where: { isActive: true } });
  if (!decision) throw badRequest("Belum ada keputusan pelaporan ODS yang aktif. Catat dulu keputusan Kepala Unit Kerja/Pengawas/Ketua");
  const { to } = reportRange(p.type, p.year);
  if (Number.isNaN(p.submittedAt.getTime()) || p.submittedAt > new Date()) throw badRequest("Tanggal penyampaian tidak valid");
  if (p.submittedAt < to) throw badRequest("Tanggal penyampaian tidak boleh sebelum akhir periode laporan");
  const receipt = p.receiptNo?.trim() || null;
  const note = p.note?.trim() || null;
  if (p.channel === "ODS_MANDIRI" && !receipt) throw badRequest("Nomor/kode tanda terima dari ODS Mandiri wajib diisi");
  if (p.channel === "MANUAL" && (!note || note.length < 10)) {
    throw badRequest("Penyampaian manual hanya untuk pengecualian Permenkop 2/2024 Ps 10 — tuliskan alasannya (min. 10 karakter)");
  }
  const data = { submittedAt: p.submittedAt, receiptNo: receipt, note, channel: p.channel, decisionId: decision.id, recordedById: p.actor.id };
  const row = await tx.reportSubmission.upsert({
    where: { type_year: { type: p.type, year: p.year } },
    update: data,
    create: { type: p.type, year: p.year, ...data },
  });
  await audit(tx, p.actor, "ODS_SUBMISSION", "ReportSubmission", row.id, { type: p.type, year: p.year, channel: p.channel, receiptNo: receipt });
  return row;
}

/** Hapus catatan penyampaian yang salah input (Ketua, alasan wajib). */
export async function deleteOdsSubmission(tx: Prisma.TransactionClient, p: { actor: SessionUser; type: ReportType; year: number; reason: string }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Hanya Ketua yang dapat menghapus catatan penyampaian");
  if (p.reason.trim().length < 10) throw badRequest("Alasan wajib diisi (min. 10 karakter)");
  const row = await tx.reportSubmission.findUnique({ where: { type_year: { type: p.type, year: p.year } } });
  if (!row) throw badRequest("Catatan penyampaian tidak ditemukan");
  await audit(tx, p.actor, "ODS_SUBMISSION_DELETE", "ReportSubmission", row.id, { type: p.type, year: p.year, receiptNo: row.receiptNo, reason: p.reason.trim() });
  await tx.reportSubmission.delete({ where: { id: row.id } });
  return { type: p.type, year: p.year };
}

/** Status kewajiban pelaporan per tahun (jadwal sesuai KUK + catatan penyampaian). */
export async function odsStatus(db: Db, year: number, now = new Date()) {
  const [kukRow, nikRow, decision, history, subs] = await Promise.all([
    db.cooperativeSetting.findUnique({ where: { key: "kategoriUsahaKoperasi" } }),
    db.cooperativeSetting.findUnique({ where: { key: "nomorIndukKoperasi" } }),
    db.odsDecision.findFirst({ where: { isActive: true }, orderBy: { createdAt: "desc" } }),
    db.odsDecision.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
    db.reportSubmission.findMany({ where: { year } }),
  ]);
  const kuk = Number(kukRow?.value || 1);
  const schedule = reportingSchedule(year, kuk).map((s) => {
    const sub = subs.find((x) => x.type === s.type);
    const due = new Date(s.due);
    const periodEnd = reportRange(s.type as ReportType, year).to;
    const status = sub
      ? sub.submittedAt > due ? "DISAMPAIKAN_TERLAMBAT" : "DISAMPAIKAN"
      : now > due ? "TERLAMBAT" : now > periodEnd ? "SIAP_DISAMPAIKAN" : "PERIODE_BERJALAN";
    return { ...s, status, submission: sub ? { submittedAt: sub.submittedAt, receiptNo: sub.receiptNo, channel: sub.channel, note: sub.note } : null };
  });
  return { year, kuk, nomorIndukKoperasi: nikRow?.value ?? "", decision, history, schedule, deciders: ODS_DECIDERS };
}

/**
 * Paket data pelaporan satu periode: identitas, kelembagaan, ringkasan keuangan, laporan keuangan lengkap, dan daftar kelengkapan.
 * Dipakai untuk ekspor Excel (diisi/diunggah ke ODS Mandiri) dan JSON berskema (integrasi bila Kemenkop membuka API).
 */
export async function buildOdsPackage(db: Db, p: { type: ReportType; year: number; now?: Date }) {
  if (!ODS_PERIODS.includes(p.type)) throw badRequest("Jenis laporan ODS: TW1, SEM1, TW3, atau TAHUN");
  const now = p.now ?? new Date();
  const range = reportRange(p.type, p.year);
  const fs = await buildFinancialStatements(db, { type: p.type, year: p.year });
  const setting = async (k: string) => (await db.cooperativeSetting.findUnique({ where: { key: k } }))?.value ?? "";
  const [nik, address, legal, kuk] = await Promise.all([setting("nomorIndukKoperasi"), setting("coopAddress"), setting("coopLegalNumber"), setting("kategoriUsahaKoperasi")]);

  // Kelembagaan
  const [memberTotal, memberActive, joined, exited, roles, lastShu, lastArrear, decision, locks, recon] = await Promise.all([
    db.member.count({ where: { joinDate: { lte: range.to } } }),
    db.member.count({ where: { joinDate: { lte: range.to }, OR: [{ exitDate: null }, { exitDate: { gt: range.to } }] } }),
    db.member.count({ where: { joinDate: { gte: range.from, lte: range.to } } }),
    db.member.count({ where: { exitDate: { gte: range.from, lte: range.to } } }),
    db.userRole.findMany({ where: { role: { in: ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "PENGAWAS"] }, user: { isActive: true } }, select: { role: true, userId: true } }),
    db.shuDistribution.findFirst({ where: { ratDecisionDate: { not: null } }, orderBy: { ratDecisionDate: "desc" } }),
    db.shuArrearBatch.findFirst({ where: { basisType: "RAT", approvalStatus: "DISETUJUI" }, orderBy: { ratDecisionDate: "desc" } }),
    db.odsDecision.findFirst({ where: { isActive: true } }),
    db.bookLock.findMany({ orderBy: { period: "desc" }, take: 1 }),
    fs.calk.reconciliations,
  ]);
  const pengurus = new Set(roles.filter((r) => r.role !== "PENGAWAS").map((r) => r.userId)).size;
  const pengawas = new Set(roles.filter((r) => r.role === "PENGAWAS").map((r) => r.userId)).size;
  const rat = [lastShu && { no: lastShu.ratDecisionNo, date: lastShu.ratDecisionDate! }, lastArrear && { no: lastArrear.ratDecisionNo, date: lastArrear.ratDecisionDate }]
    .filter(Boolean)
    .sort((a, b) => +b!.date - +a!.date)[0] as { no: string | null; date: Date } | undefined;

  // Ringkasan keuangan (dari laporan posisi keuangan & PHU yang sama)
  const pk = fs.posisiKeuangan;
  const bal = (code: string) =>
    [...pk.asetGroups.flatMap((g) => g.rows), ...pk.liabilities, ...pk.equity].find((x) => x.code === code)?.balance ?? 0;
  const disbursed = await db.loan.aggregate({
    where: { disbursedAt: { gte: range.from, lte: range.to } },
    _sum: { principalAmount: true },
    _count: true,
  });
  const keuangan = {
    totalAset: pk.totalAssets,
    totalLiabilitas: pk.totalLiabilities,
    totalEkuitas: pk.totalEquity,
    modalSendiri: pk.totalEquity,
    modalLuar: pk.totalLiabilities,
    simpananPokok: bal("3101"),
    simpananWajib: bal("3102"),
    simpananSukarela: bal("2101"),
    piutangPinjaman: bal("1201"),
    piutangPembiayaan: bal("1202"),
    volumeUsaha: disbursed._sum.principalAmount ?? 0,
    jumlahPinjamanDisalurkan: disbursed._count,
    pendapatan: fs.phu.totalRevenue,
    pendapatanAnggota: fs.phu.revAnggota,
    pendapatanNonAnggota: fs.phu.revNonAnggota,
    beban: fs.phu.totalExpense,
    shu: fs.phu.shu,
    kasAkhir: fs.arusKas.cashClosing,
    danaKebajikan: fs.danaKebajikan.closing,
  };

  const lockedThrough = locks[0]?.period ?? null;
  const endPeriod = `${range.to.getFullYear()}-${String(range.to.getMonth() + 1).padStart(2, "0")}`;
  const balanced = pk.totalAssets === pk.totalLiabilities + pk.totalEquity;
  const kelengkapan = [
    { item: "Keputusan pelaporan ODS (Kepala Unit Kerja/Pengawas/Ketua) tercatat", ok: !!decision },
    { item: "Nomor Induk Koperasi (NIK) diisi di Pengaturan", ok: !!nik.trim() },
    { item: "Periode laporan sudah berakhir", ok: now > range.to },
    { item: `Pembukuan dikunci s.d. ${endPeriod} (Tutup Buku)`, ok: !!lockedThrough && lockedThrough >= endPeriod },
    { item: "Rekonsiliasi bank akhir periode tanpa selisih", ok: recon.length > 0 && recon.every((x) => x.difference === 0) },
    { item: "Neraca seimbang (aset = liabilitas + ekuitas)", ok: balanced },
    ...(p.type === "TAHUN" ? [{ item: "SHU tahun buku ditetapkan RAT", ok: !!(await db.shuDistribution.findUnique({ where: { year: p.year } })) }] : []),
  ];

  return {
    schema: ODS_SCHEMA,
    generatedAt: now.toISOString(),
    periode: { jenis: p.type, label: REPORT_TYPES[p.type].label, tahun: p.year, dari: ymd(range.from), sampai: ymd(range.to), batasPenyampaian: (()=>{const d=REPORT_TYPES[p.type].due(p.year);return d?ymd(d):null})() },
    identitas: { nama: fs.entity.name, nomorIndukKoperasi: nik, badanHukum: legal, alamat: address, kategoriUsahaKoperasi: Number(kuk || 1), jenisKoperasi: "Simpan Pinjam (pola syariah)", standarAkuntansi: "SAK EP + penyajian syariah (Permenkop UKM 2/2024)" },
    kelembagaan: {
      jumlahAnggota: memberTotal,
      anggotaAktif: memberActive,
      anggotaMasukPeriode: joined,
      anggotaKeluarPeriode: exited,
      jumlahPengurus: pengurus,
      jumlahPengawas: pengawas,
      ratTerakhir: rat ? { nomor: rat.no, tanggal: ymd(rat.date) } : null,
    },
    keuangan,
    keputusanPelaporan: decision ? { oleh: ODS_DECIDERS[decision.decidedByRole as OdsDecider] ?? decision.decidedByRole, nama: decision.decidedByName, nomor: decision.decisionNo, tanggal: ymd(decision.decisionDate) } : null,
    kelengkapan,
    siapDisampaikan: kelengkapan.every((k) => k.ok),
    statements: fs,
  };
}
