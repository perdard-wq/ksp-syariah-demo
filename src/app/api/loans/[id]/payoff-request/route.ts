import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { requestPayoff } from "@/lib/services/loans";
import { errorResponse } from "@/lib/api";

const schema = z.object({ note: z.string().max(300).optional(), cancel: z.boolean().optional() });

/** Anggota mengajukan / membatalkan pelunasan dipercepat untuk pinjamannya sendiri. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || !user.roles.includes("ANGGOTA")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  const { id } = await context.params;
  try {
    const result = await prisma.$transaction((tx) => requestPayoff(tx, { actor: user, loanId: id, ...parsed.data }));
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse(err, "Gagal mengajukan pelunasan");
  }
}
