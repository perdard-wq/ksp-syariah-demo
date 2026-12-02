import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { saveReconciliation, updateCashAccount } from "@/lib/services/cashAccounts";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update"),
    label: z.string().min(3).max(80).optional(),
    kind: z.enum(["TUNAI", "BANK"]).optional(),
    bankName: z.string().max(60).nullish(),
    accountNumber: z.string().max(40).nullish(),
    isSyariah: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("reconcile"),
    period: z.string().regex(/^\d{4}-\d{2}$/),
    statementBalance: z.number().int(),
    note: z.string().max(300).optional(),
  }),
]);

/** POST /api/cash-accounts/[code] — ubah rekening atau catat rekonsiliasi bank bulanan. */
export async function POST(req: NextRequest, context: { params: Promise<{ code: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { code } = await context.params;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  const d = parsed.data;
  try {
    if (d.action === "reconcile") {
      const reconciliation = await prisma.$transaction((tx) => saveReconciliation(tx, user, { code, period: d.period, statementBalance: d.statementBalance, note: d.note }));
      return NextResponse.json({ reconciliation });
    }
    const { action: _a, ...rest } = d;
    const account = await prisma.$transaction((tx) => updateCashAccount(tx, user, code, rest));
    return NextResponse.json({ account });
  } catch (err) {
    return errorResponse(err, "Gagal memproses rekening");
  }
}
