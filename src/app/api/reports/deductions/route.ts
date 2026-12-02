import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { getSettingsMap } from "@/lib/settings";
import { batchInclude, computeDeductionRows } from "@/lib/services/payroll";

interface Row {
  group: string;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  employmentType: string;
  positionName: string;
  wajib: number;
  sukarela: number;
  cicilanPribadi: number;
  cicilanBarang: number;
  adminBarang: number;
  total: number;
  actual: number | null;
  status: string | null;
  note: string | null;
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/**
 * GET /api/reports/deductions?period=YYYY-MM[&format=xlsx]
 * Daftar perhitungan potongan gaji seluruh pegawai untuk dikirim ke bagian penggajian.
 * Jika batch payroll periode itu sudah dibuat, angka diambil dari batch (DRAFT/POSTED); jika belum, dihitung sebagai PRATINJAU.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const now = new Date();
  const param = req.nextUrl.searchParams.get("period");
  const period = param && /^\d{4}-\d{2}$/.test(param) ? param : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const batch = await prisma.payrollBatch.findUnique({ where: { period }, include: batchInclude });
  let source: "PRATINJAU" | "DRAFT" | "POSTED";
  let rows: Row[];
  if (batch) {
    source = batch.status === "POSTED" ? "POSTED" : "DRAFT";
    rows = batch.items.map((i) => ({
      group: i.member.payrollGroup ?? "LAINNYA",
      memberNumber: i.member.memberNumber,
      employeeId: i.member.employeeId,
      fullName: i.member.fullName,
      department: i.member.department,
      employmentType: i.member.employmentType,
      positionName: i.member.position?.name ?? "-",
      wajib: i.mandatorySavingAmount,
      sukarela: i.voluntarySavingAmount,
      cicilanPribadi: i.cashLoanAmount,
      cicilanBarang: i.goodsLoanAmount,
      adminBarang: i.adminFeeAmount,
      total: i.totalAmount,
      actual: i.actualDeductedAmount,
      status: i.status,
      note: i.note,
    }));
  } else {
    source = "PRATINJAU";
    rows = (await computeDeductionRows(prisma, period)).map((r) => ({
      group: r.member.payrollGroup ?? "LAINNYA",
      memberNumber: r.member.memberNumber,
      employeeId: r.member.employeeId,
      fullName: r.member.fullName,
      department: r.member.department,
      employmentType: r.member.employmentType,
      positionName: r.member.position?.name ?? "-",
      wajib: r.mandatorySavingAmount,
      sukarela: r.voluntarySavingAmount,
      cicilanPribadi: r.cashLoanAmount,
      cicilanBarang: r.goodsLoanAmount,
      adminBarang: r.adminFeeAmount,
      total: r.totalAmount,
      actual: null,
      status: null,
      note: null,
    }));
  }

  // Urut per kanal pembayaran (seperti format Excel penggajian), lalu No Anggota
  const GROUP_ORDER = ["BSI", "BRI", "MANDIRI", "OUTSOURCING", "TRANSFER", "LAINNYA"];
  rows.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.memberNumber.localeCompare(b.memberNumber));
  const sum = (k: keyof Row) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const totals = {
    wajib: sum("wajib"),
    sukarela: sum("sukarela"),
    cicilanPribadi: sum("cicilanPribadi"),
    cicilanBarang: sum("cicilanBarang"),
    adminBarang: sum("adminBarang"),
    total: sum("total"),
  };

  if (req.nextUrl.searchParams.get("format") === "xlsx") {
    const settings = await getSettingsMap();
    const [y, m] = period.split("-").map(Number);
    const header = [
      [settings.coopName || "KSP Syariah Unit Kerja"],
      [`DAFTAR POTONGAN GAJI KOPERASI — ${MONTHS[m - 1].toUpperCase()} ${y}`],
      [`Status: ${source === "PRATINJAU" ? "Pratinjau (batch belum dibuat)" : source}  •  Dicetak ${now.toLocaleString("id-ID")}`],
      [],
      ["No", "No Anggota", "NIP", "Nama", "Unit Kerja", "Jenis Pegawai", "Jabatan", "Simpanan Wajib", "Simpanan Sukarela", "Cicilan Pinjaman", "Cicilan Pembiayaan", "Jasa Pembiayaan", "TOTAL POTONGAN"],
    ];
    const body: (string | number)[][] = [];
    for (const g of GROUP_ORDER) {
      const gr = rows.filter((r) => r.group === g);
      if (!gr.length) continue;
      body.push([g]);
      gr.forEach((r, i) => body.push([i + 1, r.memberNumber, r.employeeId, r.fullName, r.department, r.employmentType, r.positionName, r.wajib, r.sukarela, r.cicilanPribadi, r.cicilanBarang, r.adminBarang, r.total]));
      const s = (k: keyof Row) => gr.reduce((t, r) => t + (Number(r[k]) || 0), 0);
      body.push(["", "", "", `JUMLAH ${g}`, "", "", "", s("wajib"), s("sukarela"), s("cicilanPribadi"), s("cicilanBarang"), s("adminBarang"), s("total")], []);
    }
    const foot = [["", "", "", "TOTAL", "", "", "", totals.wajib, totals.sukarela, totals.cicilanPribadi, totals.cicilanBarang, totals.adminBarang, totals.total]];
    const ws = XLSX.utils.aoa_to_sheet([...header, ...body, ...foot, [], ["", "", "", "Bendahara,", "", "", "", "", "", "", "Mengetahui, Ketua"], [], [], ["", "", "", "(.........................)", "", "", "", "", "", "", "(.........................)"]]);
    ws["!cols"] = [{ wch: 4 }, { wch: 11 }, { wch: 14 }, { wch: 28 }, { wch: 18 }, { wch: 13 }, { wch: 24 }, ...Array(6).fill({ wch: 16 })];
    ws["!merges"] = [0, 1, 2].map((r) => ({ s: { r, c: 0 }, e: { r, c: 12 } }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Potongan_${period}`);
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Daftar_Potongan_Gaji_${period}.xlsx"`,
      },
    });
  }

  return NextResponse.json({ period, source, rows, totals });
}
