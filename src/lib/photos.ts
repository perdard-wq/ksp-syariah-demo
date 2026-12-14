import { promises as fs } from "fs";
import path from "path";

/**
 * Foto anggota (data pribadi, UU 27/2022): disimpan di storage/foto-anggota/<memberId>.<jpg|png>,
 * di luar public/, disajikan lewat API wajib login dengan pembatasan akses.
 * Keberadaan & versi foto dibaca dari berkas (tanpa kolom DB), versi = waktu ubah berkas.
 */
export const MEMBER_PHOTO_DIR = path.join(process.cwd(), "storage", "foto-anggota");
export const MEMBER_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

/** Deteksi jenis gambar dari isi berkas (bukan nama/ekstensi). SVG/GIF/lainnya ditolak. */
export function sniffImage(b: Buffer): "png" | "jpg" | null {
  if (b.length > 8 && b[0] === 0x89 && b.subarray(1, 4).toString("latin1") === "PNG") return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  return null;
}

/**
 * Buang metadata dari gambar: JPEG → segmen APP1–APP15 (EXIF/GPS/XMP/IPTC) & komentar;
 * PNG → chunk teks/EXIF/waktu. Piksel tidak diubah. Foto HP sering memuat lokasi GPS.
 */
export function stripImageMetadata(b: Buffer, type: "png" | "jpg"): Buffer {
  if (type === "jpg") {
    const out: Buffer[] = [b.subarray(0, 2)];
    let i = 2;
    while (i + 4 <= b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xda) { out.push(b.subarray(i)); return Buffer.concat(out); } // SOS: sisa = data gambar
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      const seg = b.subarray(i, i + 2 + len);
      const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
      if (!drop) out.push(seg);
      i += 2 + len;
    }
    return b; // struktur tak dikenal → kembalikan apa adanya (tetap tervalidasi sebagai JPEG)
  }
  const DROP = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME"]);
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const name = b.subarray(i + 4, i + 8).toString("latin1");
    const chunk = b.subarray(i, i + 12 + len);
    if (!DROP.has(name)) out.push(chunk);
    i += 12 + len;
    if (name === "IEND") break;
  }
  return Buffer.concat(out);
}

const validId = (id: string) => ID_RE.test(id);

async function findPhoto(memberId: string) {
  if (!validId(memberId)) return null;
  for (const ext of ["jpg", "png"] as const) {
    const p = path.join(MEMBER_PHOTO_DIR, `${memberId}.${ext}`);
    const st = await fs.stat(p).catch(() => null);
    if (st) return { path: p, ext, v: String(Math.floor(st.mtimeMs)) };
  }
  return null;
}

/** Peta memberId → versi foto, untuk daftar anggota (satu kali baca folder). */
export async function memberPhotoVersions(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const names = await fs.readdir(MEMBER_PHOTO_DIR).catch(() => [] as string[]);
  await Promise.all(
    names.map(async (n) => {
      const m = n.match(/^([A-Za-z0-9_-]{6,64})\.(jpg|png)$/);
      if (!m) return;
      const st = await fs.stat(path.join(MEMBER_PHOTO_DIR, n)).catch(() => null);
      if (st) map.set(m[1], String(Math.floor(st.mtimeMs)));
    })
  );
  return map;
}

export async function memberPhotoVersion(memberId: string) {
  return (await findPhoto(memberId))?.v ?? null;
}

export async function readMemberPhoto(memberId: string): Promise<{ data: Buffer; type: string } | null> {
  const f = await findPhoto(memberId);
  if (!f) return null;
  const data = await fs.readFile(f.path).catch(() => null);
  return data ? { data, type: f.ext === "png" ? "image/png" : "image/jpeg" } : null;
}

/** Simpan foto (sudah divalidasi & dibersihkan); berkas jenis lain milik anggota yang sama dihapus. */
export async function writeMemberPhoto(memberId: string, bytes: Buffer, ext: "png" | "jpg") {
  if (!validId(memberId)) throw new Error("ID anggota tidak valid");
  await fs.mkdir(MEMBER_PHOTO_DIR, { recursive: true });
  for (const e of ["jpg", "png"]) if (e !== ext) await fs.rm(path.join(MEMBER_PHOTO_DIR, `${memberId}.${e}`), { force: true });
  await fs.writeFile(path.join(MEMBER_PHOTO_DIR, `${memberId}.${ext}`), bytes);
}

export async function deleteMemberPhoto(memberId: string) {
  if (!validId(memberId)) return false;
  let found = false;
  for (const e of ["jpg", "png"]) {
    const p = path.join(MEMBER_PHOTO_DIR, `${memberId}.${e}`);
    if (await fs.stat(p).catch(() => null)) { found = true; await fs.rm(p, { force: true }); }
  }
  return found;
}
