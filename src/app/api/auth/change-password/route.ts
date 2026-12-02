import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  SESSION_COOKIE_NAME,
  getSessionUser,
  hashPassword,
  isHttpsRequest,
  sessionCookieOptions,
  signSessionToken,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";

const schema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
  confirmPassword: z.string().min(1).max(200),
});

/**
 * POST /api/auth/change-password — ganti password mandiri (semua peran, termasuk yang wajib ganti).
 * Semua sesi lama di perangkat lain dibatalkan; sesi perangkat ini diperbarui.
 */
export async function POST(req: NextRequest) {
  const demo = demoBlocked("Ganti password");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Semua kolom wajib diisi" }, { status: 400 });
  const { currentPassword, newPassword, confirmPassword } = parsed.data;

  if (newPassword !== confirmPassword) return NextResponse.json({ error: "Konfirmasi password baru tidak sama" }, { status: 400 });
  const weak = validatePasswordStrength(newPassword);
  if (weak) return NextResponse.json({ error: weak }, { status: 400 });
  if (newPassword === currentPassword) return NextResponse.json({ error: "Password baru harus berbeda dari password lama" }, { status: 400 });

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!dbUser || !(await verifyPassword(currentPassword, dbUser.passwordHash))) {
    return NextResponse.json({ error: "Password lama salah" }, { status: 400 });
  }
  if (newPassword.toLowerCase() === dbUser.username.toLowerCase()) {
    return NextResponse.json({ error: "Password tidak boleh sama dengan username/NIP" }, { status: 400 });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date(), mustChangePassword: false, sessionVersion: { increment: 1 } },
    });
    await logAudit(tx, { userId: user.id, role: user.roles.join(",") || "-", action: "CHANGE_PASSWORD", entityType: "User", entityId: user.id });
    return u;
  });

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, signSessionToken(updated.id, updated.sessionVersion), sessionCookieOptions(isHttpsRequest(req)));
  return res;
}
