import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import {
  buildOdsPackage,
  deactivateOdsDecision,
  deleteOdsSubmission,
  ODS_PERIODS,
  odsStatus,
  recordOdsDecision,
  recordOdsSubmission,
} from "@/lib/services/ods";
import { appendStatementSheets } from "@/lib/services/statementsXlsx";
import type { ReportType } from "@/lib/services/statements";

export const dynamic = "force-dynamic";

const VIEW = ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS"] as const;

/**
 * GET /api/ods?year=2026                         → status kewajiban pelaporan + keputusan
 * GET /api/ods?package=TW1&year=2026[&format=xlsx|json] → paket pelaporan ODS Mandiri
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, [...VIEW])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year") ?? new Date().getFullYear());
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "Tahun tidak valid" }, { status: 400 });
  const pkgType = sp.get("package") as ReportType | null;

  try {
    if (!pkgType) return NextResponse.json(await odsStatus(prisma, year));
    if (!ODS_PERIODS.includes(pkgType)) return NextResponse.json({ error: "Jenis paket tidak valid" }, { status: 400 });
    const pkg = await buildOdsPackage(prisma, { type: pkgType, year });
    const format = sp.get("format");
    const base = `Paket_ODS_${pkgType}_${year}`;

    if (format === "json") {
      const { statements, ...rest } = pkg;
      const body = JSON.stringify({ ...rest, laporanKeuangan: { posisiKeuangan: statements.posisiKeuangan, phu: statements.phu, perubahanEkuitas: statements.perubahanEkuitas, arusKas: statements.arusKas, danaKebajikan: statements.danaKebajikan } }, null, 2);
      return new NextResponse(body, { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${base}.json"` } });
    }
    if (format === "xlsx") {
      const wb = XLSX.utils.book_new();
      const kv = (title: string, rows: [string, string | number][]) => XLSX.utils.aoa_to_sheet([[pkg.identitas.nama], [title], [`Periode: ${pkg.periode.label} ${pkg.periode.tahun} (${pkg.periode.dari} s.d. ${pkg.periode.sampai})`], [], ["Isian", "Nilai"], ...rows]);
      const i = pkg.identitas, k = pkg.kelembagaan, f = pkg.keuangan;
      XLSX.utils.book_append_sheet(wb, kv("DATA IDENTITAS KOPERASI", [
        ["Nama koperasi", i.nama], ["Nomor Induk Koperasi (NIK)", i.nomorIndukKoperasi || "(belum diisi)"], ["Badan hukum", i.badanHukum], ["Alamat", i.alamat],
        ["Jenis koperasi", i.jenisKoperasi], ["Kategori Usaha Koperasi (KUK)", i.kategoriUsahaKoperasi], ["Standar akuntansi", i.standarAkuntansi],
        ["Batas penyampaian", pkg.periode.batasPenyampaian ?? "-"],
      ]), "Identitas");
      XLSX.utils.book_append_sheet(wb, kv("DATA KELEMBAGAAN", [
        ["Jumlah anggota (akhir periode)", k.jumlahAnggota], ["Anggota aktif", k.anggotaAktif], ["Anggota masuk selama periode", k.anggotaMasukPeriode], ["Anggota keluar selama periode", k.anggotaKeluarPeriode],
        ["Jumlah pengurus", k.jumlahPengurus], ["Jumlah pengawas", k.jumlahPengawas],
        ["RAT terakhir — nomor", k.ratTerakhir?.nomor ?? "-"], ["RAT terakhir — tanggal", k.ratTerakhir?.tanggal ?? "-"],
      ]), "Kelembagaan");
      XLSX.utils.book_append_sheet(wb, kv("RINGKASAN KEUANGAN", [
        ["Total aset", f.totalAset], ["Total liabilitas (modal luar)", f.totalLiabilitas], ["Total ekuitas (modal sendiri)", f.totalEkuitas],
        ["Simpanan pokok", f.simpananPokok], ["Simpanan wajib", f.simpananWajib], ["Simpanan sukarela", f.simpananSukarela],
        ["Piutang pinjaman", f.piutangPinjaman], ["Piutang pembiayaan", f.piutangPembiayaan],
        ["Volume usaha (pinjaman & pembiayaan disalurkan)", f.volumeUsaha], ["Jumlah pinjaman/pembiayaan disalurkan", f.jumlahPinjamanDisalurkan],
        ["Pendapatan", f.pendapatan], ["   dari partisipasi anggota", f.pendapatanAnggota], ["   dari non-anggota", f.pendapatanNonAnggota], ["Beban", f.beban],
        ["Sisa Hasil Usaha (SHU)", f.shu], ["Kas & setara kas akhir", f.kasAkhir], ["Saldo dana kebajikan", f.danaKebajikan],
      ]), "Ringkasan_Keuangan");
      appendStatementSheets(wb, pkg.statements);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
        ["DAFTAR KELENGKAPAN SEBELUM DIUNGGAH KE ODS MANDIRI"], [],
        ["Butir", "Status"], ...pkg.kelengkapan.map((x) => [x.item, x.ok ? "Lengkap" : "BELUM"]), [],
        ["Keputusan pelaporan", pkg.keputusanPelaporan ? `${pkg.keputusanPelaporan.oleh} — ${pkg.keputusanPelaporan.nama}, No. ${pkg.keputusanPelaporan.nomor} (${pkg.keputusanPelaporan.tanggal})` : "Belum ada"],
        [], ["Catatan: format isian mengikuti pos laporan Permenkop UKM 2/2024. Bila formulir ODS Mandiri meminta urutan/istilah berbeda, salin nilainya per pos."],
        [`Dibuat aplikasi ${pkg.generatedAt.slice(0, 10)} • skema ${pkg.schema}`],
      ]), "Kelengkapan");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      return new NextResponse(buffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${base}.xlsx"` } });
    }
    const { statements: _omit, ...preview } = pkg;
    void _omit;
    return NextResponse.json(preview);
  } catch (err) {
    return errorResponse(err, "Gagal menyiapkan paket ODS");
  }
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("decide"),
    decidedByRole: z.enum(["KEPALA_UNIT_KERJA", "PENGAWAS", "KETUA"]),
    decidedByName: z.string().min(3).max(150),
    decisionNo: z.string().min(3).max(100),
    decisionDate: dateStr,
    note: z.string().max(300).optional(),
  }),
  z.object({ action: z.literal("stop"), reason: z.string().min(10).max(300) }),
  z.object({
    action: z.literal("submit"),
    type: z.enum(["TW1", "SEM1", "TW3", "TAHUN"]),
    year: z.number().int().min(2000).max(2100),
    submittedAt: dateStr,
    channel: z.enum(["ODS_MANDIRI", "MANUAL"]),
    receiptNo: z.string().max(100).optional(),
    note: z.string().max(300).optional(),
  }),
  z.object({ action: z.literal("deleteSubmission"), type: z.enum(["TW1", "SEM1", "TW3", "TAHUN"]), year: z.number().int(), reason: z.string().min(10).max(300) }),
]);

/** POST /api/ods — decide | stop | submit | deleteSubmission. Peran dicek di service. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["KETUA", "SEKRETARIS", "PENGAWAS", "BENDAHARA"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: `Data tidak valid (${parsed.error.issues[0]?.path.join(".") ?? ""})` }, { status: 400 });
  const d = parsed.data;
  const day = (s: string) => new Date(`${s}T12:00:00`);
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (d.action === "decide") return recordOdsDecision(tx, { actor: user!, decidedByRole: d.decidedByRole, decidedByName: d.decidedByName, decisionNo: d.decisionNo, decisionDate: day(d.decisionDate), note: d.note });
      if (d.action === "stop") return deactivateOdsDecision(tx, { actor: user!, reason: d.reason });
      if (d.action === "submit") return recordOdsSubmission(tx, { actor: user!, type: d.type, year: d.year, submittedAt: day(d.submittedAt), channel: d.channel, receiptNo: d.receiptNo, note: d.note });
      return deleteOdsSubmission(tx, { actor: user!, type: d.type, year: d.year, reason: d.reason });
    }, LONG_TX);
    return NextResponse.json({ result });
  } catch (err) {
    return errorResponse(err, "Gagal memproses pelaporan ODS");
  }
}
