import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { buildFinancialStatements, REPORT_TYPES, reportingSchedule, type ReportType } from "@/lib/services/statements";
import { appendStatementSheets } from "@/lib/services/statementsXlsx";

export const dynamic = "force-dynamic";

/**
 * GET /api/reports/financial?type=BULAN|TW1|SEM1|TW3|TAHUN&year=2026[&month=11][&format=xlsx]
 * Laporan keuangan lengkap (Permenkop UKM 2/2024, SAK EP + penyajian syariah).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS", "VERIFIKATUR"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const type = (sp.get("type") ?? "BULAN") as ReportType;
  const year = Number(sp.get("year") ?? new Date().getFullYear());
  const month = Number(sp.get("month") ?? new Date().getMonth() + 1);
  const from = sp.get("from") ?? undefined;
  const to = sp.get("to") ?? undefined;
  const dateOk = (s?: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!(type in REPORT_TYPES) || !Number.isInteger(year) || year < 2000 || year > 2100 || month < 1 || month > 12 || !dateOk(from) || !dateOk(to)) {
    return NextResponse.json({ error: "Parameter laporan tidak valid" }, { status: 400 });
  }
  if (type === "TANGGAL" && from && to && from > to) {
    return NextResponse.json({ error: "Tanggal awal tidak boleh setelah tanggal cut-off" }, { status: 400 });
  }

  try {
    const r = await buildFinancialStatements(prisma, { type, year, month, from, to });
    if (sp.get("format") !== "xlsx") {
      const kuk = r.calk.general.kuk;
      return NextResponse.json({ ...r, schedule: reportingSchedule(year, kuk) });
    }

    const wb = XLSX.utils.book_new();
    appendStatementSheets(wb, r);
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const fname = type === "TANGGAL"
      ? `Laporan_Keuangan_cutoff_${to ?? new Date().toISOString().slice(0, 10)}.xlsx`
      : `Laporan_Keuangan_${type}_${year}${type === "BULAN" ? `-${String(month).padStart(2, "0")}` : ""}.xlsx`;
    return new NextResponse(buffer, {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${fname}"` },
    });
  } catch (err) {
    return errorResponse(err, "Gagal menyusun laporan keuangan");
  }
}
