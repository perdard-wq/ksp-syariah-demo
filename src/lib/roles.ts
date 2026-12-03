// Tipe & helper peran yang aman dipakai di server, client, maupun skrip seed
// (tidak mengimpor next/headers).

export type AppRole =
  | "ANGGOTA"
  | "SEKRETARIS"
  | "VERIFIKATUR"
  | "KETUA"
  | "WAKIL_KETUA"
  | "BENDAHARA"
  | "PENGAWAS"
  | "ADMIN";

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  memberId: string | null;
  roles: AppRole[];
  mustChangePassword?: boolean;
  /** Peran yang diperoleh dari kuasa aktif (sudah ikut tercantum di roles). */
  delegated?: DelegatedRole[];
}

export interface DelegatedRole {
  id: string;
  number: string;
  role: AppRole;
  fromUserId: string;
  fromName: string;
  endDate: string;
}

export const OFFICER_ROLES: AppRole[] = [
  "SEKRETARIS",
  "VERIFIKATUR",
  "KETUA",
  "WAKIL_KETUA",
  "BENDAHARA",
  "PENGAWAS",
];

/**
 * Pemisahan tugas (COSO): ADMIN = administrator SISTEM (akun pengguna, backup, baca audit trail),
 * BUKAN pengurus. ADMIN hanya lolos bila "ADMIN" tercantum eksplisit di daftar peran yang diizinkan,
 * sehingga tidak dapat mencatat transaksi, menyetujui, atau membuka data keuangan anggota.
 */
export function hasAnyRole(user: SessionUser | null, allowed: AppRole[]): boolean {
  if (!user) return false;
  return user.roles.some((r) => allowed.includes(r));
}

/**
 * Hak MELIHAT (GET/laporan). ADMIN diberi akses tinjau hanya-baca ke seluruh menu agar pemilik
 * sistem dapat memeriksa setiap pembaruan aplikasi. Aksi (mencatat/menyetujui/mencairkan) tetap
 * memakai hasAnyRole sehingga ADMIN tetap ditolak.
 */
export function canView(user: SessionUser | null, allowed: AppRole[]): boolean {
  if (!user) return false;
  return user.roles.includes("ADMIN") || hasAnyRole(user, allowed);
}

/** ADMIN tanpa peran pengurus = peninjau hanya-baca */
export const isReviewer = (user: Pick<SessionUser, "roles"> | null) =>
  !!user && user.roles.includes("ADMIN") && user.roles.every((r) => r === "ADMIN" || r === "ANGGOTA");

/** Peran yang tidak boleh digabung dengan ADMIN dalam satu akun (pemisahan tugas). */
export const ADMIN_INCOMPATIBLE: AppRole[] = ["SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS"];

/** Jabatan yang kewenangannya boleh dikuasakan sementara kepada pengurus lain. */
export const DELEGABLE_ROLES: AppRole[] = ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR"];
export const ROLE_LABELS: Record<string, string> = {
  KETUA: "Ketua", WAKIL_KETUA: "Wakil Ketua", SEKRETARIS: "Sekretaris", BENDAHARA: "Bendahara",
  VERIFIKATUR: "Verifikatur", PENGAWAS: "Pengawas", ADMIN: "Admin Sistem", ANGGOTA: "Anggota",
};
export const MAX_DELEGATION_DAYS = 30;

/** Peran yang dimiliki sendiri (bukan dari kuasa). Dipakai untuk hal yang tidak boleh dikuasakan
 *  (kelola akun, backup, pengaturan, memberi kuasa lanjutan). */
export function hasOwnRole(user: SessionUser | null, allowed: AppRole[]): boolean {
  if (!user) return false;
  const viaKuasa = new Set((user.delegated ?? []).map((d) => d.role));
  return user.roles.some((r) => allowed.includes(r) && !viaKuasa.has(r));
}

/** Bila aksi hanya sah karena kuasa, kembalikan keterangan "a.n." untuk dicatat; null bila jabatan sendiri. */
export function onBehalfNote(user: SessionUser, allowed: AppRole[]): string | null {
  if (hasOwnRole(user, allowed)) return null;
  const d = (user.delegated ?? []).find((x) => allowed.includes(x.role));
  return d ? `a.n. ${ROLE_LABELS[d.role] ?? d.role} (${d.fromName}) - Kuasa ${d.number}` : null;
}
