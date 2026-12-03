import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canView, getSessionUser, hasOwnRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { loadKinerjaParams } from "@/lib/services/kinerja";
import { KINERJA_PARAM_KEY, PARAM_DEFS, TARGET_DEFS, validateRule, type KinerjaParams, type Rule } from "@/lib/kinerjaParams";

export const dynamic = "force-dynamic";

const VIEW = ["KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "PENGAWAS"] as const;
const EDIT = ["KETUA", "BENDAHARA", "SEKRETARIS"] as const;

// GET — ambang & target yang berlaku (Pengawas/Admin: lihat saja)
export async function GET() {
  const user = await getSessionUser();
  if (!canView(user, [...VIEW])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = await loadKinerjaParams(prisma);
  return NextResponse.json({ params, canEdit: hasOwnRole(user, [...EDIT]) }, { headers: { "Cache-Control": "no-store" } });
}

const num = z.number().finite();
const ruleSchema = z.object({ kind: z.enum(["min", "max", "range"]), good: num, fair: num, goodHi: num.optional(), fairHi: num.optional() });
const bodySchema = z.object({
  rules: z.record(z.string(), ruleSchema).optional(),
  year: z.number().int().min(2000).max(2100).optional(),
  targets: z.record(z.string(), z.number().finite().min(0).max(1e13).nullable()).optional(),
  resetRules: z.boolean().optional(),
});

// PUT — simpan ambang (seluruh indikator) dan/atau target satu tahun. Hanya Ketua/Bendahara/Sekretaris (jabatan sendiri).
export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, [...EDIT])) return NextResponse.json({ error: "Hanya Ketua/Bendahara/Sekretaris yang dapat mengubah parameter kinerja" }, { status: 403 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Format parameter tidak valid" }, { status: 400 });
  const body = parsed.data;

  const current = await loadKinerjaParams(prisma);
  const next: KinerjaParams = { rules: { ...current.rules }, targets: { ...current.targets } };
  const changes: string[] = [];

  if (body.resetRules) {
    for (const d of PARAM_DEFS) next.rules[d.key] = { ...d.rule };
    changes.push("ambang dikembalikan ke rekomendasi");
  } else if (body.rules) {
    for (const [key, r] of Object.entries(body.rules)) {
      const def = PARAM_DEFS.find((d) => d.key === key);
      if (!def) return NextResponse.json({ error: `Indikator tidak dikenal: ${key}` }, { status: 400 });
      const rule: Rule = def.rule.kind === "range" ? { kind: def.rule.kind, good: r.good, fair: r.fair, goodHi: r.goodHi, fairHi: r.fairHi } : { kind: def.rule.kind, good: r.good, fair: r.fair };
      const err = validateRule(def, rule);
      if (err) return NextResponse.json({ error: err }, { status: 400 });
      if (JSON.stringify(current.rules[key]) !== JSON.stringify(rule)) changes.push(`${def.label}: ${JSON.stringify(current.rules[key])} → ${JSON.stringify(rule)}`);
      next.rules[key] = rule;
    }
  }

  if (body.targets) {
    if (!body.year) return NextResponse.json({ error: "Tahun target wajib diisi" }, { status: 400 });
    const y = String(body.year);
    const set: Record<string, number> = {};
    for (const [k, v] of Object.entries(body.targets)) {
      if (!TARGET_DEFS.some((t) => t.key === k)) return NextResponse.json({ error: `Target tidak dikenal: ${k}` }, { status: 400 });
      if (v && v > 0) set[k] = Math.round(v);
    }
    if (JSON.stringify(current.targets[y] ?? {}) !== JSON.stringify(set)) changes.push(`target ${y}: ${JSON.stringify(set)}`);
    if (Object.keys(set).length) next.targets[y] = set;
    else delete next.targets[y];
  }

  if (!changes.length) return NextResponse.json({ ok: true, params: next, unchanged: true });
  await prisma.$transaction(async (tx) => {
    await tx.cooperativeSetting.upsert({
      where: { key: KINERJA_PARAM_KEY },
      update: { value: JSON.stringify(next) },
      create: { key: KINERJA_PARAM_KEY, value: JSON.stringify(next), label: "Parameter & target kinerja", description: "Diatur lewat menu Kinerja Koperasi", category: "INTERNAL", valueType: "TEXT" },
    });
    await logAudit(tx, { userId: user.id, role: user.roles.join(","), action: "UPDATE_KINERJA_PARAM", entityType: "CooperativeSetting", entityId: KINERJA_PARAM_KEY, details: { changes: changes.slice(0, 40) } });
  });
  return NextResponse.json({ ok: true, params: next });
}
