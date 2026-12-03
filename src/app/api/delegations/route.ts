import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canView, getSessionUser, hasOwnRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { DELEGABLE_ROLES, type AppRole } from "@/lib/roles";
import { actOnDelegation, createDelegation, listDelegations } from "@/lib/services/delegations";

export const dynamic = "force-dynamic";

const VIEWERS: AppRole[] = ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR", "PENGAWAS"];
const PENGURUS: AppRole[] = ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR"];

// GET /api/delegations — daftar kuasa (Ketua/Pengawas/Admin: semua; pengurus lain: yang terkait dirinya)
export async function GET() {
  const user = await getSessionUser();
  if (!user || !canView(user, VIEWERS)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const data = await listDelegations(prisma, user);
    return NextResponse.json({ ...data, me: user.id, delegated: user.delegated ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e, "Gagal memuat kuasa");
  }
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const createSchema = z.object({
  mode: z.enum(["GRANT", "REQUEST"]),
  role: z.enum(DELEGABLE_ROLES as [AppRole, ...AppRole[]]),
  counterpartId: z.string().min(1),
  startDate: dateStr,
  endDate: dateStr,
  reason: z.string().max(300),
});
const actSchema = z.object({ id: z.string().min(1), action: z.enum(["APPROVE", "REJECT", "REVOKE"]), note: z.string().max(300).optional() });
const toDate = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

// POST — beri kuasa (GRANT, langsung aktif) atau ajukan kuasa (REQUEST, menunggu persetujuan pemegang jabatan)
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, PENGURUS)) return NextResponse.json({ error: "Hanya pengurus yang dapat memberi/mengajukan kuasa" }, { status: 403 });
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Data kuasa tidak lengkap" }, { status: 400 });
  try {
    const d = parsed.data;
    const row = await prisma.$transaction((tx) =>
      createDelegation(tx, { actor: user, mode: d.mode, role: d.role, counterpartId: d.counterpartId, startDate: toDate(d.startDate), endDate: toDate(d.endDate), reason: d.reason })
    );
    return NextResponse.json({ ok: true, number: row.number, status: row.status });
  } catch (e) {
    return errorResponse(e, "Gagal menyimpan kuasa");
  }
}

// PATCH — setujui/tolak permohonan, atau cabut kuasa
export async function PATCH(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, PENGURUS)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = actSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Permintaan tidak valid" }, { status: 400 });
  try {
    await prisma.$transaction((tx) => actOnDelegation(tx, { actor: user, ...parsed.data }));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e, "Gagal memproses kuasa");
  }
}
