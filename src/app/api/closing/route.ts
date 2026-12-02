import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { endOfPeriod, getLockedThrough } from "@/lib/accounting";
import { LONG_TX } from "@/lib/services/errors";
import { computeAllowance, disposeAsset, listFixedAssets, lockPeriod, recoverWrittenOff, runMonthEnd, unlockPeriod, writeOffLoan } from "@/lib/services/closing";

export const dynamic = "force-dynamic";

/** GET /api/closing?period=YYYY-MM — status tutup buku, kolektibilitas & penyisihan, aset tetap. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const now = new Date();
  const period = req.nextUrl.searchParams.get("period") ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (!/^\d{4}-\d{2}$/.test(period)) return NextResponse.json({ error: "Periode tidak valid" }, { status: 400 });
  const end = endOfPeriod(period);
  const asOf = end < now ? end : now;
  const [lockedThrough, locks, allowance, assets, booked, writtenOff] = await Promise.all([
    getLockedThrough(prisma),
    prisma.bookLock.findMany({ orderBy: { period: "desc" }, take: 12 }),
    computeAllowance(prisma, asOf),
    listFixedAssets(prisma, period),
    prisma.journalLine.aggregate({ where: { account: { code: "1209" } }, _sum: { debit: true, credit: true } }),
    prisma.loan.findMany({
      where: { status: "DIHAPUSBUKUKAN" },
      select: { id: true, loanNumber: true, type: true, writtenOffAt: true, writtenOffAmount: true, recoveredAmount: true, member: { select: { memberNumber: true, fullName: true } } },
      orderBy: { writtenOffAt: "desc" },
    }),
  ]);
  return NextResponse.json({
    period, asOf: asOf.toISOString(), lockedThrough, locks, allowance, assets, writtenOff,
    allowanceBooked: (booked._sum.credit ?? 0) - (booked._sum.debit ?? 0),
  });
}

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("monthEnd"), period: z.string().regex(/^\d{4}-\d{2}$/) }),
  z.object({ action: z.literal("lock"), period: z.string().regex(/^\d{4}-\d{2}$/), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("unlock"), reason: z.string().min(10).max(300) }),
  z.object({ action: z.literal("writeOff"), loanId: z.string().min(1), reason: z.string().min(10).max(300) }),
  z.object({
    action: z.literal("recover"),
    loanId: z.string().min(1),
    amount: z.number().int().positive(),
    method: z.enum(["TUNAI", "TRANSFER"]),
    referenceNo: z.string().max(100).optional(),
    cashAccountCode: z.string().max(10).optional(),
  }),
  z.object({
    action: z.literal("disposeAsset"),
    assetId: z.string().min(1),
    price: z.number().int().min(0),
    note: z.string().min(5).max(300),
    cashAccountCode: z.string().max(10).optional(),
  }),
]);

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid (alasan minimal 10 karakter)" }, { status: 400 });
  const d = parsed.data;
  try {
    const result = await prisma.$transaction(async (tx): Promise<unknown> => {
      if (d.action === "monthEnd") return runMonthEnd(tx, { actor: user, period: d.period });
      if (d.action === "lock") return lockPeriod(tx, { actor: user, period: d.period, note: d.note });
      if (d.action === "unlock") return unlockPeriod(tx, { actor: user, reason: d.reason });
      if (d.action === "recover") return recoverWrittenOff(tx, { actor: user, loanId: d.loanId, amount: d.amount, method: d.method, referenceNo: d.referenceNo, cashAccountCode: d.cashAccountCode });
      if (d.action === "disposeAsset") return disposeAsset(tx, { actor: user, assetId: d.assetId, price: d.price, note: d.note, cashAccountCode: d.cashAccountCode });
      return writeOffLoan(tx, { actor: user, loanId: d.loanId, reason: d.reason });
    }, LONG_TX);
    return NextResponse.json({ result });
  } catch (err) {
    return errorResponse(err, "Gagal memproses tutup buku");
  }
}
