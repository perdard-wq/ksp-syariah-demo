import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { recordSavingTransaction } from "@/lib/services/ledger";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const memberIdParam = req.nextUrl.searchParams.get("memberId");
  const isOfficer = hasAnyRole(user, ["ADMIN", "BENDAHARA", "SEKRETARIS", "PENGAWAS"]);
  const targetMemberId = isOfficer && memberIdParam ? memberIdParam : user.memberId;

  if (!targetMemberId) {
    return NextResponse.json({ accounts: [], transactions: [] });
  }

  const accounts = await prisma.savingAccount.findMany({
    where: { memberId: targetMemberId },
    include: {
      transactions: {
        orderBy: { occurredAt: "desc" },
        take: 30,
      },
    },
  });

  return NextResponse.json({ accounts });
}

const savingTxSchema = z.object({
  memberId: z.string().min(1),
  type: z.enum(["POKOK", "WAJIB", "SUKARELA"]),
  direction: z.enum(["DEPOSIT", "WITHDRAW"]),
  amount: z.number().int().positive(),
  description: z.string().min(2),
  cashAccountCode: z.string().max(10).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["BENDAHARA"])) {
    return NextResponse.json({ error: "Hanya Bendahara yang dapat mencatat transaksi simpanan" }, { status: 403 });
  }

  const parsed = savingTxSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Data transaksi simpanan tidak valid" }, { status: 400 });
  }

  try {
    const transaction = await prisma.$transaction((tx) => recordSavingTransaction(tx, { actor: user, ...parsed.data }));
    return NextResponse.json({ transaction }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mencatat simpanan");
  }
}
