import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE_NAME, isHttpsRequest, sessionCookieOptions, signSessionToken, verifyPassword } from "@/lib/auth";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(200),
});

const MAX_FAILS = 5; // per akun
const LOCK_MINUTES = 15;
const IP_WINDOW_MS = 15 * 60 * 1000;
const IP_MAX_ATTEMPTS = 20; // per alamat IP per 15 menit (menahan tebak-tebakan banyak akun)
const ipAttempts = new Map<string, { count: number; since: number }>();
// Hash palsu agar waktu respons sama walau username tidak ada (mencegah tebak username dari lamanya respons)
const DUMMY_HASH = bcrypt.hashSync("akun-tidak-ada", 10);

function clientIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "lokal";
}

async function audit(userId: string | null, action: string, details: Record<string, unknown>) {
  await prisma.auditLog.create({ data: { userId, role: "-", action, entityType: "Auth", detailsJson: JSON.stringify(details) } }).catch(() => {});
}

const GENERIC = "Username atau password salah";

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const now = Date.now();
  const rec = ipAttempts.get(ip);
  if (rec && now - rec.since < IP_WINDOW_MS && rec.count >= IP_MAX_ATTEMPTS) {
    return NextResponse.json({ error: "Terlalu banyak percobaan login dari perangkat ini. Coba lagi 15 menit lagi." }, { status: 429 });
  }
  const bump = () => {
    const r = ipAttempts.get(ip);
    if (!r || now - r.since >= IP_WINDOW_MS) ipAttempts.set(ip, { count: 1, since: now });
    else r.count++;
    if (ipAttempts.size > 5000) ipAttempts.clear();
  };

  try {
    const parsed = loginSchema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: "Username dan password wajib diisi" }, { status: 400 });
    const username = parsed.data.username;

    const user = await prisma.user.findUnique({ where: { username }, include: { roles: true } });
    if (!user || !user.isActive) {
      await verifyPassword(parsed.data.password, DUMMY_HASH);
      bump();
      await audit(null, "LOGIN_FAILED", { username, ip, reason: user ? "nonaktif" : "tidak dikenal" });
      return NextResponse.json({ error: GENERIC }, { status: 401 });
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > now) {
      bump();
      const minutes = Math.ceil((user.lockedUntil.getTime() - now) / 60000);
      return NextResponse.json({ error: `Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit atau hubungi Admin/Sekretaris.` }, { status: 423 });
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      bump();
      const fails = user.failedLoginCount + 1;
      const lock = fails >= MAX_FAILS;
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: lock ? 0 : fails, lockedUntil: lock ? new Date(now + LOCK_MINUTES * 60000) : null },
      });
      await audit(user.id, lock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED", { username, ip, fails });
      return NextResponse.json({ error: lock ? `Akun dikunci ${LOCK_MINUTES} menit karena ${MAX_FAILS} kali salah password.` : GENERIC }, { status: lock ? 423 : 401 });
    }

    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await audit(user.id, "LOGIN_SUCCESS", { ip });

    const res = NextResponse.json({
      user: { id: user.id, username: user.username, fullName: user.fullName, mustChangePassword: user.mustChangePassword },
    });
    res.cookies.set(SESSION_COOKIE_NAME, signSessionToken(user.id, user.sessionVersion), sessionCookieOptions(isHttpsRequest(req)));
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server" }, { status: 500 });
  }
}
