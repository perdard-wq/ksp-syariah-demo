import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { getLoanEligibility } from "@/lib/services/plafon";

/**
 * GET /api/loans/plafon?memberId=...
 * Kelayakan pengajuan per jenis (BARU / PEMBARUAN / DIBLOKIR), plafon pribadi, tenor maks (termasuk batas kontrak),
 * % admin, serta potongan rutin bulanan (wajib sesuai jabatan + sukarela).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const requested = req.nextUrl.searchParams.get("memberId");
  const memberId =
    requested && hasAnyRole(user, ["SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS"])
      ? requested
      : user.memberId;
  if (!memberId) return NextResponse.json({ error: "Akun tidak terhubung dengan data anggota" }, { status: 400 });

  try {
    const eligibility = await getLoanEligibility(prisma, memberId);
    return NextResponse.json({ eligibility, plafon: eligibility.plafon });
  } catch (err) {
    return errorResponse(err, "Gagal menghitung kelayakan pinjaman");
  }
}
