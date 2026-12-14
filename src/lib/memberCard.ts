import { createHmac, timingSafeEqual } from "crypto";
import { getSecret } from "./auth";

/**
 * Kode verifikasi Kartu Tanda Anggota (QR "TTE").
 * Bentuk: `<memberId>.<yyyymmdd terbit>.<tanda tangan HMAC-SHA256, 22 karakter base64url>`.
 * Kunci diturunkan dari SESSION_SECRET dengan label khusus kartu, jadi tidak bisa dipakai sebagai sesi.
 * Ini tanda tangan elektronik TIDAK tersertifikasi (bukan PSrE/BSrE): membuktikan kartu diterbitkan
 * aplikasi koperasi ini dan belum diubah, lalu status terkini dicek di halaman verifikasi.
 */
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const DATE_RE = /^\d{8}$/;

function sign(payload: string): string {
  const key = createHmac("sha256", getSecret()).update("ksp-kartu-anggota-v1").digest();
  return createHmac("sha256", key).update(payload).digest("base64url").slice(0, 22);
}

export function cardDateStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

export function makeCardToken(memberId: string, issuedAt: Date): string {
  const payload = `${memberId}.${cardDateStamp(issuedAt)}`;
  return `${payload}.${sign(payload)}`;
}

/** null bila bentuk salah atau tanda tangan tidak cocok. */
export function verifyCardToken(token: string): { memberId: string; issuedAt: Date } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [memberId, stamp, sig] = parts;
  if (!ID_RE.test(memberId) || !DATE_RE.test(stamp) || sig.length !== 22) return null;
  const expected = Buffer.from(sign(`${memberId}.${stamp}`));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const issuedAt = new Date(Number(stamp.slice(0, 4)), Number(stamp.slice(4, 6)) - 1, Number(stamp.slice(6, 8)));
  if (Number.isNaN(issuedAt.getTime()) || cardDateStamp(issuedAt) !== stamp) return null;
  return { memberId, issuedAt };
}

/** "Siti Rahmawati" → "Si** Ra*******" untuk halaman verifikasi publik. */
export function maskName(name: string): string {
  return name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .map((w) => (w.length <= 2 ? w : w.slice(0, 2) + "*".repeat(w.length - 2)))
    .join(" ");
}
