import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "ADMIN"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const period = req.nextUrl.searchParams.get("period");
  if (!period) {
    return NextResponse.json({ error: "Parameter period wajib diisi" }, { status: 400 });
  }

  const batch = await prisma.payrollBatch.findUnique({
    where: { period },
    include: {
      items: {
        include: { member: true },
        orderBy: { member: { memberNumber: "asc" } },
      },
    },
  });

  if (!batch) {
    return NextResponse.json({ error: "Batch payroll belum dibuat" }, { status: 404 });
  }

  const rows = batch.items.map((item, idx) => ({
    No: idx + 1,
    "No Anggota": item.member.memberNumber,
    "NIP / NIK": item.member.employeeId,
    "Nama Anggota": item.member.fullName,
    "Unit Kerja": item.member.department,
    "Jenis Pegawai": item.member.employmentType,
    "Simpanan Wajib (Rp)": item.mandatorySavingAmount,
    "Simpanan Sukarela (Rp)": item.voluntarySavingAmount,
    "Cicilan Pinjaman (Rp)": item.cashLoanAmount,
    "Cicilan Pembiayaan (Rp)": item.goodsLoanAmount,
    "Jasa Pembiayaan (Rp)": item.adminFeeAmount,
    "Total Tagihan (Rp)": item.totalAmount,
    "Potongan Aktual (Rp)": item.actualDeductedAmount,
    Status: item.status,
    Catatan: item.note || "",
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Payroll_${period}`);
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Rekap_Payroll_${period}.xlsx"`,
    },
  });
}
