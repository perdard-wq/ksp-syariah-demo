import { NextResponse } from "next/server";

/**
 * Mode demo publik (mis. dipajang di hosting komunitas dengan data dummy).
 * Aktif bila env DEMO_MODE=1 saat server berjalan. Fitur yang bisa disalahgunakan pengunjung
 * (unggah file, unduh backup, kelola akun/password, impor data) dimatikan; data direset berkala.
 */
export const isDemoMode = () => process.env.DEMO_MODE === "1";

/** Kembalikan respons 403 bila mode demo aktif, atau null bila boleh lanjut. */
export function demoBlocked(feature: string) {
  if (!isDemoMode()) return null;
  return NextResponse.json({ error: `${feature} dinonaktifkan pada mode demo (data dummy).` }, { status: 403 });
}
