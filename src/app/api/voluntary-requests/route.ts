import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { createVoluntaryRequest } from "@/lib/services/voluntary";

const OFFICER = ["BENDAHARA", "SEKRETARIS", "KETUA", "WAKIL_KETUA", "PENGAWAS", "VERIFIKATUR"] as const;

/** GET — anggota: formulir miliknya; pengurus: semua formulir. Tanda tangan disertakan untuk cetak. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const officer = hasAnyRole(user, [...OFFICER]);
  if (!officer && !user.memberId) return NextResponse.json({ requests: [] });
  const requests = await prisma.voluntarySavingRequest.findMany({
    where: officer ? {} : { memberId: user.memberId! },
    include: { member: { select: { memberNumber: true, fullName: true, employeeId: true, department: true, monthlyVoluntarySaving: true } } },
    orderBy: { signedAt: "desc" },
    take: 300,
  });
  return NextResponse.json({ requests });
}

const schema = z.object({
  memberId: z.string().optional(),
  requestType: z.enum(["SET", "STOP"]),
  monthlyAmount: z.number().int().min(0),
  effectivePeriod: z.string().regex(/^\d{4}-\d{2}$/),
  signature: z.string().max(300_000),
  agree: z.boolean(),
});

/** POST — ajukan & tanda tangani formulir (anggota sendiri, atau Bendahara/Sekretaris atas nama anggota). */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Data formulir tidak valid" }, { status: 400 });
  try {
    const request = await prisma.$transaction((tx) => createVoluntaryRequest(tx, { actor: user, ...parsed.data }));
    return NextResponse.json({ request }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mengajukan formulir");
  }
}
