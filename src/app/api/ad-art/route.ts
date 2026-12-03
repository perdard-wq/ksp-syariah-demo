import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasOwnRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";

export const dynamic = "force-dynamic";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads");
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Berkas disimpan di public/uploads/, tetapi diunduh melalui GET /api/ad-art
 * (wajib login) — file yang ditambahkan ke public/ setelah `next build` tidak
 * otomatis disajikan oleh server produksi.
 */
function resolveStoredFile(storedName: string): string | null {
  const base = path.basename(storedName);
  if (!/^ad-art-[\w.-]+\.pdf$/.test(base)) return null;
  const full = path.join(UPLOAD_DIR, base);
  return full.startsWith(UPLOAD_DIR) ? full : null;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [urlRow, nameRow] = await Promise.all([
    prisma.cooperativeSetting.findUnique({ where: { key: "adArtDocumentUrl" } }),
    prisma.cooperativeSetting.findUnique({ where: { key: "adArtDocumentName" } }),
  ]);
  const file = urlRow?.value ? resolveStoredFile(urlRow.value) : null;
  if (!file) return NextResponse.json({ error: "Dokumen AD/ART belum diunggah" }, { status: 404 });

  try {
    const data = await fs.readFile(file);
    const downloadName = (nameRow?.value || "AD-ART-Koperasi.pdf").replace(/[^\w.\- ]/g, "_");
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${downloadName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Berkas AD/ART tidak ditemukan di server" }, { status: 404 });
  }
}

export async function POST(req: NextRequest) {
  const demo = demoBlocked("Unggah AD/ART");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, ["KETUA", "SEKRETARIS"])) {
    return NextResponse.json({ error: "Hanya Ketua/Sekretaris yang dapat mengunggah AD/ART" }, { status: 403 });
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Pilih file PDF terlebih dahulu" }, { status: 400 });
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "Ukuran file harus antara 1 byte dan 10 MB" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return NextResponse.json({ error: "File bukan PDF yang valid" }, { status: 400 });
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const storedName = `ad-art-${Date.now()}.pdf`;
  await fs.writeFile(path.join(UPLOAD_DIR, storedName), bytes);

  const originalName = file.name.slice(0, 120) || "AD-ART.pdf";
  const previous = await prisma.cooperativeSetting.findUnique({ where: { key: "adArtDocumentUrl" } });

  await prisma.$transaction(async (tx) => {
    for (const [key, value, label] of [
      ["adArtDocumentUrl", `/uploads/${storedName}`, "Dokumen AD/ART (PDF)"],
      ["adArtDocumentName", originalName, "Nama File AD/ART"],
    ] as const) {
      await tx.cooperativeSetting.upsert({
        where: { key },
        update: { value },
        create: { key, value, label, description: "Diisi otomatis saat upload AD/ART", category: "UMUM", valueType: "TEXT" },
      });
    }
    await logAudit(tx, {
      userId: user.id,
      role: user.roles.join(","),
      action: "UPLOAD_AD_ART",
      entityType: "CooperativeSetting",
      details: { storedName, originalName, size: file.size, previous: previous?.value || null },
    });
  });

  return NextResponse.json({ ok: true, url: `/uploads/${storedName}`, name: originalName }, { status: 201 });
}
