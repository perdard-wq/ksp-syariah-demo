import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { createOfficeLoan } from "@/lib/services/officeLoans";

const VIEW_ROLES = ["SEKRETARIS", "BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "VERIFIKATUR"] as const;

/** GET /api/office-loans — daftar pinjaman kantor beserta riwayat pembayaran. */
export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, [...VIEW_ROLES])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const loans = await prisma.officeLoan.findMany({
    include: { payments: { orderBy: { paidAt: "asc" } } },
    orderBy: { appliedAt: "desc" },
  });
  const maxTenor = await prisma.cooperativeSetting.findUnique({ where: { key: "maxOfficeTenorMonths" } });
  return NextResponse.json({ loans, maxTenorMonths: Number(maxTenor?.value ?? 12) });
}

const schema = z.object({
  officeUnit: z.string().trim().min(2, "Nama unit/kantor wajib diisi"),
  purpose: z.string().trim().min(3, "Keperluan wajib diisi"),
  responsibleName: z.string().trim().min(2, "Penanggung jawab wajib diisi"),
  responsiblePhone: z.string().optional(),
  amount: z.number().int().positive(),
  tenorMonths: z.number().int().min(1),
  notes: z.string().max(500).optional(),
});

/** POST /api/office-loans — catat pengajuan pinjaman kantor. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(user, ["SEKRETARIS", "BENDAHARA", "KETUA", "WAKIL_KETUA"])) {
    return NextResponse.json({ error: "Hanya pengurus yang dapat mencatat pengajuan pinjaman kantor" }, { status: 403 });
  }
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Data tidak valid" }, { status: 400 });
  try {
    const loan = await prisma.$transaction((tx) => createOfficeLoan(tx, { actor: user, ...parsed.data }));
    return NextResponse.json({ loan }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mencatat pinjaman kantor");
  }
}
