import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canView, getSessionUser } from "@/lib/auth";
import { buildKinerja } from "@/lib/services/kinerja";

export const dynamic = "force-dynamic";

// GET /api/kinerja?year=2026 — indikator kinerja koperasi (agregat, tanpa data per anggota)
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, ["KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const now = new Date();
  const y = Number(req.nextUrl.searchParams.get("year") || now.getFullYear());
  if (!Number.isInteger(y) || y < 2000 || y > now.getFullYear()) return NextResponse.json({ error: "Tahun tidak valid" }, { status: 400 });
  try {
    return NextResponse.json(await buildKinerja(prisma, { year: y, now }), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("Kinerja error:", e);
    return NextResponse.json({ error: "Gagal menghitung kinerja" }, { status: 500 });
  }
}
