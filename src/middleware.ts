import { NextRequest, NextResponse } from "next/server";

/**
 * Perlindungan CSRF: permintaan yang mengubah data (POST/PUT/PATCH/DELETE) ke /api
 * harus berasal dari halaman aplikasi ini sendiri (header Origin = host aplikasi).
 * Endpoint cron memakai secret, bukan cookie, sehingga dikecualikan.
 */
export function middleware(req: NextRequest) {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/cron/")) return NextResponse.next();

  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {}
    // ALLOWED_HOSTS (opsional, dipisah koma): alamat publik tambahan, mis. ksp.nama-tailnet.ts.net
    const extra = (process.env.ALLOWED_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
    const allowed = originHost !== null && (originHost === host || extra.includes(originHost.toLowerCase()));
    if (!host || !allowed) {
      return NextResponse.json({ error: "Permintaan ditolak (asal tidak sah)" }, { status: 403 });
    }
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
