import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

// Catat bahwa pengguna telah membaca & menyetujui pemberitahuan privasi versi berlaku (UU 27/2022)
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { privacyNoticeVersion: PRIVACY_NOTICE_VERSION, privacyAckAt: new Date() } });
    await logAudit(tx, { userId: user.id, role: user.roles.join(","), action: "PRIVACY_NOTICE_ACK", entityType: "User", entityId: user.id, details: { version: PRIVACY_NOTICE_VERSION } });
  });
  return NextResponse.json({ ok: true });
}
