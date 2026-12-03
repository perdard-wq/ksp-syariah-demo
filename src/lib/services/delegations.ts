import { Prisma, PrismaClient } from "@prisma/client";
import { logAudit, notifyUser } from "../audit";
import { DELEGABLE_ROLES, MAX_DELEGATION_DAYS, ROLE_LABELS, hasAnyRole, hasOwnRole, type AppRole, type SessionUser } from "../roles";
import { badRequest, forbidden, notFound } from "./errors";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

/** Penerima kuasa harus pengurus (bukan Pengawas/Admin) agar fungsi pengawasan & administrasi sistem tetap terpisah. */
const PENGURUS: AppRole[] = ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR"];
const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

export type DelegationView = Awaited<ReturnType<typeof listDelegations>>["items"][number];

/** Status tampilan: AKTIF yang sudah lewat masa berlaku → BERAKHIR; AKTIF yang belum mulai → TERJADWAL. */
export function displayStatus(d: { status: string; startDate: Date; endDate: Date }, now = new Date()) {
  if (d.status !== "AKTIF") return d.status;
  if (now > d.endDate) return "BERAKHIR";
  if (now < d.startDate) return "TERJADWAL";
  return "AKTIF";
}

export async function listDelegations(db: Db, user: SessionUser) {
  const seeAll = hasAnyRole(user, ["KETUA", "PENGAWAS", "ADMIN"]);
  const rows = await db.approvalDelegation.findMany({
    where: seeAll ? {} : { OR: [{ fromUserId: user.id }, { toUserId: user.id }] },
    include: { fromUser: { select: { fullName: true } }, toUser: { select: { fullName: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const now = new Date();
  const users = await db.user.findMany({
    where: { isActive: true, roles: { some: { role: { in: PENGURUS } } } },
    select: { id: true, fullName: true, roles: { select: { role: true } } },
    orderBy: { fullName: "asc" },
  });
  return {
    items: rows.map((r) => ({
      id: r.id, number: r.number, role: r.role, roleLabel: ROLE_LABELS[r.role] ?? r.role,
      fromUserId: r.fromUserId, fromName: r.fromUser.fullName, toUserId: r.toUserId, toName: r.toUser.fullName,
      startDate: r.startDate.toISOString(), endDate: r.endDate.toISOString(), reason: r.reason,
      status: displayStatus(r, now), rawStatus: r.status, requestedBySelf: r.requestedById === r.toUserId,
      decisionNote: r.decisionNote, createdAt: r.createdAt.toISOString(),
    })),
    // calon pemberi/penerima kuasa: pengurus aktif (nama & jabatan saja)
    people: users
      .filter((u) => !u.roles.some((r) => r.role === "ADMIN" || r.role === "PENGAWAS"))
      .map((u) => ({ id: u.id, fullName: u.fullName, roles: u.roles.map((r) => r.role).filter((r) => PENGURUS.includes(r as AppRole)) })),
  };
}

export async function createDelegation(
  tx: Tx,
  p: { actor: SessionUser; mode: "GRANT" | "REQUEST"; role: AppRole; counterpartId: string; startDate: Date; endDate: Date; reason: string; now?: Date }
) {
  const now = p.now ?? new Date();
  const { actor, role } = p;
  if (!DELEGABLE_ROLES.includes(role)) throw badRequest("Jabatan ini tidak dapat dikuasakan");
  if (p.counterpartId === actor.id) throw badRequest("Pemberi dan penerima kuasa tidak boleh orang yang sama");
  const reason = p.reason.trim();
  if (reason.length < 5) throw badRequest("Alasan berhalangan wajib diisi (mis. dinas luar, cuti, sakit)");

  const start = startOfDay(p.startDate);
  const end = endOfDay(p.endDate);
  if (start < startOfDay(now)) throw badRequest("Tanggal mulai tidak boleh sebelum hari ini");
  if (end < start) throw badRequest("Tanggal selesai harus sesudah tanggal mulai");
  const days = Math.round((startOfDay(p.endDate).getTime() - start.getTime()) / DAY) + 1;
  if (days > MAX_DELEGATION_DAYS) throw badRequest(`Masa kuasa paling lama ${MAX_DELEGATION_DAYS} hari; perpanjang dengan kuasa baru bila perlu`);

  const fromUserId = p.mode === "GRANT" ? actor.id : p.counterpartId;
  const toUserId = p.mode === "GRANT" ? p.counterpartId : actor.id;
  const [from, to] = await Promise.all(
    [fromUserId, toUserId].map((id) => tx.user.findUnique({ where: { id }, select: { id: true, fullName: true, isActive: true, roles: { select: { role: true } } } }))
  );
  if (!from || !to || !from.isActive || !to.isActive) throw notFound("Pengguna tidak ditemukan atau tidak aktif");
  const fromRoles = from.roles.map((r) => r.role);
  const toRoles = to.roles.map((r) => r.role);

  if (p.mode === "GRANT" && !hasOwnRole(actor, [role])) throw forbidden("Kuasa hanya dapat diberikan oleh pemegang jabatan itu sendiri (kuasa tidak dapat dikuasakan lagi)");
  if (p.mode === "REQUEST" && !hasOwnRole(actor, PENGURUS)) throw forbidden("Pengajuan kuasa hanya oleh pengurus");
  if (!fromRoles.includes(role)) throw badRequest(`${from.fullName} bukan pemegang jabatan ${ROLE_LABELS[role]}`);
  if (toRoles.includes("ADMIN") || toRoles.includes("PENGAWAS")) throw forbidden("Pemisahan tugas: Pengawas dan Admin Sistem tidak dapat menerima kuasa pengurus");
  if (!toRoles.some((r) => PENGURUS.includes(r as AppRole))) throw badRequest("Penerima kuasa harus pengurus koperasi");
  if (toRoles.includes(role)) throw badRequest(`${to.fullName} sudah memegang jabatan ${ROLE_LABELS[role]}`);

  const overlap = await tx.approvalDelegation.findFirst({
    where: { fromUserId, role, status: { in: ["AKTIF", "MENUNGGU"] }, startDate: { lte: end }, endDate: { gte: start } },
    select: { number: true },
  });
  if (overlap) throw badRequest(`Sudah ada kuasa ${ROLE_LABELS[role]} untuk periode yang sama (${overlap.number}); cabut dulu bila ingin mengganti`);

  const year = now.getFullYear();
  const seq = (await tx.approvalDelegation.count({ where: { createdAt: { gte: new Date(year, 0, 1) } } })) + 1;
  const number = `KUASA/${String(seq).padStart(3, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${year}`;
  const active = p.mode === "GRANT";

  const row = await tx.approvalDelegation.create({
    data: {
      number, fromUserId, toUserId, role, startDate: start, endDate: end, reason: reason.slice(0, 300),
      status: active ? "AKTIF" : "MENUNGGU", requestedById: actor.id,
      decidedById: active ? actor.id : null, decidedAt: active ? now : null,
    },
  });
  const period = `${start.toLocaleDateString("id-ID")} s.d. ${end.toLocaleDateString("id-ID")}`;
  if (active) {
    await notifyUser(tx, { userId: toUserId, title: `Anda menerima kuasa ${ROLE_LABELS[role]}`, message: `${from.fullName} menguasakan kewenangan ${ROLE_LABELS[role]} kepada Anda (${number}) untuk ${period}. Setiap persetujuan Anda akan tercatat "a.n. ${ROLE_LABELS[role]}".` });
  } else {
    await notifyUser(tx, { userId: fromUserId, title: `Permohonan kuasa ${ROLE_LABELS[role]}`, message: `${to.fullName} mengajukan kuasa ${ROLE_LABELS[role]} (${number}) untuk ${period}. Alasan: ${reason.slice(0, 120)}. Setujui/tolak di menu Kuasa Persetujuan.` });
  }
  await logAudit(tx, {
    userId: actor.id, role: actor.roles.join(","), action: active ? "GRANT_DELEGATION" : "REQUEST_DELEGATION", entityType: "ApprovalDelegation", entityId: row.id,
    details: { number, role, from: from.fullName, to: to.fullName, startDate: start.toISOString(), endDate: end.toISOString(), reason },
  });
  return row;
}

export async function actOnDelegation(tx: Tx, p: { actor: SessionUser; id: string; action: "APPROVE" | "REJECT" | "REVOKE"; note?: string; now?: Date }) {
  const now = p.now ?? new Date();
  const d = await tx.approvalDelegation.findUnique({ where: { id: p.id }, include: { fromUser: { select: { fullName: true } }, toUser: { select: { fullName: true } } } });
  if (!d) throw notFound("Kuasa tidak ditemukan");
  const label = ROLE_LABELS[d.role] ?? d.role;
  const note = p.note?.trim().slice(0, 300) || null;

  if (p.action === "APPROVE" || p.action === "REJECT") {
    if (d.status !== "MENUNGGU") throw badRequest("Hanya permohonan yang masih menunggu yang dapat diputuskan");
    if (d.fromUserId !== p.actor.id || !hasOwnRole(p.actor, [d.role as AppRole])) throw forbidden(`Hanya ${label} (${d.fromUser.fullName}) yang dapat memutuskan permohonan ini`);
    if (p.action === "APPROVE" && d.endDate < now) throw badRequest("Masa kuasa yang diminta sudah lewat");
    const status = p.action === "APPROVE" ? "AKTIF" : "DITOLAK";
    const res = await tx.approvalDelegation.update({ where: { id: d.id }, data: { status, decidedById: p.actor.id, decidedAt: now, decisionNote: note } });
    await notifyUser(tx, { userId: d.toUserId, title: `Kuasa ${label} ${p.action === "APPROVE" ? "disetujui" : "ditolak"}`, message: `${d.number}${note ? ` — ${note}` : ""}` });
    await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: p.action === "APPROVE" ? "APPROVE_DELEGATION" : "REJECT_DELEGATION", entityType: "ApprovalDelegation", entityId: d.id, details: { number: d.number, role: d.role, to: d.toUser.fullName, note } });
    return res;
  }

  // REVOKE: pemberi kuasa, penerima (mengembalikan kuasa), atau Ketua (jabatan sendiri)
  if (!["AKTIF", "MENUNGGU"].includes(d.status)) throw badRequest("Kuasa ini sudah tidak aktif");
  const allowed = d.fromUserId === p.actor.id || d.toUserId === p.actor.id || hasOwnRole(p.actor, ["KETUA"]);
  if (!allowed) throw forbidden("Hanya pemberi kuasa, penerima kuasa, atau Ketua yang dapat mencabut kuasa");
  const res = await tx.approvalDelegation.update({ where: { id: d.id }, data: { status: "DICABUT", revokedById: p.actor.id, revokedAt: now, decisionNote: note ?? d.decisionNote } });
  const other = p.actor.id === d.toUserId ? d.fromUserId : d.toUserId;
  await notifyUser(tx, { userId: other, title: `Kuasa ${label} dicabut`, message: `${d.number} dicabut oleh ${p.actor.fullName}${note ? `: ${note}` : ""}.` });
  await logAudit(tx, { userId: p.actor.id, role: p.actor.roles.join(","), action: "REVOKE_DELEGATION", entityType: "ApprovalDelegation", entityId: d.id, details: { number: d.number, role: d.role, from: d.fromUser.fullName, to: d.toUser.fullName, note } });
  return res;
}
