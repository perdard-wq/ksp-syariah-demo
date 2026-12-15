import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { logAudit } from "@/lib/audit";
import { allowedMode, CALK_SECTION_KEYS, CALK_SECTIONS, type CalkSection } from "@/lib/calk";

const EDITORS = ["BENDAHARA", "SEKRETARIS", "KETUA"] as const;
const keySchema = z.string().regex(/^(\*|BULAN-\d{4}-\d{2}|(TW1|SEM1|TW3|TAHUN)-\d{4}|TANGGAL-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2})$/, "Periode tidak valid");
const sectionSchema = z.enum(CALK_SECTION_KEYS as [CalkSection, ...CalkSection[]]);

const putSchema = z.object({
  periodKey: keySchema,
  section: sectionSchema,
  mode: z.enum(["GANTI", "TAMBAH"]),
  text: z.string().trim().min(3, "Isi catatan minimal 3 huruf").max(4000),
  reason: z.string().trim().min(5, "Alasan perubahan wajib diisi (min. 5 huruf)").max(300),
});

/** PUT /api/reports/calk-notes — simpan/ubah penyesuaian narasi CALK (Bendahara/Sekretaris/Ketua). */
export async function PUT(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(user, [...EDITORS])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = putSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Data tidak valid" }, { status: 400 });
  const d = parsed.data;
  if (!allowedMode(d.section, d.mode)) {
    return NextResponse.json({ error: `Bagian "${CALK_SECTIONS[d.section].title}" berisi angka dari pembukuan; hanya bisa diberi penjelasan tambahan` }, { status: 400 });
  }
  try {
    const note = await prisma.$transaction(async (tx) => {
      const before = await tx.calkNote.findUnique({ where: { periodKey_section: { periodKey: d.periodKey, section: d.section } } });
      const saved = await tx.calkNote.upsert({
        where: { periodKey_section: { periodKey: d.periodKey, section: d.section } },
        create: { ...d, updatedById: user.id, updatedByName: user.fullName },
        update: { mode: d.mode, text: d.text, reason: d.reason, updatedById: user.id, updatedByName: user.fullName },
      });
      await logAudit(tx, {
        userId: user.id, role: user.roles.join(","), action: "UPDATE_CALK_NOTE", entityType: "CalkNote", entityId: saved.id,
        details: { periodKey: d.periodKey, section: d.section, mode: d.mode, reason: d.reason, before: before ? { mode: before.mode, text: before.text } : null, after: d.text },
      });
      return saved;
    });
    return NextResponse.json({ note });
  } catch (err) {
    return errorResponse(err, "Gagal menyimpan catatan CALK");
  }
}

/** DELETE /api/reports/calk-notes?periodKey=..&section=.. — kembalikan ke isi otomatis. */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasAnyRole(user, [...EDITORS])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const pk = keySchema.safeParse(sp.get("periodKey"));
  const sec = sectionSchema.safeParse(sp.get("section"));
  if (!pk.success || !sec.success) return NextResponse.json({ error: "Parameter tidak valid" }, { status: 400 });
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.calkNote.findUnique({ where: { periodKey_section: { periodKey: pk.data, section: sec.data } } });
      if (!before) return;
      await tx.calkNote.delete({ where: { id: before.id } });
      await logAudit(tx, {
        userId: user.id, role: user.roles.join(","), action: "DELETE_CALK_NOTE", entityType: "CalkNote", entityId: before.id,
        details: { periodKey: pk.data, section: sec.data, before: { mode: before.mode, text: before.text } },
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err, "Gagal menghapus catatan CALK");
  }
}
