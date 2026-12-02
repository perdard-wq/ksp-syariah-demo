import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { createCashAccount, listCashAccounts } from "@/lib/services/cashAccounts";

export const dynamic = "force-dynamic";

/** GET /api/cash-accounts[?all=1] — daftar rekening kas/bank + saldo + rekonsiliasi terakhir. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS", "VERIFIKATUR"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const accounts = await listCashAccounts(prisma, { includeInactive: req.nextUrl.searchParams.get("all") === "1" });
  return NextResponse.json({ accounts });
}

const cashAccountSchema = z.object({
  label: z.string().min(3).max(80),
  kind: z.enum(["TUNAI", "BANK"]),
  bankName: z.string().max(60).nullish(),
  accountNumber: z.string().max(40).nullish(),
  isSyariah: z.boolean(),
});

/** POST /api/cash-accounts — tambah rekening (Bendahara/Ketua). */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = cashAccountSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data rekening tidak valid" }, { status: 400 });
  try {
    const account = await prisma.$transaction((tx) => createCashAccount(tx, user, parsed.data));
    return NextResponse.json({ account }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal menambah rekening");
  }
}
