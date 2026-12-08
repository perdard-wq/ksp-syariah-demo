import { Prisma } from "@prisma/client";
import { logAudit, notifyUser } from "../audit";
import type { SessionUser } from "../roles";
import { badRequest, notFound } from "./errors";

type Tx = Prisma.TransactionClient;

const VALID_ROLES = ["ANGGOTA", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS", "ADMIN"];
/** SOP Pasal 1.2: PNS/CPNS/PPPK (= ASN), PPNPN, dan outsourcing */
export const EMPLOYMENT_TYPES = ["ASN", "PPNPN", "OUTSOURCING"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export interface EmploymentFields {
  employmentType?: EmploymentType;
  positionCode?: string | null;
  contractEndDate?: Date | null;
  monthlyVoluntarySaving?: number;
}

async function validateEmployment(tx: Tx, f: EmploymentFields, current?: { employmentType: string; contractEndDate: Date | null }) {
  const type = f.employmentType ?? current?.employmentType ?? "ASN";
  const contract = f.contractEndDate !== undefined ? f.contractEndDate : current?.contractEndDate ?? null;
  if (type === "OUTSOURCING" && !contract) throw badRequest("Tanggal akhir kontrak wajib diisi untuk pegawai outsourcing");
  if (f.positionCode) {
    const grade = await tx.positionGrade.findUnique({ where: { code: f.positionCode } });
    if (!grade || !grade.isActive) throw badRequest(`Kode jabatan ${f.positionCode} tidak dikenal`);
  }
  if (f.monthlyVoluntarySaving !== undefined && (f.monthlyVoluntarySaving < 0 || !Number.isInteger(f.monthlyVoluntarySaving))) {
    throw badRequest("Simpanan sukarela bulanan harus berupa angka bulat ≥ 0");
  }
  // Akhir masa kerja (kontrak/pensiun) berlaku untuk semua jenis pegawai: membatasi tenor (SOP Pasal 3.10 & 4.10)
  return { type, contract };
}

export async function createMember(
  tx: Tx,
  p: EmploymentFields & {
    actor: SessionUser;
    memberNumber: string;
    employeeId: string;
    fullName: string;
    department: string;
    phone?: string;
    username?: string;
    passwordHash?: string;
    roles?: string[];
    joinDate?: Date;
  }
) {
  const memberNumber = p.memberNumber.trim();
  const employeeId = p.employeeId.trim();
  if (await tx.member.findUnique({ where: { memberNumber } })) throw badRequest(`Nomor anggota ${memberNumber} sudah terpakai`);
  if (await tx.member.findUnique({ where: { employeeId } })) throw badRequest(`NIP ${employeeId} sudah terdaftar`);
  if (p.username && (await tx.user.findUnique({ where: { username: p.username.trim() } }))) {
    throw badRequest(`Username ${p.username} sudah terpakai`);
  }
  const roles = p.roles && p.roles.length > 0 ? p.roles : ["ANGGOTA"];
  if (roles.some((r) => !VALID_ROLES.includes(r))) throw badRequest("Peran tidak dikenal");
  if (roles.includes("ADMIN") && !p.actor.roles.includes("ADMIN")) throw badRequest("Hanya Admin yang dapat memberi peran ADMIN");
  const emp = await validateEmployment(tx, p);

  const member = await tx.member.create({
    data: {
      memberNumber,
      employeeId,
      fullName: p.fullName.trim(),
      department: p.department.trim(),
      phone: p.phone?.trim() || undefined,
      joinDate: p.joinDate ?? new Date(),
      employmentType: emp.type,
      contractEndDate: emp.contract,
      positionCode: p.positionCode || null,
      monthlyVoluntarySaving: p.monthlyVoluntarySaving ?? 0,
      savingAccounts: { create: [{ type: "POKOK" }, { type: "WAJIB" }, { type: "SUKARELA" }] },
    },
  });

  if (p.username && p.passwordHash) {
    const user = await tx.user.create({
      data: {
        username: p.username.trim(),
        fullName: member.fullName,
        passwordHash: p.passwordHash,
        mustChangePassword: true, // password awal dari pengurus wajib diganti anggota saat login pertama
        memberId: member.id,
        roles: { create: roles.map((role) => ({ role })) },
      },
    });
    await notifyUser(tx, {
      userId: user.id,
      title: "Selamat Bergabung",
      message: `Akun anggota ${member.memberNumber} aktif. Segera ganti password awal melalui tombol Ganti Password.`,
    });
  }

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "CREATE_MEMBER",
    entityType: "Member",
    entityId: member.id,
    details: { memberNumber, fullName: member.fullName, employmentType: emp.type, positionCode: p.positionCode },
  });
  return member;
}

export async function updateMember(
  tx: Tx,
  p: EmploymentFields & {
    actor: SessionUser;
    memberId: string;
    employeeId?: string;
    payrollGroup?: string | null;
    fullName?: string;
    department?: string;
    phone?: string;
    status?: "ACTIVE" | "LEAVE";
    roles?: string[];
    plannedExitReason?: string | null;
  }
) {
  const current = await tx.member.findUnique({ where: { id: p.memberId }, include: { user: true } });
  if (!current) throw notFound("Anggota tidak ditemukan");
  if (current.status === "INACTIVE") throw badRequest("Anggota sudah keluar; data tidak dapat diubah");
  const emp = await validateEmployment(tx, p, current);
  if (p.employeeId !== undefined) {
    const nip = p.employeeId.trim();
    if (nip.length < 3) throw badRequest("NIP minimal 3 karakter");
    const used = await tx.member.findUnique({ where: { employeeId: nip } });
    if (used && used.id !== p.memberId) throw badRequest(`NIP ${nip} sudah dipakai ${used.memberNumber} ${used.fullName}`);
  }

  const member = await tx.member.update({
    where: { id: p.memberId },
    data: {
      employeeId: p.employeeId?.trim(),
      payrollGroup: p.payrollGroup === undefined ? undefined : p.payrollGroup || null,
      fullName: p.fullName?.trim(),
      department: p.department?.trim(),
      phone: p.phone?.trim(),
      status: p.status,
      employmentType: emp.type,
      contractEndDate: emp.contract,
      // rencana keluar hanya bermakna bila akhir masa kerja diisi
      plannedExitReason: emp.contract ? (p.plannedExitReason === undefined ? undefined : p.plannedExitReason) : null,
      positionCode: p.positionCode === undefined ? undefined : p.positionCode || null,
      monthlyVoluntarySaving: p.monthlyVoluntarySaving,
    },
  });

  if (p.roles && current.user) {
    if (p.roles.some((r) => !VALID_ROLES.includes(r))) throw badRequest("Peran tidak dikenal");
    await tx.userRole.deleteMany({ where: { userId: current.user.id } });
    await tx.userRole.createMany({ data: p.roles.map((role) => ({ userId: current.user!.id, role })) });
  }

  const { actor: _a, ...details } = p;
  void _a;
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "UPDATE_MEMBER",
    entityType: "Member",
    entityId: p.memberId,
    details: details as Record<string, unknown>,
  });
  return member;
}
