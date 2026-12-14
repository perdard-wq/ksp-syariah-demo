import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { demoBlocked } from "@/lib/demo";
import { MEMBER_PHOTO_MAX_BYTES, deleteMemberPhoto, memberPhotoVersion, readMemberPhoto, sniffImage, stripImageMetadata, writeMemberPhoto } from "@/lib/photos";

export const dynamic = "force-dynamic";

/** Pengurus & Pengawas yang tugasnya perlu mengenali anggota (ADMIN lolos sebagai peninjau hanya-baca lewat canView). */
const VIEW_ROLES = ["SEKRETARIS", "BENDAHARA", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "PENGAWAS"] as const;

// GET /api/members/:id/photo — foto anggota. Anggota hanya fotonya sendiri.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (user.memberId !== id && !canView(user, [...VIEW_ROLES])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  // ?check=1 → hanya versi foto (untuk tampilan), tanpa isi gambar
  if (req.nextUrl.searchParams.get("check")) return NextResponse.json({ v: await memberPhotoVersion(id) }, { headers: { "Cache-Control": "no-store" } });
  const img = await readMemberPhoto(id);
  if (!img) return NextResponse.json({ error: "Foto belum diunggah" }, { status: 404 });
  return new NextResponse(new Uint8Array(img.data), {
    headers: { "Content-Type": img.type, "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff" },
  });
}

/** Ubah/hapus: anggota untuk fotonya sendiri, atau Sekretaris (pengelola data anggota). */
async function authorizeWrite(id: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const self = user.memberId === id;
  if (!self && !hasAnyRole(user, ["SEKRETARIS"])) {
    return { error: NextResponse.json({ error: "Foto hanya dapat diubah oleh anggota yang bersangkutan atau Sekretaris" }, { status: 403 }) };
  }
  const member = await prisma.member.findUnique({ where: { id }, select: { id: true, memberNumber: true, status: true } });
  if (!member) return { error: NextResponse.json({ error: "Anggota tidak ditemukan" }, { status: 404 }) };
  if (member.status === "INACTIVE" && !hasAnyRole(user, ["SEKRETARIS"])) {
    return { error: NextResponse.json({ error: "Keanggotaan sudah berakhir" }, { status: 403 }) };
  }
  return { user, member, self };
}

// POST (multipart "file") — unggah/ganti foto
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const demo = demoBlocked("Unggah foto anggota");
  if (demo) return demo;
  const { id } = await ctx.params;
  const a = await authorizeWrite(id);
  if (a.error) return a.error;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Pilih berkas foto JPG/PNG" }, { status: 400 });
  if (file.size === 0 || file.size > MEMBER_PHOTO_MAX_BYTES) return NextResponse.json({ error: "Ukuran foto maksimal 2 MB" }, { status: 400 });
  const raw = Buffer.from(await file.arrayBuffer());
  const ext = sniffImage(raw);
  if (!ext) return NextResponse.json({ error: "Berkas harus foto JPG atau PNG" }, { status: 400 });
  const bytes = stripImageMetadata(raw, ext); // buang EXIF/GPS

  await writeMemberPhoto(id, bytes, ext);
  await prisma.$transaction((tx) =>
    logAudit(tx, {
      userId: a.user.id,
      role: a.user.roles.join(","),
      action: "UPLOAD_MEMBER_PHOTO",
      entityType: "Member",
      entityId: id,
      details: { memberNumber: a.member.memberNumber, bytes: bytes.length, type: ext, oleh: a.self ? "anggota sendiri" : "Sekretaris" },
    })
  );
  return NextResponse.json({ ok: true });
}

// DELETE — hapus foto (hak anggota atas datanya, UU 27/2022)
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const demo = demoBlocked("Hapus foto anggota");
  if (demo) return demo;
  const { id } = await ctx.params;
  const a = await authorizeWrite(id);
  if (a.error) return a.error;
  const found = await deleteMemberPhoto(id);
  if (found) {
    await prisma.$transaction((tx) =>
      logAudit(tx, {
        userId: a.user.id,
        role: a.user.roles.join(","),
        action: "DELETE_MEMBER_PHOTO",
        entityType: "Member",
        entityId: id,
        details: { memberNumber: a.member.memberNumber, oleh: a.self ? "anggota sendiri" : "Sekretaris" },
      })
    );
  }
  return NextResponse.json({ ok: true });
}
