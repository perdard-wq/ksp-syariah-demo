import crypto from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import type { AppRole, DelegatedRole, SessionUser } from "./roles";

export type { AppRole, SessionUser } from "./roles";
export { canView, hasAnyRole, hasOwnRole, isReviewer, onBehalfNote } from "./roles";

export const SESSION_COOKIE_NAME = "ksp_session";
export const SESSION_HOURS = 12;

export function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET wajib diisi minimal 32 karakter di lingkungan produksi");
    }
    return secret || "ksp-syariah-dev-secret-ganti-di-produksi-2026";
  }
  return secret;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

const COMMON_PASSWORDS = new Set(["ksp12345", "password1", "12345678a", "qwerty123", "admin123", "koperasi1", "bismillah1", "rahasia123"]);

/** Aturan password: min 8 karakter, huruf + angka, bukan password umum/bawaan. */
export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 8) return "Password baru minimal 8 karakter";
  if (pw.length > 100) return "Password terlalu panjang";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Password baru harus mengandung huruf dan angka";
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return "Password terlalu umum atau masih password bawaan; gunakan yang lain";
  return null;
}

/** Password sementara yang mudah dibaca (tanpa huruf/angka mirip seperti O/0, l/1). */
export function generateTempPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (s: string) => s[crypto.randomInt(s.length)];
  return `${pick(letters).toUpperCase()}${Array.from({ length: 4 }, () => pick(letters)).join("")}${Array.from({ length: 4 }, () => pick(digits)).join("")}`;
}

/** Token: userId.versiSesi.kedaluwarsa.hmac — versi sesi berubah → semua token lama tidak berlaku. */
export function signSessionToken(userId: string, sessionVersion: number): string {
  const exp = Date.now() + 1000 * 60 * 60 * SESSION_HOURS;
  const payload = `${userId}.${sessionVersion}.${exp}`;
  const sig = crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { userId: string; version: number } | null {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [userId, verStr, expStr, sig] = parts;
  const exp = Number(expStr);
  const version = Number(verStr);
  if (!userId || !Number.isInteger(version) || Number.isNaN(exp) || Date.now() > exp) return null;
  const expected = crypto.createHmac("sha256", getSecret()).update(`${userId}.${verStr}.${expStr}`).digest("hex");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return { userId, version };
}

/** Opsi cookie sesi: Secure otomatis bila diakses lewat HTTPS (mis. tunnel). */
export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, path: "/", secure, maxAge: 60 * 60 * SESSION_HOURS };
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return new URL(req.url).protocol === "https:";
}

/**
 * Pengguna yang sedang login. Bila wajib ganti password, `roles` dikosongkan sehingga semua API
 * berperan menolak — pengguna hanya bisa mengganti password (lihat /api/auth/change-password).
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const parsed = verifySessionToken(token);
  if (!parsed) return null;

  const user = await prisma.user.findUnique({ where: { id: parsed.userId }, include: { roles: true } });
  if (!user || !user.isActive || user.sessionVersion !== parsed.version) return null;

  const own = user.mustChangePassword ? [] : user.roles.map((r) => r.role as AppRole);
  const delegated = user.mustChangePassword ? [] : await activeDelegations(user.id, own);
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    memberId: user.mustChangePassword ? null : user.memberId,
    roles: [...own, ...delegated.map((d) => d.role)],
    mustChangePassword: user.mustChangePassword,
    delegated,
  };
}

/**
 * Kuasa aktif untuk penerima: status AKTIF, hari ini di dalam masa berlaku, pemberi kuasa masih aktif
 * dan masih memegang jabatan tsb. Penerima ADMIN/PENGAWAS tidak pernah memperoleh kuasa (pemisahan tugas).
 */
async function activeDelegations(userId: string, own: AppRole[]): Promise<DelegatedRole[]> {
  if (own.includes("ADMIN") || own.includes("PENGAWAS")) return [];
  const now = new Date();
  const rows = await prisma.approvalDelegation.findMany({
    where: { toUserId: userId, status: "AKTIF", startDate: { lte: now }, endDate: { gte: now } },
    include: { fromUser: { select: { fullName: true, isActive: true, roles: { select: { role: true } } } } },
    orderBy: { startDate: "asc" },
  });
  const out: DelegatedRole[] = [];
  for (const r of rows) {
    const role = r.role as AppRole;
    if (own.includes(role) || out.some((o) => o.role === role)) continue;
    if (!r.fromUser.isActive || !r.fromUser.roles.some((x) => x.role === role)) continue;
    out.push({ id: r.id, number: r.number, role, fromUserId: r.fromUserId, fromName: r.fromUser.fullName, endDate: r.endDate.toISOString() });
  }
  return out;
}
