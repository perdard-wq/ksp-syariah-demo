import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasOwnRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { accountAction } from "@/lib/services/accounts";
import { demoBlocked } from "@/lib/demo";

const schema = z.object({
  action: z.enum(["RESET_PASSWORD", "UNLOCK", "DEACTIVATE", "ACTIVATE", "SET_ROLES"]),
  roles: z.array(z.string()).max(10).optional(),
});

/** POST /api/users/:id — reset password, buka kunci, aktif/nonaktif, atur peran (khusus Admin). */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const demo = demoBlocked("Pengelolaan akun");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, ["SEKRETARIS", "ADMIN"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Aksi tidak valid" }, { status: 400 });
  try {
    const result = await prisma.$transaction((tx) => accountAction(tx, user, id, parsed.data.action, parsed.data.roles));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err, "Gagal memproses akun");
  }
}
