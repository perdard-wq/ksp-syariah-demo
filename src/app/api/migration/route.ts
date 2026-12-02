import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, hashPassword } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import { importOpeningBalances, migrationItemSchema } from "@/lib/services/migration";
import { demoBlocked } from "@/lib/demo";

const migrationSchema = z.object({
  items: z.array(migrationItemSchema).min(1).max(2000),
});

export async function POST(req: NextRequest) {
  const demo = demoBlocked("Impor data");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["SEKRETARIS", "BENDAHARA"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = migrationSchema.safeParse(await req.json());
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const row = typeof issue?.path[1] === "number" ? `Baris ${issue.path[1] + 1}` : "Data";
    const field = issue?.path[2] ? ` kolom ${String(issue.path[2])}` : "";
    return NextResponse.json({ error: `${row}${field}: ${issue?.message ?? "format tidak valid"}` }, { status: 400 });
  }

  try {
    const defaultPasswordHash = await hashPassword("ksp12345");
    const summary = await prisma.$transaction(
      (tx) => importOpeningBalances(tx, { actor: user, items: parsed.data.items, defaultPasswordHash }),
      LONG_TX
    );
    return NextResponse.json({ summary }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mengimpor data migrasi");
  }
}
