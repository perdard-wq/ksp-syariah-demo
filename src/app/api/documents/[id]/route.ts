import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";

const DOC_DIR = path.join(process.cwd(), "storage", "dokumentasi");

/** DELETE — hanya pengunggah, maksimal 24 jam setelah diunggah (koreksi salah unggah). Tercatat di audit log. */
export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const demo = demoBlocked("Hapus dokumentasi");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "VERIFIKATUR"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await context.params;
  const doc = await prisma.activityDocument.findUnique({ where: { id }, include: { files: true } });
  if (!doc) return NextResponse.json({ error: "Dokumentasi tidak ditemukan" }, { status: 404 });
  if (doc.uploadedById !== user.id) return NextResponse.json({ error: "Hanya pengunggah yang dapat menghapus" }, { status: 403 });
  if (Date.now() - doc.createdAt.getTime() > 24 * 3600 * 1000) {
    return NextResponse.json({ error: "Lewat 24 jam: dokumentasi tidak dapat dihapus (jejak audit). Unggah koreksi sebagai dokumentasi baru." }, { status: 400 });
  }
  await prisma.$transaction(async (tx) => {
    await tx.activityDocument.delete({ where: { id } });
    await logAudit(tx, {
      userId: user.id,
      role: user.roles.join(","),
      action: "DELETE_DOCUMENTATION",
      entityType: "ActivityDocument",
      entityId: id,
      details: { title: doc.title, files: doc.files.map((f) => ({ name: f.originalName, sha256: f.sha256 })) },
    });
  });
  for (const f of doc.files) await fs.unlink(path.join(DOC_DIR, f.storedName)).catch(() => {});
  return NextResponse.json({ ok: true });
}
