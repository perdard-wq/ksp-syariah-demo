import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettingNumber } from "@/lib/settings";
import { formatDateId, formatRupiah } from "@/lib/format";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : req.headers.get("x-cron-secret") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * GET/POST /api/cron/due-reminders  (header: Authorization: Bearer <CRON_SECRET>)
 * Membuat Notification untuk angsuran belum lunas yang jatuh tempo dalam N hari (default H-3).
 * Setiap angsuran hanya diingatkan sekali (kolom reminderSentAt).
 * Opsional ?asOf=YYYY-MM-DD untuk uji/simulasi tanggal.
 */
async function handle(req: NextRequest) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET belum diatur di .env" }, { status: 503 });
  }
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const asOfParam = req.nextUrl.searchParams.get("asOf");
  const asOf = asOfParam && /^\d{4}-\d{2}-\d{2}$/.test(asOfParam) ? new Date(`${asOfParam}T00:00:00`) : new Date();
  const days = await getSettingNumber("dueReminderDaysBefore", 3);

  const from = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate(), 0, 0, 0, 0);
  const until = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate() + days, 23, 59, 59, 999);

  const installments = await prisma.loanInstallment.findMany({
    where: {
      status: { in: ["PENDING", "PARTIAL"] },
      reminderSentAt: null,
      dueDate: { gte: from, lte: until },
      loan: { status: "DICAIRKAN" },
    },
    include: { loan: { include: { member: { include: { user: true } } } } },
    orderBy: { dueDate: "asc" },
  });

  let notified = 0;
  let skippedNoUser = 0;
  await prisma.$transaction(async (tx) => {
    for (const inst of installments) {
      const user = inst.loan.member.user;
      if (user) {
        await tx.notification.create({
          data: {
            userId: user.id,
            title: `Pengingat Angsuran ${inst.loan.loanNumber}`,
            message: `Angsuran #${inst.installmentNo} sebesar ${formatRupiah(inst.amount - inst.paidAmount)} jatuh tempo ${formatDateId(inst.dueDate)} dan akan dipotong melalui payroll.`,
          },
        });
        notified++;
      } else {
        skippedNoUser++;
      }
      await tx.loanInstallment.update({ where: { id: inst.id }, data: { reminderSentAt: new Date() } });
    }
  });

  // Pinjaman kantor yang jatuh tempo dalam N hari (atau sudah lewat): ingatkan Bendahara & Ketua sekali
  const officeLoans = await prisma.officeLoan.findMany({
    where: { status: "DICAIRKAN", reminderSentAt: null, dueDate: { lte: until } },
  });
  let officeNotified = 0;
  if (officeLoans.length > 0) {
    const officers = await prisma.user.findMany({
      where: { isActive: true, roles: { some: { role: { in: ["BENDAHARA", "KETUA"] } } } },
      select: { id: true },
    });
    await prisma.$transaction(async (tx) => {
      for (const l of officeLoans) {
        const overdue = l.dueDate! < from;
        for (const o of officers) {
          await tx.notification.create({
            data: {
              userId: o.id,
              title: `${overdue ? "Lewat Jatuh Tempo" : "Pengingat"}: Pinjaman Kantor ${l.loanNumber}`,
              message: `${l.officeUnit} — sisa ${formatRupiah(l.remainingAmount)}, jatuh tempo ${formatDateId(l.dueDate!)}. PJ: ${l.responsibleName}.`,
            },
          });
        }
        await tx.officeLoan.update({ where: { id: l.id }, data: { reminderSentAt: new Date() } });
        officeNotified++;
      }
    });
  }

  return NextResponse.json({
    officeLoansReminded: officeNotified,
    asOf: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`,
    windowDays: days,
    candidates: installments.length,
    notified,
    skippedNoUser,
  });
}

export const GET = handle;
export const POST = handle;
