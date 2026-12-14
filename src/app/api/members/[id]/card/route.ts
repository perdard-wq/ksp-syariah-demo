import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canView } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { makeCardToken } from "@/lib/memberCard";

const VIEW_ROLES = ["SEKRETARIS", "BENDAHARA", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "PENGAWAS"] as const;

/**
 * GET /api/members/:id/card — data penerbitan Kartu Tanda Anggota:
 * kode verifikasi bertanda tangan, QR (SVG), kota & tanggal terbit, nama Ketua penanda tangan.
 * Isi kartu lainnya (identitas, simpanan, pinjaman) diambil dari /api/reports/member/:id.
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  if (user.memberId !== id && !canView(user, [...VIEW_ROLES])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const member = await prisma.member.findUnique({ where: { id }, select: { id: true, memberNumber: true } });
  if (!member) return NextResponse.json({ error: "Anggota tidak ditemukan" }, { status: 404 });

  const issuedAt = new Date();
  const token = makeCardToken(member.id, issuedAt);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const verifyUrl = `${proto}://${host}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/verifikasi/${token}`;
  const qrSvg = await QRCode.toString(verifyUrl, { type: "svg", errorCorrectionLevel: "L", margin: 0, color: { dark: "#0b1530", light: "#ffffff" } });

  const [settingRows, ketua] = await Promise.all([
    prisma.cooperativeSetting.findMany({ where: { key: { in: ["coopCity", "coopName", "coopAddress"] } }, select: { key: true, value: true } }),
    prisma.user.findFirst({
      where: { isActive: true, roles: { some: { role: "KETUA" } } },
      select: { fullName: true, member: { select: { fullName: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const setting = (k: string) => settingRows.find((r) => r.key === k)?.value?.trim() || "";
  const ketuaName = (ketua?.member?.fullName ?? ketua?.fullName ?? "").replace(/\(.*?\)/g, "").trim() || null;

  await prisma.$transaction((tx) =>
    logAudit(tx, {
      userId: user.id,
      role: user.roles.join(","),
      action: "ISSUE_MEMBER_CARD",
      entityType: "Member",
      entityId: member.id,
      details: { memberNumber: member.memberNumber, self: user.memberId === id },
    })
  );

  return NextResponse.json({
    issuedAt: issuedAt.toISOString(),
    city: setting("coopCity"),
    coopName: setting("coopName") || "Koperasi",
    coopAddress: setting("coopAddress"),
    ketuaName,
    verifyUrl,
    qrSvg,
  });
}
