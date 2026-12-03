import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, hasOwnRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import { bulkCreateMemberAccounts } from "@/lib/services/accounts";
import { demoBlocked } from "@/lib/demo";

/** GET /api/users — daftar anggota & status akun login (Admin/Sekretaris). */
export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, ["SEKRETARIS", "ADMIN"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const [members, staff] = await Promise.all([
    prisma.member.findMany({
      where: { status: { not: "INACTIVE" } },
      select: {
        id: true,
        memberNumber: true,
        fullName: true,
        employeeId: true,
        status: true,
        user: {
          select: { id: true, username: true, isActive: true, mustChangePassword: true, lockedUntil: true, lastLoginAt: true, roles: { select: { role: true } } },
        },
      },
      orderBy: { memberNumber: "asc" },
    }),
    prisma.user.findMany({
      where: { memberId: null },
      select: { id: true, username: true, fullName: true, isActive: true, mustChangePassword: true, lockedUntil: true, lastLoginAt: true, roles: { select: { role: true } } },
    }),
  ]);
  return NextResponse.json({ members, staff, isAdmin: user!.roles.includes("ADMIN") });
}

const schema = z.object({ memberIds: z.array(z.string()).max(2000).optional() });

/** POST /api/users — buat akun massal untuk anggota ber-NIP yang belum punya akun. */
export async function POST(req: NextRequest) {
  const demo = demoBlocked("Pembuatan akun");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, ["SEKRETARIS", "ADMIN"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  try {
    const result = await prisma.$transaction((tx) => bulkCreateMemberAccounts(tx, user, parsed.data.memberIds), LONG_TX);
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err, "Gagal membuat akun");
  }
}
