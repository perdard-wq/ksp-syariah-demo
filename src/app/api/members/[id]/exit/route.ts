import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import { previewExit, processExit } from "@/lib/services/exit";
import { EXIT_REASON_KEYS, type ExitReason } from "@/lib/memberStatus";

/** GET: pratinjau pencairan simpanan pegawai keluar. */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA", "SEKRETARIS", "KETUA", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    return NextResponse.json({ preview: await previewExit(prisma, id) });
  } catch (err) {
    return errorResponse(err, "Gagal menghitung pencairan");
  }
}

const schema = z.object({
  reason: z.enum(EXIT_REASON_KEYS as [ExitReason, ...ExitReason[]]),
  note: z.string().max(300).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** POST: proses pegawai keluar (Bendahara). */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["BENDAHARA"])) {
    return NextResponse.json({ error: "Hanya Bendahara yang dapat memproses pencairan simpanan pegawai keluar" }, { status: 403 });
  }
  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Alasan keluar wajib dipilih" }, { status: 400 });
  if (id === user.memberId) return NextResponse.json({ error: "Konflik kepentingan: tidak dapat memproses diri sendiri" }, { status: 403 });

  try {
    const result = await prisma.$transaction(
      (tx) =>
        processExit(tx, {
          actor: user,
          memberId: id,
          reason: parsed.data.reason,
          note: parsed.data.note,
          at: parsed.data.date ? new Date(`${parsed.data.date}T12:00:00`) : undefined,
        }),
      LONG_TX
    );
    return NextResponse.json({ result });
  } catch (err) {
    return errorResponse(err, "Gagal memproses pegawai keluar");
  }
}
