import { promises as fs } from "fs";
import path from "path";
import { prisma } from "./prisma";
import { isDemoMode } from "./demo";
import { sniffImage } from "./photos";

export { sniffImage };

/**
 * Logo & stempel koperasi untuk kop dan pengesahan dokumen, serta foto koperasi (kantor/kegiatan) untuk Beranda & Portal.
 * Berkas disimpan di storage/branding (di luar public/, disajikan lewat API wajib login).
 * Nama berkas dicatat di CooperativeSetting kategori INTERNAL (tidak tampil di daftar pengaturan umum).
 */
export const BRANDING_KINDS = ["logo", "stempel", "foto"] as const;
export type BrandingKind = (typeof BRANDING_KINDS)[number];
export const BRANDING_DIR = path.join(process.cwd(), "storage", "branding");
export const BRANDING_MAX_BYTES = 1024 * 1024;
/** Batas ukuran per jenis: foto koperasi boleh lebih besar (sudah diperkecil di browser sebelum diunggah). */
export const brandingMaxBytes = (k: BrandingKind) => (k === "foto" ? 3 * 1024 * 1024 : BRANDING_MAX_BYTES);
const DEMO_DIR = path.join(process.cwd(), "public", "demo-branding");
export const settingKey = (k: BrandingKind) => (k === "logo" ? "brandingLogo" : k === "stempel" ? "brandingStempel" : "brandingFoto");


async function storedName(kind: BrandingKind) {
  const row = await prisma.cooperativeSetting.findUnique({ where: { key: settingKey(kind) } });
  const m = row?.value?.match(/^(logo|stempel|foto)\.(png|jpg)\|(\d+)$/);
  return m && m[1] === kind ? { file: `${m[1]}.${m[2]}`, ext: m[2], v: m[3] } : null;
}

export async function brandingInfo() {
  const out: Record<BrandingKind, { exists: boolean; v: string; demo?: boolean }> = { logo: { exists: false, v: "0" }, stempel: { exists: false, v: "0" }, foto: { exists: false, v: "0" } };
  for (const k of BRANDING_KINDS) {
    const s = await storedName(k);
    if (s) out[k] = { exists: true, v: s.v };
    else if (isDemoMode() && (await fs.stat(path.join(DEMO_DIR, `${k}.png`)).catch(() => null))) out[k] = { exists: true, v: "demo", demo: true };
  }
  return out;
}

export async function readBranding(kind: BrandingKind): Promise<{ data: Buffer; type: string } | null> {
  const s = await storedName(kind);
  try {
    if (s) return { data: await fs.readFile(path.join(BRANDING_DIR, s.file)), type: s.ext === "png" ? "image/png" : "image/jpeg" };
    if (isDemoMode()) return { data: await fs.readFile(path.join(DEMO_DIR, `${kind}.png`)), type: "image/png" };
  } catch {
    /* berkas hilang → anggap belum diunggah */
  }
  return null;
}
