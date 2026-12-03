import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import { batchInclude, generatePayroll, postPayroll } from "@/lib/services/payroll";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const period = req.nextUrl.searchParams.get("period");
  if (!period || !/^\d{4}-\d{2}$/.test(period)) {
    const batches = await prisma.payrollBatch.findMany({ orderBy: { period: "desc" } });
    return NextResponse.json({ batches });
  }

  const batch = await prisma.payrollBatch.findUnique({ where: { period }, include: batchInclude });
  return NextResponse.json({ batch });
}

const payrollActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), period: z.string().regex(/^\d{4}-\d{2}$/) }),
  z.object({
    action: z.literal("updateItem"),
    itemId: z.string().min(1),
    status: z.enum(["INCLUDED", "PARTIAL", "SKIPPED"]),
    actualDeductedAmount: z.number().int().min(0).optional(),
    note: z.string().optional(),
  }),
  z.object({ action: z.literal("post"), period: z.string().regex(/^\d{4}-\d{2}$/), cashAccountCode: z.string().max(10).optional() }),
]);

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["BENDAHARA"])) {
    return NextResponse.json({ error: "Hanya Bendahara yang dapat mengelola payroll" }, { status: 403 });
  }

  const parsed = payrollActionSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload payroll tidak valid" }, { status: 400 });
  }
  const d = parsed.data;

  try {
    if (d.action === "generate") {
      const batch = await prisma.$transaction((tx) => generatePayroll(tx, { actor: user, period: d.period }), LONG_TX);
      return NextResponse.json({ batch });
    }

    if (d.action === "post") {
      const batch = await prisma.$transaction((tx) => postPayroll(tx, { actor: user, period: d.period, cashAccountCode: d.cashAccountCode }), LONG_TX);
      return NextResponse.json({ batch });
    }

    // updateItem
    const item = await prisma.payrollDeductionItem.findUnique({ where: { id: d.itemId }, include: { batch: true } });
    if (!item) return NextResponse.json({ error: "Item tidak ditemukan" }, { status: 404 });
    if (item.batch.status === "POSTED") {
      return NextResponse.json({ error: "Batch sudah di-posting dan tidak dapat diubah" }, { status: 400 });
    }
    const actual =
      d.status === "SKIPPED" ? 0 : d.status === "INCLUDED" ? item.totalAmount : Math.min(item.totalAmount, d.actualDeductedAmount ?? 0);

    const batch = await prisma.$transaction(async (tx) => {
      await tx.payrollDeductionItem.update({
        where: { id: d.itemId },
        data: { status: d.status, actualDeductedAmount: actual, note: d.note },
      });
      const agg = await tx.payrollDeductionItem.aggregate({
        where: { batchId: item.batchId },
        _sum: { actualDeductedAmount: true },
      });
      return tx.payrollBatch.update({
        where: { id: item.batchId },
        data: { totalAmount: agg._sum.actualDeductedAmount ?? 0 },
        include: batchInclude,
      });
    });
    return NextResponse.json({ batch });
  } catch (err) {
    return errorResponse(err, "Gagal memproses payroll");
  }
}
