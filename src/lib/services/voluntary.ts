import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { logAudit, notifyUser } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { badRequest, forbidden, notFound } from "./errors";
import { notifyRoles } from "./ledger";
import { buildVoluntaryStatement, periodLabel } from "../voluntary-text";

type Tx = Prisma.TransactionClient;

const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const currentPeriod = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const SIGNATURE_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const MAX_SIGNATURE_CHARS = 300_000;

export function hashRequest(r: { docNumber: string; memberId: string; requestType: string; monthlyAmount: number; effectivePeriod: string; statementText: string; memberSignature: string; signedAt: Date }) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([r.docNumber, r.memberId, r.requestType, r.monthlyAmount, r.effectivePeriod, r.statementText, r.memberSignature, r.signedAt.toISOString()]))
    .digest("hex");
}

/** Anggota (atau Bendahara/Sekretaris atas nama anggota) mengajukan & menandatangani formulir. */
export async function createVoluntaryRequest(
  tx: Tx,
  p: { actor: SessionUser; memberId?: string; requestType: "SET" | "STOP"; monthlyAmount: number; effectivePeriod: string; signature: string; agree: boolean; at?: Date }
) {
  const at = p.at ?? new Date();
  const memberId = p.memberId && hasAnyRole(p.actor, ["BENDAHARA", "SEKRETARIS"]) ? p.memberId : p.actor.memberId;
  if (!memberId) throw badRequest("Akun tidak terhubung dengan data anggota");
  if (!p.agree) throw badRequest("Pernyataan persetujuan wajib dicentang");
  if (!SIGNATURE_RE.test(p.signature) || p.signature.length > MAX_SIGNATURE_CHARS || p.signature.length < 1500) {
    throw badRequest("Tanda tangan tidak valid atau kosong. Silakan tanda tangan ulang.");
  }
  if (!/^\d{4}-\d{2}$/.test(p.effectivePeriod) || p.effectivePeriod < currentPeriod(at)) {
    throw badRequest("Bulan mulai berlaku tidak boleh sebelum bulan ini");
  }
  const amount = p.requestType === "STOP" ? 0 : Math.round(p.monthlyAmount);
  if (p.requestType === "SET" && (amount < 10000 || amount % 1000 !== 0)) throw badRequest("Nominal minimal Rp 10.000 dan kelipatan Rp 1.000");

  const member = await tx.member.findUnique({ where: { id: memberId } });
  if (!member || member.status !== "ACTIVE") throw badRequest("Hanya anggota aktif yang dapat mengajukan");
  if (p.requestType === "STOP" && member.monthlyVoluntarySaving === 0) throw badRequest("Tidak ada potongan sukarela yang berjalan");
  if (p.requestType === "SET" && amount === member.monthlyVoluntarySaving) throw badRequest("Nominal sama dengan potongan yang berjalan saat ini");
  const pending = await tx.voluntarySavingRequest.findFirst({ where: { memberId, status: "DIAJUKAN" } });
  if (pending) throw badRequest(`Masih ada formulir ${pending.docNumber} yang menunggu persetujuan Bendahara`);

  const coop = await tx.cooperativeSetting.findUnique({ where: { key: "coopName" } });
  const ym = currentPeriod(at).replace("-", "");
  const docNumber = `SS-${ym}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const statementText = buildVoluntaryStatement({
    coopName: coop?.value || "KSP Syariah",
    fullName: member.fullName,
    memberNumber: member.memberNumber,
    employeeId: member.employeeId,
    requestType: p.requestType,
    monthlyAmount: amount,
    previousAmount: member.monthlyVoluntarySaving,
    effectivePeriod: p.effectivePeriod,
  });
  const base = { docNumber, memberId, requestType: p.requestType, monthlyAmount: amount, effectivePeriod: p.effectivePeriod, statementText, memberSignature: p.signature, signedAt: at };
  const req = await tx.voluntarySavingRequest.create({
    data: { ...base, previousAmount: member.monthlyVoluntarySaving, submittedById: p.actor.id, contentHash: hashRequest(base) },
  });
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "SUBMIT_VOLUNTARY_FORM",
    entityType: "VoluntarySavingRequest",
    entityId: req.id,
    details: { docNumber, memberNumber: member.memberNumber, requestType: p.requestType, amount, effectivePeriod: p.effectivePeriod, onBehalf: p.actor.memberId !== memberId },
  });
  await notifyRoles(tx, ["BENDAHARA"], `Formulir Sukarela ${docNumber}`, `${member.fullName}: ${p.requestType === "STOP" ? "berhenti" : rp(amount) + "/bulan"} mulai ${periodLabel(p.effectivePeriod)}. Menunggu persetujuan.`, p.actor.id);
  return req;
}

/** Terapkan formulir yang disetujui & bulan mulainya sudah tiba ke data anggota (idempoten). */
export async function applyDueVoluntaryRequests(tx: Tx, at: Date = new Date()) {
  const due = await tx.voluntarySavingRequest.findMany({
    where: { status: "DISETUJUI", appliedAt: null, effectivePeriod: { lte: currentPeriod(at) } },
    orderBy: [{ effectivePeriod: "asc" }, { reviewedAt: "asc" }],
  });
  for (const r of due) {
    await tx.member.update({ where: { id: r.memberId }, data: { monthlyVoluntarySaving: r.monthlyAmount } });
    await tx.voluntarySavingRequest.update({ where: { id: r.id }, data: { appliedAt: at } });
  }
  return due.length;
}

/** Bendahara menyetujui (dengan tanda tangan) atau menolak formulir. */
export async function reviewVoluntaryRequest(
  tx: Tx,
  p: { actor: SessionUser; id: string; action: "APPROVE" | "REJECT"; note?: string; signature?: string; at?: Date }
) {
  const at = p.at ?? new Date();
  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Hanya Bendahara yang dapat memproses formulir simpanan sukarela");
  const req = await tx.voluntarySavingRequest.findUnique({ where: { id: p.id }, include: { member: { include: { user: true } } } });
  if (!req) throw notFound("Formulir tidak ditemukan");
  if (req.status !== "DIAJUKAN") throw badRequest("Formulir sudah diproses");
  if (req.memberId === p.actor.memberId && !p.actor.roles.includes("ADMIN")) throw forbidden("Konflik kepentingan: formulir milik sendiri harus diproses Bendahara lain/Ketua");
  if (p.action === "APPROVE" && (!p.signature || !SIGNATURE_RE.test(p.signature) || p.signature.length < 1500 || p.signature.length > MAX_SIGNATURE_CHARS)) {
    throw badRequest("Tanda tangan Bendahara wajib untuk persetujuan");
  }
  if (p.action === "REJECT" && !p.note?.trim()) throw badRequest("Alasan penolakan wajib diisi");

  const res = await tx.voluntarySavingRequest.update({
    where: { id: req.id },
    data: {
      status: p.action === "APPROVE" ? "DISETUJUI" : "DITOLAK",
      reviewedById: p.actor.id,
      reviewerName: p.actor.fullName,
      reviewerSignature: p.action === "APPROVE" ? p.signature : null,
      reviewedAt: at,
      reviewNote: p.note?.trim() || null,
    },
  });
  // Berlaku langsung bila periode mulai sudah tiba; bila periode depan, payroll membaca formulir ini (lihat computeDeductionRows)
  if (p.action === "APPROVE") await applyDueVoluntaryRequests(tx, at);
  if (req.member.user) {
    await notifyUser(tx, {
      userId: req.member.user.id,
      title: `Formulir ${req.docNumber} ${p.action === "APPROVE" ? "Disetujui" : "Ditolak"}`,
      message:
        p.action === "APPROVE"
          ? `Potongan sukarela ${req.requestType === "STOP" ? "dihentikan" : rp(req.monthlyAmount) + "/bulan"} mulai ${periodLabel(req.effectivePeriod)}.`
          : `Alasan: ${p.note}`,
    });
  }
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: p.action === "APPROVE" ? "APPROVE_VOLUNTARY_FORM" : "REJECT_VOLUNTARY_FORM",
    entityType: "VoluntarySavingRequest",
    entityId: req.id,
    details: { docNumber: req.docNumber, note: p.note },
  });
  return res;
}
