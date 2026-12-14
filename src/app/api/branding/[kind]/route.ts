import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasOwnRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";
import { BRANDING_DIR, BRANDING_KINDS, brandingMaxBytes, readBranding, settingKey, sniffImage, type BrandingKind } from "@/lib/branding";
import { stripImageMetadata } from "@/lib/photos";

export const dynamic = "force-dynamic";

const LABEL: Record<BrandingKind, string> = { logo: "Logo koperasi", stempel: "Stempel koperasi", foto: "Foto koperasi" };
const parseKind = (k: string): BrandingKind | null => ((BRANDING_KINDS as readonly string[]).includes(k) ? (k as BrandingKind) : null);

// GET /api/branding/logo | /api/branding/stempel — gambar (wajib login; stempel tidak pernah publik)
export async function GET(_req: NextRequest, ctx: { params: Promise<{ kind: string }> }) {
  const kind = parseKind((await ctx.params).kind);
  if (!kind) return NextResponse.json({ error: "Tidak ditemukan" }, { status: 404 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const img = await readBranding(kind);
  if (!img) return NextResponse.json({ error: `${LABEL[kind]} belum diunggah` }, { status: 404 });
  return new NextResponse(new Uint8Array(img.data), {
    headers: { "Content-Type": img.type, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
  });
}

// POST (multipart "file") — unggah/ganti; DELETE — hapus. Hanya Ketua/Sekretaris (jabatan sendiri, bukan kuasa).
export async function POST(req: NextRequest, ctx: { params: Promise<{ kind: string }> }) {
  const demo = demoBlocked("Unggah logo/stempel/foto koperasi");
  if (demo) return demo;
  const kind = parseKind((await ctx.params).kind);
  if (!kind) return NextResponse.json({ error: "Tidak ditemukan" }, { status: 404 });
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, ["KETUA", "SEKRETARIS"])) return NextResponse.json({ error: "Hanya Ketua/Sekretaris yang dapat mengunggah logo, stempel, atau foto koperasi" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Pilih berkas gambar PNG/JPG" }, { status: 400 });
  const max = brandingMaxBytes(kind);
  if (file.size === 0 || file.size > max) return NextResponse.json({ error: `Ukuran gambar maksimal ${max / 1024 / 1024} MB` }, { status: 400 });
  const raw = Buffer.from(await file.arrayBuffer());
  const ext = sniffImage(raw);
  if (!ext) return NextResponse.json({ error: "Berkas harus gambar PNG atau JPG (PNG transparan disarankan untuk stempel)" }, { status: 400 });
  const bytes = stripImageMetadata(raw, ext); // buang EXIF/GPS dari foto HP

  await fs.mkdir(BRANDING_DIR, { recursive: true });
  for (const e of ["png", "jpg"]) if (e !== ext) await fs.rm(path.join(BRANDING_DIR, `${kind}.${e}`), { force: true });
  await fs.writeFile(path.join(BRANDING_DIR, `${kind}.${ext}`), bytes);
  const value = `${kind}.${ext}|${Date.now()}`;
  await prisma.$transaction(async (tx) => {
    await tx.cooperativeSetting.upsert({
      where: { key: settingKey(kind) },
      update: { value },
      create: { key: settingKey(kind), value, label: LABEL[kind], description: "Diatur lewat menu Pengaturan > Logo, Stempel & Foto", category: "INTERNAL", valueType: "TEXT" },
    });
    await logAudit(tx, { userId: user.id, role: user.roles.join(","), action: "UPLOAD_BRANDING", entityType: "CooperativeSetting", entityId: settingKey(kind), details: { kind, bytes: bytes.length, type: ext } });
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ kind: string }> }) {
  const demo = demoBlocked("Hapus logo/stempel/foto koperasi");
  if (demo) return demo;
  const kind = parseKind((await ctx.params).kind);
  if (!kind) return NextResponse.json({ error: "Tidak ditemukan" }, { status: 404 });
  const user = await getSessionUser();
  if (!user || !hasOwnRole(user, ["KETUA", "SEKRETARIS"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  for (const e of ["png", "jpg"]) await fs.rm(path.join(BRANDING_DIR, `${kind}.${e}`), { force: true });
  await prisma.$transaction(async (tx) => {
    await tx.cooperativeSetting.deleteMany({ where: { key: settingKey(kind) } });
    await logAudit(tx, { userId: user.id, role: user.roles.join(","), action: "DELETE_BRANDING", entityType: "CooperativeSetting", entityId: settingKey(kind), details: { kind } });
  });
  return NextResponse.json({ ok: true });
}
