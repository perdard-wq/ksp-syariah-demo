import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { addOpeningBalance, openingBalanceSchema } from "@/lib/services/migration";

/** POST /api/members/:id/opening-balance — tambah saldo awal simpanan (Sekretaris/Bendahara). */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(user, ["SEKRETARIS", "BENDAHARA"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = openingBalanceSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Data tidak valid" }, { status: 400 });
  const { id } = await context.params;
  try {
    const result = await prisma.$transaction((tx) => addOpeningBalance(tx, { actor: user, memberId: id, ...parsed.data }));
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal menambah saldo awal");
  }
}
