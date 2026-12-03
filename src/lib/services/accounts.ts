import { Prisma } from "@prisma/client";
import { generateTempPassword, hashPassword } from "../auth";
import { logAudit } from "../audit";
import { ADMIN_INCOMPATIBLE, hasOwnRole as hasAnyRole, type AppRole, type SessionUser } from "../roles";
import { badRequest, forbidden, notFound } from "./errors";

type Tx = Prisma.TransactionClient;

export const ASSIGNABLE_ROLES: AppRole[] = ["ANGGOTA", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS", "ADMIN"];

const audit = (tx: Tx, actor: SessionUser, action: string, entityId: string | null, details: Record<string, unknown>) =>
  logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action, entityType: "User", entityId, details });

/**
 * Buat akun login untuk anggota yang belum punya akun (username = NIP, peran ANGGOTA),
 * masing-masing dengan password sementara acak yang WAJIB diganti saat login pertama.
 * Password sementara hanya dikembalikan sekali (tidak disimpan dalam bentuk asli).
 */
export async function bulkCreateMemberAccounts(tx: Tx, actor: SessionUser, memberIds?: string[]) {
  if (!hasAnyRole(actor, ["SEKRETARIS", "ADMIN"])) throw forbidden("Hanya Admin/Sekretaris yang dapat membuat akun");
  const members = await tx.member.findMany({
    where: {
      status: { not: "INACTIVE" },
      user: null,
      NOT: { employeeId: { startsWith: "BELUM-NIP" } },
      ...(memberIds?.length ? { id: { in: memberIds } } : {}),
    },
    orderBy: { memberNumber: "asc" },
  });
  const created: Array<{ memberNumber: string; fullName: string; username: string; tempPassword: string }> = [];
  const skipped: string[] = [];
  for (const m of members) {
    if (await tx.user.findUnique({ where: { username: m.employeeId } })) {
      skipped.push(`${m.memberNumber} ${m.fullName}: username ${m.employeeId} sudah dipakai`);
      continue;
    }
    const tempPassword = generateTempPassword();
    await tx.user.create({
      data: {
        username: m.employeeId,
        fullName: m.fullName,
        passwordHash: await hashPassword(tempPassword),
        mustChangePassword: true,
        memberId: m.id,
        roles: { create: [{ role: "ANGGOTA" }] },
      },
    });
    created.push({ memberNumber: m.memberNumber, fullName: m.fullName, username: m.employeeId, tempPassword });
  }
  await audit(tx, actor, "BULK_CREATE_ACCOUNTS", null, { created: created.length, usernames: created.map((c) => c.username), skipped });
  return { created, skipped };
}

export type AccountAction = "RESET_PASSWORD" | "UNLOCK" | "DEACTIVATE" | "ACTIVATE" | "SET_ROLES";

export async function accountAction(tx: Tx, actor: SessionUser, userId: string, action: AccountAction, roles?: string[]) {
  if (!hasAnyRole(actor, ["SEKRETARIS", "ADMIN"])) throw forbidden("Hanya Admin/Sekretaris yang dapat mengelola akun");
  const target = await tx.user.findUnique({ where: { id: userId }, include: { roles: true } });
  if (!target) throw notFound("Akun tidak ditemukan");
  const targetIsAdmin = target.roles.some((r) => r.role === "ADMIN");
  const actorIsAdmin = actor.roles.includes("ADMIN");
  if (targetIsAdmin && !actorIsAdmin) throw forbidden("Akun Admin hanya dapat dikelola oleh Admin");

  if (action === "RESET_PASSWORD") {
    if (target.id === actor.id) throw badRequest("Untuk akun sendiri gunakan menu Ganti Password");
    const tempPassword = generateTempPassword();
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null, sessionVersion: { increment: 1 } },
    });
    await audit(tx, actor, "RESET_PASSWORD", userId, { username: target.username });
    return { tempPassword };
  }
  if (action === "UNLOCK") {
    await tx.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null } });
    await audit(tx, actor, "UNLOCK_ACCOUNT", userId, { username: target.username });
    return {};
  }
  if (action === "DEACTIVATE" || action === "ACTIVATE") {
    if (target.id === actor.id) throw badRequest("Tidak dapat menonaktifkan akun sendiri");
    await tx.user.update({
      where: { id: userId },
      data: action === "DEACTIVATE" ? { isActive: false, sessionVersion: { increment: 1 } } : { isActive: true },
    });
    await audit(tx, actor, action === "DEACTIVATE" ? "DEACTIVATE_ACCOUNT" : "ACTIVATE_ACCOUNT", userId, { username: target.username });
    return {};
  }

  // SET_ROLES — hanya Admin (penetapan pengurus mengikuti hasil RAT / SK)
  if (!actorIsAdmin) throw forbidden("Penetapan peran pengurus hanya dapat dilakukan Admin");
  const list = [...new Set(roles ?? [])];
  if (list.some((r) => !ASSIGNABLE_ROLES.includes(r as AppRole))) throw badRequest("Peran tidak dikenal");
  if (target.id === actor.id && !list.includes("ADMIN")) throw badRequest("Tidak dapat mencabut peran Admin dari akun sendiri");
  if (list.includes("ADMIN") && list.some((r) => ADMIN_INCOMPATIBLE.includes(r as AppRole))) {
    throw badRequest("Pemisahan tugas: peran Admin tidak boleh digabung dengan peran pengurus/pengawas. Gunakan akun terpisah.");
  }
  if (target.id === actor.id && list.some((r) => r !== "ADMIN" && r !== "ANGGOTA")) throw badRequest("Tidak dapat memberi peran pengurus kepada akun sendiri");
  if (target.memberId && !list.includes("ANGGOTA")) list.push("ANGGOTA");
  if (list.length === 0) throw badRequest("Minimal satu peran");
  const before = target.roles.map((r) => r.role);
  await tx.userRole.deleteMany({ where: { userId } });
  await tx.userRole.createMany({ data: list.map((role) => ({ userId, role })) });
  await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } }); // peran baru berlaku setelah login ulang
  await audit(tx, actor, "SET_ROLES", userId, { username: target.username, before, after: list });
  return { roles: list };
}
