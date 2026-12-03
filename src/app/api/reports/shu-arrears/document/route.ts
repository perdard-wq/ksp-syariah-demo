import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";

export const dynamic = "force-dynamic";

/** Lampiran PDF notulen/berita acara/keputusan RAT untuk SHU tertunda. Disimpan di luar public/ dan hanya diunduh lewat API (wajib login). */
const DIR = path.join(process.cwd(), "storage", "shu-arrears");
const MAX_BYTES = 10 * 1024 * 1024;
const VIEW_ROLES = ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS"] as const;

function stored(name: string | null | undefined) {
  if (!name) return null;
  const base = path.basename(name);
  if (!/^shu-ba-\d{4}-\d+\.pdf$/.test(base)) return null;
  const full = path.join(DIR, base);
  return full.startsWith(DIR) ? full : null;
}

/** GET /api/reports/shu-arrears/document?year=2024 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, [...VIEW_ROLES])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const year = Number(req.nextUrl.searchParams.get("year"));
  const b = Number.isInteger(year) ? await prisma.shuArrearBatch.findUnique({ where: { year } }) : null;
  const file = stored(b?.documentFile);
  if (!b || !file) return NextResponse.json({ error: "Dokumen belum diunggah" }, { status: 404 });
  try {
    const data = await fs.readFile(file);
    const name = (b.documentName || `Berita-Acara-SHU-${year}.pdf`).replace(/[^\w.\- ]/g, "_");
    return new NextResponse(new Uint8Array(data), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"`, "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Berkas tidak ditemukan di server" }, { status: 404 });
  }
}

/** POST (multipart: year, file) — unggah PDF dasar penetapan (Ketua/Bendahara/Sekretaris). Tidak bisa diganti setelah disetujui Pengawas. */
export async function POST(req: NextRequest) {
  const demo = demoBlocked("Unggah dokumen");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["KETUA", "BENDAHARA", "SEKRETARIS"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const form = await req.formData();
  const year = Number(form.get("year"));
  const file = form.get("file");
  if (!Number.isInteger(year)) return NextResponse.json({ error: "Tahun buku tidak valid" }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: "Pilih file PDF" }, { status: 400 });
  if (file.size === 0 || file.size > MAX_BYTES) return NextResponse.json({ error: "Ukuran file harus antara 1 byte dan 10 MB" }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return NextResponse.json({ error: "File bukan PDF yang valid" }, { status: 400 });

  const b = await prisma.shuArrearBatch.findUnique({ where: { year } });
  if (!b) return NextResponse.json({ error: `SHU tertunda ${year} belum dicatat` }, { status: 400 });
  if (b.basisType === "BERITA_ACARA" && b.approvalStatus === "DISETUJUI" && b.documentFile) {
    return NextResponse.json({ error: "Dokumen sudah disetujui Pengawas dan tidak dapat diganti" }, { status: 400 });
  }
  await fs.mkdir(DIR, { recursive: true });
  const name = `shu-ba-${year}-${Date.now()}.pdf`;
  await fs.writeFile(path.join(DIR, name), bytes);
  const old = stored(b.documentFile);
  await prisma.$transaction(async (tx) => {
    await tx.shuArrearBatch.update({ where: { id: b.id }, data: { documentFile: name, documentName: file.name.slice(0, 150) } });
    await logAudit(tx, { userId: user.id, role: user.roles.join(","), action: "UPLOAD_SHU_ARREAR_DOC", entityType: "ShuArrearBatch", entityId: b.id, details: { year, name: file.name, size: file.size } });
  });
  if (old) await fs.unlink(old).catch(() => {});
  return NextResponse.json({ ok: true });
}
