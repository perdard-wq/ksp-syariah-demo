import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { reverseCashTransaction, reverseSavingTransaction } from "@/lib/services/ledger";

/** GET /api/corrections — transaksi simpanan manual terakhir yang dapat dikoreksi (Bendahara). */
export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const manualIds = (await prisma.journalEntry.findMany({ where: { referenceType: "SAVING_TX" }, select: { referenceId: true }, orderBy: { date: "desc" }, take: 200 }))
    .map((j) => j.referenceId)
    .filter((x): x is string => !!x);
  const savings = await prisma.savingTransaction.findMany({
    where: { OR: [{ id: { in: manualIds } }, { reversalOfId: { not: null } }] },
    orderBy: { occurredAt: "desc" },
    take: 50,
    include: { savingAccount: { select: { type: true, member: { select: { memberNumber: true, fullName: true } } } } },
  });
  return NextResponse.json({ savings });
}

const schema = z.object({
  kind: z.enum(["CASH", "SAVING"]),
  id: z.string().min(1),
  reason: z.string().min(5).max(300),
});

/** POST /api/corrections — koreksi (jurnal balik) transaksi kas/simpanan; transaksi asal tidak dihapus. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["BENDAHARA"])) {
    return NextResponse.json({ error: "Hanya Bendahara yang dapat mengoreksi transaksi" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Alasan koreksi wajib diisi (min. 5 karakter)" }, { status: 400 });
  const { kind, id, reason } = parsed.data;
  try {
    const reversal = await prisma.$transaction(async (tx): Promise<{ id: string }> =>
      kind === "CASH" ? reverseCashTransaction(tx, { actor: user, id, reason }) : reverseSavingTransaction(tx, { actor: user, id, reason })
    );
    return NextResponse.json({ reversal });
  } catch (err) {
    return errorResponse(err, "Gagal mengoreksi transaksi");
  }
}
