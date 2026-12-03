import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { CASH_CATEGORIES, recordCashTransaction, type CashCategory } from "@/lib/services/ledger";

export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const transactions = await prisma.cashTransaction.findMany({
    orderBy: { occurredAt: "desc" },
    take: 100,
  });
  // Lampiran bukti (nota/kuitansi) disimpan sebagai dokumentasi kategori BUKTI_TRANSAKSI
  const docs = await prisma.activityDocument.findMany({
    where: { cashTransactionId: { in: transactions.map((t) => t.id) } },
    include: { files: { select: { id: true, originalName: true, mimeType: true } } },
  });
  return NextResponse.json({
    transactions: transactions.map((t) => ({ ...t, attachments: docs.filter((d) => d.cashTransactionId === t.id).flatMap((d) => d.files) })),
  });
}

const cashSchema = z.object({
  direction: z.enum(["IN", "OUT"]),
  category: z.enum(Object.keys(CASH_CATEGORIES) as [CashCategory, ...CashCategory[]]),
  amount: z.number().int().positive(),
  description: z.string().min(2),
  referenceNo: z.string().max(100).optional(),
  occurredAt: z.string().optional(),
  cashAccountCode: z.string().max(10).optional(),
  targetCashAccountCode: z.string().max(10).optional(),
  usefulLifeMonths: z.number().int().optional(),
  residualValue: z.number().int().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["BENDAHARA"])) {
    return NextResponse.json({ error: "Hanya Bendahara yang dapat mencatat buku kas umum" }, { status: 403 });
  }

  const parsed = cashSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Data transaksi kas tidak valid" }, { status: 400 });
  }
  const { occurredAt, ...d } = parsed.data;

  try {
    const transaction = await prisma.$transaction((tx) =>
      recordCashTransaction(tx, { actor: user, ...d, at: occurredAt ? new Date(occurredAt) : undefined })
    );
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mencatat transaksi kas");
  }
}
