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
}

export const OFFICER_ROLES: AppRole[] = [
  "SEKRETARIS",
  "VERIFIKATUR",
  "KETUA",
  "WAKIL_KETUA",
  "BENDAHARA",
  "PENGAWAS",
];

export function hasAnyRole(user: SessionUser | null, allowed: AppRole[]): boolean {
  if (!user) return false;
  if (user.roles.includes("ADMIN")) return true;
  return user.roles.some((r) => allowed.includes(r));
}
