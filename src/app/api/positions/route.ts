import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

/** GET /api/positions — daftar jabatan & nominal simpanan wajib. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const positions = await prisma.positionGrade.findMany({
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    include: { _count: { select: { members: { where: { status: { not: "INACTIVE" } } } } } },
  });
  return NextResponse.json({ positions });
}

const schema = z.object({
  positions: z
    .array(
      z.object({
        code: z.string().trim().min(2).max(30).regex(/^[A-Z0-9_]+$/, "Kode jabatan hanya huruf kapital, angka, garis bawah"),
        name: z.string().trim().min(2).max(100),
        mandatorySaving: z.number().int().min(0),
        sortOrder: z.number().int().min(0).default(0),
        isActive: z.boolean().default(true),
      })
    )
    .min(1),
});

/** PUT /api/positions — simpan seluruh daftar jabatan (Ketua/Sekretaris/Bendahara). */
export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["KETUA", "SEKRETARIS", "BENDAHARA"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Data jabatan tidak valid" }, { status: 400 });
  }
  const codes = parsed.data.positions.map((p) => p.code);
  if (new Set(codes).size !== codes.length) return NextResponse.json({ error: "Kode jabatan duplikat" }, { status: 400 });

  const before = await prisma.positionGrade.findMany();
  await prisma.$transaction(async (tx) => {
    for (const p of parsed.data.positions) {
      await tx.positionGrade.upsert({ where: { code: p.code }, update: p, create: p });
    }
    await logAudit(tx, {
      userId: user.id,
      role: user.roles.join(","),
      action: "UPDATE_POSITIONS",
      entityType: "PositionGrade",
      details: { before: before.map((b) => ({ code: b.code, wajib: b.mandatorySaving, aktif: b.isActive })), after: parsed.data.positions },
    });
  });
  const positions = await prisma.positionGrade.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] });
  return NextResponse.json({ positions });
}
