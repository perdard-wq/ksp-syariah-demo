import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import { cancelShu, computeShu, finalizeShu, payShu } from "@/lib/services/shu";

/** GET /api/reports/shu?year=2026[&format=xlsx] — simulasi / hasil penetapan SHU per anggota. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const report = await computeShu(prisma, year);

  if (req.nextUrl.searchParams.get("format") === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        ...report.revenues.map((r) => ({ Pos: "Pendapatan", Kode: r.code, Akun: r.name, Jumlah: r.amount })),
        ...report.expenses.map((e) => ({ Pos: "Beban", Kode: e.code, Akun: e.name, Jumlah: -e.amount })),
        { Pos: "SHU Bersih", Kode: "", Akun: `SHU Bersih ${year} (${report.status})`, Jumlah: report.netShu },
      ]),
      "Perhitungan_SHU"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.allocations.map((a) => ({ "Pos Alokasi": a.label, "Persen (%)": a.percent, "Akun Tujuan": a.accountCode, Jumlah: a.amount }))
      ),
      "Alokasi_SHU"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        report.distribution.map((d) => ({
          "No Anggota": d.memberNumber,
          Nama: d.fullName,
          "Dasar Simpanan": d.savingBase,
          "Dasar Partisipasi Pembiayaan": d.financingBase,
          "Jasa Simpanan": d.savingServiceShare,
          "Jasa Pinjaman": d.loanServiceShare,
          "Total SHU Anggota": d.totalShare,
        }))
      ),
      "Distribusi_Anggota"
    );
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="SHU_${year}_${report.status}.xlsx"`,
      },
    });
  }

  return NextResponse.json(report);
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), year: z.number().int().min(2000).max(2100), reason: z.string().min(10).max(300) }),
  z.object({
    action: z.literal("finalize"),
    year: z.number().int().min(2000).max(2100),
    ratDecisionNo: z.string().max(100),
    ratDecisionDate: z.string().min(8),
  }),
  z.object({
    action: z.literal("pay"),
    year: z.number().int().min(2000).max(2100),
    method: z.enum(["SUKARELA", "KAS"]),
    referenceNo: z.string().max(100).optional(),
    cashAccountCode: z.string().max(10).optional(),
  }),
]);

/**
 * POST /api/reports/shu
 * - { action:"finalize", year, ratDecisionNo, ratDecisionDate } — tetapkan & bukukan SHU (Ketua/Bendahara) berdasarkan keputusan RAT.
 * - { action:"pay", year, method, referenceNo? } — bayarkan SHU anggota (Bendahara).
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["KETUA", "BENDAHARA"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = actionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  const d = parsed.data;
  if (d.action === "pay" ? !hasAnyRole(user, ["BENDAHARA"]) : !hasAnyRole(user, ["KETUA", "BENDAHARA"])) {
    return NextResponse.json({ error: d.action === "pay" ? "Hanya Bendahara yang dapat membayarkan SHU" : "Hanya Ketua/Bendahara yang dapat menetapkan SHU" }, { status: 403 });
  }

  try {
    if (d.action === "cancel") {
      // Peran Ketua diperiksa di service (cancelShu)
      const res = await prisma.$transaction((tx) => cancelShu(tx, { actor: user!, year: d.year, reason: d.reason }), LONG_TX);
      return NextResponse.json({ ...(await computeShu(prisma, d.year)), cancelResult: res });
    }
    if (d.action === "pay") {
      const res = await prisma.$transaction((tx) => payShu(tx, { actor: user!, year: d.year, method: d.method, referenceNo: d.referenceNo, cashAccountCode: d.cashAccountCode }), LONG_TX);
      return NextResponse.json({ ...(await computeShu(prisma, d.year)), payResult: res });
    }
    await prisma.$transaction(
      (tx) => finalizeShu(tx, { actor: user!, year: d.year, ratDecisionNo: d.ratDecisionNo, ratDecisionDate: new Date(d.ratDecisionDate) }),
      LONG_TX
    );
    return NextResponse.json(await computeShu(prisma, d.year));
  } catch (err) {
    return errorResponse(err, "Gagal menetapkan SHU");
  }
}
