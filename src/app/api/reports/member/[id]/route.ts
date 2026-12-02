import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";

/** GET /api/reports/member/:id[?format=xlsx] — kartu anggota / e-Statement. */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const isOfficer = hasAnyRole(user, ["BENDAHARA", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "PENGAWAS"]);
  if (!isOfficer && user.memberId !== id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const member = await prisma.member.findUnique({
    where: { id },
    include: {
      position: true,
      savingAccounts: {
        include: { transactions: { orderBy: { occurredAt: "asc" } } },
      },
      loans: {
        include: { installments: { orderBy: { installmentNo: "asc" } } },
        orderBy: { appliedAt: "desc" },
      },
      payrollItems: {
        include: { batch: true },
        orderBy: { batch: { period: "desc" } },
      },
    },
  });

  if (!member) {
    return NextResponse.json({ error: "Anggota tidak ditemukan" }, { status: 404 });
  }

  const card = req.nextUrl.searchParams.get("card");
  if (req.nextUrl.searchParams.get("format") === "xlsx" && (card === "utang" || card === "simpanan")) {
    const head = [
      [card === "utang" ? "KARTU UTANG PEGAWAI" : "KARTU SIMPANAN PEGAWAI"],
      [`No Anggota: ${member.memberNumber}`, "", `NIP: ${member.employeeId}`],
      [`Nama: ${member.fullName}`, "", `Unit: ${member.department}`],
      [`Jenis: ${member.employmentType}`, "", `Jabatan: ${member.position?.name ?? "-"}`],
      [`Dicetak: ${new Date().toLocaleString("id-ID")}`],
      [],
    ];
    const aoa: (string | number)[][] = [...head];
    if (card === "simpanan") {
      for (const type of ["POKOK", "WAJIB", "SUKARELA"]) {
        const acc = member.savingAccounts.find((a) => a.type === type);
        aoa.push([`SIMPANAN ${type}`], ["Tanggal", "Keterangan", "Setor", "Tarik", "Saldo"]);
        let saldo = 0;
        for (const t of acc?.transactions ?? []) {
          const out = t.direction === "WITHDRAW";
          saldo += out ? -t.amount : t.amount;
          aoa.push([t.occurredAt.toLocaleDateString("id-ID"), t.description, out ? 0 : t.amount, out ? t.amount : 0, saldo]);
        }
        aoa.push(["", "Saldo akhir", "", "", acc?.balance ?? 0], []);
      }
      const total = member.savingAccounts.reduce((s, a) => s + a.balance, 0);
      aoa.push(["", "TOTAL SIMPANAN", "", "", total]);
    } else {
      const loans = member.loans.filter((l) => ["DICAIRKAN", "LUNAS"].includes(l.status));
      const byId = new Map(member.loans.map((l) => [l.id, l.loanNumber]));
      for (const l of loans) {
        aoa.push(
          [`${l.loanNumber} — ${l.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${l.goodsName ?? ""}`}`],
          [
            `Cair: ${l.disbursedAt?.toLocaleDateString("id-ID") ?? "-"}`,
            `Pokok: ${l.principalAmount}`,
            `Admin: ${l.adminFeeAmount}`,
            `Tenor: ${l.tenorMonths} bln`,
            `Status: ${l.status}`,
          ],
          ...(l.renewsLoanId ? [[`Pembaruan dari ${byId.get(l.renewsLoanId) ?? "-"}, pelunasan lama: ${l.payoffAmount}`]] : []),
          ["Ke", "Jatuh Tempo", "Cicilan", "Dibayar", "Tgl Bayar", "Status", "Sisa Utang"]
        );
        let sisa = l.principalAmount;
        for (const i of l.installments) {
          if (i.status !== "CANCELLED") sisa -= i.paidAmount;
          aoa.push([i.installmentNo, i.dueDate.toLocaleDateString("id-ID"), i.amount, i.paidAmount, i.paidAt?.toLocaleDateString("id-ID") ?? "", i.status, i.status === "CANCELLED" ? "" : sisa]);
        }
        aoa.push(["", "", "", "", "", "Sisa akhir", l.remainingPrincipal], []);
      }
      aoa.push(["", "", "", "", "", "TOTAL SISA UTANG", loans.reduce((s, l) => s + l.remainingPrincipal, 0)]);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 14 }, { wch: 40 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, card === "utang" ? "Kartu_Utang" : "Kartu_Simpanan");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Kartu_${card === "utang" ? "Utang" : "Simpanan"}_${member.memberNumber}.xlsx"`,
      },
    });
  }

  if (req.nextUrl.searchParams.get("format") === "xlsx") {
    const order = ["POKOK", "WAJIB", "SUKARELA"];
    const savingRows = [...member.savingAccounts]
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
      .flatMap((acc) => {
        let running = 0;
        return acc.transactions.map((t) => {
          running += t.direction === "WITHDRAW" ? -t.amount : t.amount;
          return {
            Jenis: acc.type,
            Tanggal: t.occurredAt.toLocaleDateString("id-ID"),
            Keterangan: t.description,
            Masuk: t.direction === "WITHDRAW" ? 0 : t.amount,
            Keluar: t.direction === "WITHDRAW" ? t.amount : 0,
            Saldo: running,
          };
        });
      });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        { Data: "No Anggota", Nilai: member.memberNumber },
        { Data: "NIP", Nilai: member.employeeId },
        { Data: "Nama", Nilai: member.fullName },
        { Data: "Unit Kerja", Nilai: member.department },
        { Data: "Status", Nilai: member.status },
        ...member.savingAccounts.map((a) => ({ Data: `Saldo Simpanan ${a.type}`, Nilai: a.balance })),
      ]),
      "Profil"
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(savingRows), "Rekening_Simpanan");
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        member.loans.flatMap((l) =>
          l.installments.length > 0
            ? l.installments.map((i) => ({
                "No Pinjaman": l.loanNumber,
                Jenis: l.type === "CASH" ? "Tunai" : `Pembiayaan - ${l.goodsName ?? ""}`,
                "Status Pinjaman": l.status,
                "Angsuran Ke": i.installmentNo,
                "Jatuh Tempo": i.dueDate.toLocaleDateString("id-ID"),
                Pokok: i.principalPortion,
                Margin: i.marginPortion,
                Tagihan: i.amount,
                Dibayar: i.paidAmount,
                "Status Angsuran": i.status,
              }))
            : [{ "No Pinjaman": l.loanNumber, Jenis: l.type, "Status Pinjaman": l.status, Tagihan: l.principalAmount }]
        )
      ),
      "Kartu_Pinjaman"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        member.payrollItems.map((p) => ({
          Periode: p.batch.period,
          "Simpanan Wajib": p.mandatorySavingAmount,
          "Angsuran Tunai": p.cashLoanAmount,
          "Angsuran Barang": p.goodsLoanAmount,
          Tagihan: p.totalAmount,
          "Potongan Aktual": p.actualDeductedAmount,
          Status: p.status,
        }))
      ),
      "Potongan_Payroll"
    );
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Kartu_Anggota_${member.memberNumber}.xlsx"`,
      },
    });
  }

  return NextResponse.json({ member });
}
