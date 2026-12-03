import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasOwnRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { SHU_ALLOCATION_KEYS } from "@/lib/settings";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const settings = await prisma.cooperativeSetting.findMany({
    orderBy: [{ category: "asc" }, { key: "asc" }],
  });
  return NextResponse.json({ settings });
}

const updateSchema = z.object({
  updates: z.array(
    z.object({
      key: z.string().min(1),
      value: z.string(),
    })
  ),
});

export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasOwnRole(user, ["KETUA", "SEKRETARIS", "BENDAHARA"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Format pengaturan tidak valid" }, { status: 400 });
  }

  const existing = await prisma.cooperativeSetting.findMany();
  const byKey = new Map(existing.map((s) => [s.key, s]));
  const READ_ONLY = new Set(["adArtDocumentUrl", "adArtDocumentName"]); // diatur lewat upload PDF
  const merged = new Map(existing.map((s) => [s.key, s.value]));

  for (const item of parsed.data.updates) {
    const def = byKey.get(item.key);
    if (!def) return NextResponse.json({ error: `Parameter tidak dikenal: ${item.key}` }, { status: 400 });
    if (READ_ONLY.has(item.key) || def.category === "INTERNAL") continue; // INTERNAL: diatur lewat menu khusus
    if (def.valueType === "NUMBER" || def.valueType === "PERCENT") {
      const n = Number(item.value);
      if (item.value.trim() === "" || Number.isNaN(n) || n < 0) {
        return NextResponse.json({ error: `${def.label}: harus berupa angka ≥ 0` }, { status: 400 });
      }
      if (def.valueType === "PERCENT" && n > 100) {
        return NextResponse.json({ error: `${def.label}: maksimal 100%` }, { status: 400 });
      }
    }
    if (def.valueType === "BOOLEAN" && !["true", "false"].includes(item.value)) {
      return NextResponse.json({ error: `${def.label}: harus true/false` }, { status: 400 });
    }
    merged.set(item.key, item.value);
  }

  const shuTotal = SHU_ALLOCATION_KEYS.reduce((s, k) => s + Number(merged.get(k.key) ?? k.fallback), 0);
  if (Math.round(shuTotal * 100) / 100 !== 100) {
    return NextResponse.json(
      { error: `Total persentase alokasi SHU harus 100% (saat ini ${Math.round(shuTotal * 100) / 100}%)` },
      { status: 400 }
    );
  }

  const updates = parsed.data.updates.filter((u) => !READ_ONLY.has(u.key) && byKey.get(u.key)?.category !== "INTERNAL" && byKey.get(u.key)?.value !== u.value);

  await prisma.$transaction(async (tx) => {
    for (const item of updates) {
      await tx.cooperativeSetting.update({
        where: { key: item.key },
        data: { value: item.value },
      });
    }
    await logAudit(tx, {
      userId: user!.id,
      role: user!.roles.join(","),
      action: "UPDATE_SETTINGS",
      entityType: "CooperativeSetting",
      details: { updates: updates.map((u) => ({ key: u.key, from: byKey.get(u.key)?.value, to: u.value })) },
    });
  });

  const settings = await prisma.cooperativeSetting.findMany({
    orderBy: [{ category: "asc" }, { key: "asc" }],
  });
  return NextResponse.json({ settings });
}
