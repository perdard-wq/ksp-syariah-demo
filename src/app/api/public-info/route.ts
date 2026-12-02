import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** GET /api/public-info — HANYA nama koperasi untuk halaman login (tanpa login). Tidak memuat data lain. */
export async function GET() {
  const s = await prisma.cooperativeSetting.findUnique({ where: { key: "coopName" }, select: { value: true } }).catch(() => null);
  return NextResponse.json({ coopName: s?.value || "KSP Syariah" });
}
