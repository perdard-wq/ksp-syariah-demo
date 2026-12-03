import crypto from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";

export const dynamic = "force-dynamic";

const DOC_DIR = path.join(process.cwd(), "storage", "dokumentasi");
const CATEGORIES = ["APPROVAL", "PENCAIRAN", "VERIFIKASI", "RAPAT", "KEGIATAN", "BUKTI_TRANSAKSI", "LAINNYA"];
const MAX_FILES = 10;
const MAX_BYTES = 10 * 1024 * 1024;
const VIEW = ["BENDAHARA", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "PENGAWAS"] as const;
const UPLOAD = ["KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "VERIFIKATUR"] as const; // semua pengurus; Pengawas hanya baca

/** Deteksi tipe dari isi file (bukan dari nama/ekstensi). */
function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

/** GET /api/documents?category=… — daftar dokumentasi (pengurus & pengawas). */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, [...VIEW])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const category = req.nextUrl.searchParams.get("category");
  const documents = await prisma.activityDocument.findMany({
    where: category && CATEGORIES.includes(category) ? { category } : {},
    include: { files: { select: { id: true, originalName: true, mimeType: true, size: true } } },
    orderBy: [{ activityDate: "desc" }, { createdAt: "desc" }],
    take: 300,
  });
  return NextResponse.json({ documents });
}

/** POST multipart — unggah bukti dokumentasi (Bendahara/Sekretaris/Verifikatur). */
export async function POST(req: NextRequest) {
  const demo = demoBlocked("Unggah dokumentasi");
  if (demo) return demo;
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, [...UPLOAD])) {
    return NextResponse.json({ error: "Hanya pengurus yang dapat mengunggah dokumentasi (Pengawas: hanya melihat)" }, { status: 403 });
  }
  const form = await req.formData();
  const category = String(form.get("category") ?? "");
  const title = String(form.get("title") ?? "").trim();
  const activityDate = String(form.get("activityDate") ?? "");
  const description = String(form.get("description") ?? "").trim();
  const relatedRef = String(form.get("relatedRef") ?? "").trim();
  const cashTransactionId = String(form.get("cashTransactionId") ?? "").trim() || null;
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);

  if (!CATEGORIES.includes(category)) return NextResponse.json({ error: "Kategori tidak valid" }, { status: 400 });
  if (title.length < 3 || title.length > 200) return NextResponse.json({ error: "Judul 3–200 karakter" }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(activityDate)) return NextResponse.json({ error: "Tanggal kegiatan wajib diisi" }, { status: 400 });
  if (files.length === 0) return NextResponse.json({ error: "Lampirkan minimal 1 file (foto/PDF)" }, { status: 400 });
  if (files.length > MAX_FILES) return NextResponse.json({ error: `Maksimal ${MAX_FILES} file per dokumentasi` }, { status: 400 });
  if (cashTransactionId) {
    if (category !== "BUKTI_TRANSAKSI") return NextResponse.json({ error: "Bukti transaksi kas harus berkategori BUKTI_TRANSAKSI" }, { status: 400 });
    if (!(await prisma.cashTransaction.findUnique({ where: { id: cashTransactionId }, select: { id: true } }))) {
      return NextResponse.json({ error: "Transaksi kas tidak ditemukan" }, { status: 400 });
    }
  }

  const prepared: Array<{ name: string; buf: Buffer; mime: string; ext: string; sha256: string }> = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) return NextResponse.json({ error: `${f.name}: melebihi 10 MB` }, { status: 400 });
    const buf = Buffer.from(await f.arrayBuffer());
    const t = sniff(buf);
    if (!t) return NextResponse.json({ error: `${f.name}: hanya JPG, PNG, WEBP, atau PDF yang diterima` }, { status: 400 });
    prepared.push({ name: f.name.slice(0, 150), buf, ...t, sha256: crypto.createHash("sha256").update(buf).digest("hex") });
  }

  const dir = path.join(DOC_DIR, activityDate.slice(0, 4));
  await fs.mkdir(dir, { recursive: true });
  const stored: Array<{ originalName: string; storedName: string; mimeType: string; size: number; sha256: string }> = [];
  for (const p of prepared) {
    const storedName = `${activityDate.slice(0, 4)}/${crypto.randomUUID()}.${p.ext}`;
    await fs.writeFile(path.join(DOC_DIR, storedName), p.buf);
    stored.push({ originalName: p.name, storedName, mimeType: p.mime, size: p.buf.length, sha256: p.sha256 });
  }

  const doc = await prisma.$transaction(async (tx) => {
    const d = await tx.activityDocument.create({
      data: {
        category,
        title,
        activityDate: new Date(`${activityDate}T12:00:00`),
        description: description || null,
        relatedRef: relatedRef || null,
        cashTransactionId,
        uploadedById: user.id,
        uploaderName: user.fullName,
        uploaderRole: user.roles.filter((r) => r !== "ANGGOTA").join(", "),
        files: { create: stored },
      },
    });
    await logAudit(tx, {
      userId: user.id,
      role: user.roles.join(","),
      action: "UPLOAD_DOCUMENTATION",
      entityType: "ActivityDocument",
      entityId: d.id,
      details: { category, title, files: stored.map((s) => ({ name: s.originalName, sha256: s.sha256 })) },
    });
    return d;
  });
  return NextResponse.json({ document: doc }, { status: 201 });
}
