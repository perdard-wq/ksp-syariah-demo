import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { createMember } from "@/lib/services/members";
import { memberPhotoVersion, memberPhotoVersions } from "@/lib/photos";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!canView(user, ["ADMIN", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS"])) {
    if (!user.memberId) return NextResponse.json({ members: [] });
    const self = await prisma.member.findUnique({
      where: { id: user.memberId },
      include: { savingAccounts: true, position: true },
    });
    return NextResponse.json({ members: self ? [{ ...self, photoV: await memberPhotoVersion(self.id) }] : [] });
  }

  const members = await prisma.member.findMany({
    include: {
      savingAccounts: true,
      position: { select: { code: true, name: true, mandatorySaving: true } },
      loans: {
        where: { status: "DICAIRKAN" },
        select: { id: true, type: true, remainingPrincipal: true },
      },
      user: {
        select: {
          id: true,
          username: true,
          isActive: true,
          roles: { select: { role: true } },
        },
      },
    },
    orderBy: { memberNumber: "asc" },
  });
  // photoV = versi foto (null bila belum ada) → URL /api/members/:id/photo?v=…
  const photos = await memberPhotoVersions();
  return NextResponse.json({ members: members.map((m) => ({ ...m, photoV: photos.get(m.id) ?? null })) });
}

const createMemberSchema = z.object({
  memberNumber: z.string().min(1),
  employeeId: z.string().min(1),
  fullName: z.string().min(2),
  department: z.string().min(1),
  phone: z.string().optional(),
  username: z.string().min(3).optional(),
  password: z.string().min(6).optional(),
  roles: z.array(z.string()).optional(),
  employmentType: z.enum(["ASN", "PPNPN", "OUTSOURCING"]).optional(),
  positionCode: z.string().optional(),
  contractEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  monthlyVoluntarySaving: z.number().int().min(0).optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["SEKRETARIS"])) {
    return NextResponse.json({ error: "Hanya Sekretaris/Admin yang dapat menambah anggota" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = createMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data anggota tidak lengkap" }, { status: 400 });
  }

  const d = parsed.data;
  try {
    // Akun login dibuat lewat menu Akun Pengguna (password sementara acak + wajib ganti). Peran pengurus hanya oleh Admin.
    const created = await prisma.$transaction((tx) =>
      createMember(tx, {
        actor: user!,
        ...d,
        username: undefined,
        roles: undefined,
        passwordHash: undefined,
        contractEndDate: d.contractEndDate ? new Date(`${d.contractEndDate}T23:59:59`) : undefined,
      })
    );
    return NextResponse.json({ member: created }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal menambah anggota");
  }
}
