import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { reviewVoluntaryRequest } from "@/lib/services/voluntary";

const schema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  note: z.string().max(300).optional(),
  signature: z.string().max(300_000).optional(),
});

/** POST — Bendahara menyetujui (bertanda tangan) / menolak formulir sukarela. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  try {
    const request = await prisma.$transaction((tx) => reviewVoluntaryRequest(tx, { actor: user, id, ...parsed.data }));
    return NextResponse.json({ request });
  } catch (err) {
    return errorResponse(err, "Gagal memproses formulir");
  }
}
