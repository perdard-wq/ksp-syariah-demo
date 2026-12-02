import { Prisma, PrismaClient } from "@prisma/client";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import { hasAnyRole, type SessionUser } from "../roles";
import { resolveCashAccount } from "./cashAccounts";
import { badRequest, forbidden } from "./errors";
import { accountBalance, getKspUnit } from "./ledger";

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * SHU TERTUNDA (tahun buku sebelum aplikasi dipakai).
 * Dasar: UU 25/1992 Ps 45 (SHU per tahun buku, dibagi sebanding jasa anggota) & Ps 23 (ditetapkan Rapat Anggota).
 * Anggota yang sudah keluar/pensiun tetap berhak atas SHU tahun ketika ia masih anggota (kecuali AD/ART mengatur lain).
 * Aplikasi TIDAK menghitung ulang tahun lama — yang dicatat adalah hasil penetapan RAT per orang.
 */

/** Akun asal saldo SHU lama yang dipindahkan menjadi utang SHU. 2104 = sudah tercatat sebagai utang (tanpa jurnal). */
export const ARREAR_SOURCES = {
  "3301": "Ekuitas Saldo Awal (SHU lama ikut di saldo awal impor)",
  "3201": "Laba Ditahan",
  "3202": "Cadangan Koperasi",
  "2104": "Sudah tercatat sebagai Utang SHU (tanpa jurnal baru)",
} as const;
export type ArrearSource = keyof typeof ARREAR_SOURCES;

/** Tujuan pengalihan SHU yang tidak diambil sampai batas waktu (atas keputusan RAT). */
export const ARREAR_TARGETS = {
  "2103": "Dana Sosial & Kebajikan",
  "3202": "Cadangan Koperasi",
} as const;
export type ArrearTarget = keyof typeof ARREAR_TARGETS;

/** Dasar penetapan: keputusan RAT, atau notulen/berita acara rapat yang WAJIB disetujui Pengawas sebelum dibukukan. */
export const ARREAR_BASIS = {
  RAT: "Keputusan Rapat Anggota Tahunan (RAT)",
  BERITA_ACARA: "Notulen/Berita Acara rapat, disetujui Pengawas",
} as const;
export type ArrearBasis = keyof typeof ARREAR_BASIS;
const basisRef = (b: { basisType: string; ratDecisionNo: string }) =>
  b.basisType === "BERITA_ACARA" ? `berita acara No. ${b.ratDecisionNo} (disetujui Pengawas)` : `keputusan RAT No. ${b.ratDecisionNo}`;

export interface ArrearItemInput {
  memberRef: string;
  fullName: string;
  amount: number;
}

const audit = (tx: Prisma.TransactionClient, actor: SessionUser, action: string, entityId: string, details: Record<string, unknown>) =>
  logAudit(tx, { userId: actor.id, role: actor.roles.join(","), action, entityType: "ShuArrearBatch", entityId, details });

/** Catat SHU tertunda satu tahun buku dari daftar hasil penetapan RAT (Ketua/Bendahara). */
export async function importShuArrears(
  tx: Prisma.TransactionClient,
  p: {
    actor: SessionUser;
    year: number;
    ratDecisionNo: string;
    ratDecisionDate: Date;
    sourceAccount: ArrearSource;
    claimDeadline?: Date | null;
    basisType?: ArrearBasis;
    items: ArrearItemInput[];
  }
) {
  const basisType: ArrearBasis = p.basisType ?? "RAT";
  if (!(basisType in ARREAR_BASIS)) throw badRequest("Dasar penetapan tidak dikenal");
  if (!hasAnyRole(p.actor, ["KETUA", "BENDAHARA"])) throw forbidden("Pencatatan SHU tertunda hanya oleh Ketua/Bendahara");
  const ratNo = p.ratDecisionNo.trim();
  if (!ratNo) throw badRequest(basisType === "RAT" ? "No. keputusan RAT wajib diisi" : "No. notulen/berita acara wajib diisi");
  if (Number.isNaN(p.ratDecisionDate.getTime())) throw badRequest("Tanggal keputusan RAT tidak valid");
  if (!(p.sourceAccount in ARREAR_SOURCES)) throw badRequest("Akun asal tidak dikenal");
  if (p.claimDeadline && p.claimDeadline <= p.ratDecisionDate) throw badRequest("Batas waktu pengambilan harus setelah tanggal keputusan RAT");
  if (!Number.isInteger(p.year) || p.year < 1990 || p.year >= p.ratDecisionDate.getFullYear()) throw badRequest("Tahun buku harus sebelum tahun keputusan/berita acara");
  if (p.ratDecisionDate > new Date()) throw badRequest("Tanggal keputusan RAT tidak boleh di masa depan");
  if (await tx.shuDistribution.findUnique({ where: { year: p.year } })) {
    throw badRequest(`SHU ${p.year} sudah ditetapkan lewat perhitungan aplikasi; tidak bisa dicatat lagi sebagai SHU tertunda`);
  }
  if (await tx.shuArrearBatch.findUnique({ where: { year: p.year } })) {
    throw badRequest(`SHU tertunda tahun buku ${p.year} sudah dicatat. Batalkan dulu bila ingin mengganti daftarnya`);
  }

  // Validasi baris
  if (!p.items.length) throw badRequest("Daftar SHU per anggota kosong");
  const seen = new Set<string>();
  const rows = p.items.map((it, i) => {
    const ref = it.memberRef.trim();
    const name = it.fullName.trim();
    if (!ref || !name) throw badRequest(`Baris ${i + 1}: No. anggota/NIP dan nama wajib diisi`);
    if (!Number.isInteger(it.amount) || it.amount <= 0) throw badRequest(`Baris ${i + 1}: nominal SHU harus bilangan bulat > 0`);
    const key = ref.toUpperCase();
    if (seen.has(key)) throw badRequest(`Baris ${i + 1}: ${ref} tercantum lebih dari sekali`);
    seen.add(key);
    return { ref, name, amount: it.amount };
  });

  // Cocokkan ke data anggota (No. anggota atau NIP). Yang tidak cocok dicatat sebagai eks-anggota.
  const refs = rows.map((r) => r.ref);
  const members = await tx.member.findMany({
    where: { OR: [{ memberNumber: { in: refs } }, { employeeId: { in: refs } }] },
    select: { id: true, memberNumber: true, employeeId: true },
  });
  const byRef = new Map<string, string>();
  for (const m of members) {
    byRef.set(m.memberNumber, m.id);
    byRef.set(m.employeeId, m.id);
  }
  const usedMember = new Set<string>();
  for (const r of rows) {
    const id = byRef.get(r.ref);
    if (id && usedMember.has(id)) throw badRequest(`${r.ref}: anggota yang sama tercantum dua kali (No. anggota & NIP)`);
    if (id) usedMember.add(id);
  }

  const total = rows.reduce((s, r) => s + r.amount, 0);
  await ensureSourceBalance(tx, p.sourceAccount, total);

  const batch = await tx.shuArrearBatch.create({
    data: {
      year: p.year,
      ratDecisionNo: ratNo,
      ratDecisionDate: p.ratDecisionDate,
      sourceAccount: p.sourceAccount,
      claimDeadline: p.claimDeadline ?? null,
      basisType,
      approvalStatus: basisType === "RAT" ? "DISETUJUI" : "MENUNGGU_PENGAWAS",
      total,
      createdById: p.actor.id,
      items: { create: rows.map((r) => ({ memberRef: r.ref, fullName: r.name, amount: r.amount, memberId: byRef.get(r.ref) ?? null })) },
    },
  });

  // Dasar RAT → langsung dibukukan. Berita acara → menunggu persetujuan Pengawas (belum ada jurnal).
  const journal = basisType === "RAT" ? await postRecognition(tx, batch.id, p.actor, p.ratDecisionDate) : null;

  const matched = rows.filter((r) => byRef.has(r.ref)).length;
  await audit(tx, p.actor, "IMPORT_SHU_ARREAR", batch.id, { year: p.year, basisType, decisionNo: ratNo, total, rows: rows.length, matched, sourceAccount: p.sourceAccount, journal });
  return { year: p.year, total, rows: rows.length, matched, exMembers: rows.length - matched, journal, awaitingSupervisor: basisType !== "RAT" };
}

async function ensureSourceBalance(tx: Prisma.TransactionClient, source: string, total: number) {
  if (source === "2104") return;
  const bal = await accountBalance(tx, source);
  if (bal < total) {
    throw badRequest(
      `Saldo akun ${source} (${ARREAR_SOURCES[source as ArrearSource]}) hanya Rp ${bal.toLocaleString("id-ID")}, kurang dari total SHU tertunda Rp ${total.toLocaleString("id-ID")}. Periksa saldo awal atau pilih akun asal lain.`
    );
  }
}

/** Jurnal pengakuan utang SHU: Dr akun asal / Cr 2104 per orang. Tanpa jurnal bila akun asal = 2104. */
async function postRecognition(tx: Prisma.TransactionClient, batchId: string, actor: SessionUser, date: Date) {
  const b = await tx.shuArrearBatch.findUniqueOrThrow({ where: { id: batchId }, include: { items: true } });
  if (b.sourceAccount === "2104") return null;
  const unit = await getKspUnit(tx);
  const je = await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date,
    description: `Pengakuan utang SHU tertunda tahun buku ${b.year} (${b.items.length} orang) — ${basisRef(b)}`,
    referenceType: "SHU_ARREAR_RECOGNITION",
    referenceId: b.id,
    createdById: actor.id,
    lines: [
      { accountCode: b.sourceAccount, debit: b.total },
      ...b.items.map((i) => ({ accountCode: COA_CODES.UTANG_SHU_ANGGOTA, credit: i.amount, memberId: i.memberId ?? undefined })),
    ],
  });
  await tx.shuArrearBatch.update({ where: { id: b.id }, data: { journalEntryId: je?.id } });
  return je?.entryNumber ?? null;
}

/**
 * Persetujuan Pengawas atas pencatatan berdasarkan notulen/berita acara.
 * Setelah disetujui, utang SHU dibukukan (tanggal = tanggal persetujuan) dan pembayaran dapat dilakukan.
 */
export async function approveShuArrearBatch(tx: Prisma.TransactionClient, p: { actor: SessionUser; year: number; note?: string; at?: Date }) {
  if (!hasAnyRole(p.actor, ["PENGAWAS"])) throw forbidden("Persetujuan berita acara SHU tertunda hanya oleh Pengawas");
  const at = p.at ?? new Date();
  const b = await tx.shuArrearBatch.findUnique({ where: { year: p.year } });
  if (!b) throw badRequest(`SHU tertunda tahun buku ${p.year} belum dicatat`);
  if (b.approvalStatus !== "MENUNGGU_PENGAWAS") throw badRequest("Pencatatan ini tidak sedang menunggu persetujuan Pengawas");
  if (b.createdById === p.actor.id) throw badRequest("Pengawas tidak dapat menyetujui pencatatan yang ia buat sendiri");
  await ensureSourceBalance(tx, b.sourceAccount, b.total);
  await tx.shuArrearBatch.update({
    where: { id: b.id },
    data: { approvalStatus: "DISETUJUI", supervisorApprovedById: p.actor.id, supervisorApprovedAt: at, supervisorNote: p.note?.trim() || null },
  });
  const journal = await postRecognition(tx, b.id, p.actor, at);
  await audit(tx, p.actor, "APPROVE_SHU_ARREAR", b.id, { year: p.year, decisionNo: b.ratDecisionNo, total: b.total, note: p.note ?? null, journal });
  return { year: p.year, total: b.total, journal };
}

/** Pengawas menolak berita acara: pencatatan dihapus (belum ada jurnal), alasan wajib dan tercatat di audit. */
export async function rejectShuArrearBatch(tx: Prisma.TransactionClient, p: { actor: SessionUser; year: number; reason: string }) {
  if (!hasAnyRole(p.actor, ["PENGAWAS"])) throw forbidden("Penolakan hanya oleh Pengawas");
  const reason = p.reason.trim();
  if (reason.length < 10) throw badRequest("Alasan penolakan wajib diisi (min. 10 karakter)");
  const b = await tx.shuArrearBatch.findUnique({ where: { year: p.year }, include: { _count: { select: { items: true } } } });
  if (!b || b.approvalStatus !== "MENUNGGU_PENGAWAS") throw badRequest("Tidak ada berita acara yang menunggu persetujuan untuk tahun ini");
  await audit(tx, p.actor, "REJECT_SHU_ARREAR", b.id, { year: p.year, decisionNo: b.ratDecisionNo, total: b.total, rows: b._count.items, reason });
  await tx.shuArrearBatch.delete({ where: { id: b.id } });
  return { year: p.year };
}

/**
 * Bayar SHU tertunda (Bendahara): mengurangi Utang SHU 2104 per orang.
 * SUKARELA hanya untuk anggota yang masih aktif; eks-anggota wajib tunai/transfer dengan no. bukti.
 */
export async function payShuArrears(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; ids: string[]; method: "SUKARELA" | "KAS"; referenceNo?: string; cashAccountCode?: string; at?: Date }
) {
  if (!hasAnyRole(p.actor, ["BENDAHARA"])) throw forbidden("Pembayaran SHU hanya oleh Bendahara");
  if (!p.ids.length) throw badRequest("Pilih minimal satu penerima");
  const at = p.at ?? new Date();
  const ref = p.referenceNo?.trim() || null;
  if (p.method === "KAS" && !ref) throw badRequest("No. bukti transfer/kuitansi wajib diisi untuk pembayaran tunai/transfer");

  const items = await tx.shuArrear.findMany({ where: { id: { in: p.ids } }, include: { member: true, batch: true } });
  if (items.length !== p.ids.length) throw badRequest("Sebagian data SHU tertunda tidak ditemukan");
  if (items.some((i) => i.batch.approvalStatus !== "DISETUJUI")) throw badRequest("Berita acara belum disetujui Pengawas; SHU belum dapat dibayarkan");
  const notOpen = items.filter((i) => i.status !== "BELUM");
  if (notOpen.length) throw badRequest(`${notOpen.map((i) => i.fullName).join(", ")} sudah dibayar/dialihkan`);
  if (p.method === "SUKARELA") {
    const bad = items.filter((i) => !i.member || i.member.status === "INACTIVE");
    if (bad.length) throw badRequest(`${bad.map((i) => i.fullName).join(", ")} bukan anggota aktif; bayarkan secara tunai/transfer`);
  }

  const cash = p.method === "KAS" ? (await resolveCashAccount(tx, p.cashAccountCode)).code : null;
  const lines: JournalLineInput[] = [];
  let total = 0;
  for (const i of items) {
    lines.push({ accountCode: COA_CODES.UTANG_SHU_ANGGOTA, debit: i.amount, memberId: i.memberId ?? undefined });
    if (p.method === "SUKARELA") {
      const acc = await tx.savingAccount.upsert({
        where: { memberId_type: { memberId: i.memberId!, type: "SUKARELA" } },
        update: { balance: { increment: i.amount } },
        create: { memberId: i.memberId!, type: "SUKARELA", balance: i.amount },
      });
      await tx.savingTransaction.create({
        data: { savingAccountId: acc.id, direction: "DEPOSIT", amount: i.amount, description: `SHU tertunda tahun buku ${i.batch.year} dikreditkan ke Simpanan Sukarela`, recordedById: p.actor.id, occurredAt: at },
      });
      lines.push({ accountCode: COA_CODES.SIMPANAN_SUKARELA, credit: i.amount, memberId: i.memberId! });
    }
    total += i.amount;
  }
  if (cash) lines.push({ accountCode: cash, credit: total });

  const years = [...new Set(items.map((i) => i.batch.year))].sort().join(", ");
  const unit = await getKspUnit(tx);
  const je = await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Pembayaran SHU tertunda tahun buku ${years} ke ${items.length} orang (${p.method === "SUKARELA" ? "ke Simpanan Sukarela" : `Tunai/Transfer • ${ref}`})`,
    referenceType: "SHU_ARREAR_PAYMENT",
    referenceId: items[0].batchId,
    createdById: p.actor.id,
    lines,
  });
  await tx.shuArrear.updateMany({ where: { id: { in: p.ids } }, data: { status: "DIBAYAR", paidAt: at, paidMethod: p.method, paidRef: ref } });
  await audit(tx, p.actor, "PAY_SHU_ARREAR", items[0].batchId, { years, method: p.method, count: items.length, total, referenceNo: ref, journal: je?.entryNumber });
  return { count: items.length, total, journal: je?.entryNumber };
}

/**
 * Alihkan SHU tertunda yang tidak diambil (Ketua), setelah batas waktu pengambilan lewat
 * dan berdasarkan keputusan RAT: Dr 2104 / Cr 2103 (dana sosial/kebajikan) atau 3202 (cadangan).
 */
export async function transferUnclaimedArrears(
  tx: Prisma.TransactionClient,
  p: { actor: SessionUser; year: number; target: ArrearTarget; decisionNo: string; at?: Date }
) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Pengalihan SHU yang tidak diambil hanya oleh Ketua");
  const decisionNo = p.decisionNo.trim();
  if (decisionNo.length < 3) throw badRequest("No. keputusan RAT / berita acara (disetujui Pengawas) yang mendasari pengalihan wajib diisi");
  if (!(p.target in ARREAR_TARGETS)) throw badRequest("Tujuan pengalihan tidak dikenal");
  const at = p.at ?? new Date();
  const batch = await tx.shuArrearBatch.findUnique({ where: { year: p.year }, include: { items: { where: { status: "BELUM" } } } });
  if (!batch) throw badRequest(`SHU tertunda tahun buku ${p.year} belum dicatat`);
  if (batch.approvalStatus !== "DISETUJUI") throw badRequest("Berita acara belum disetujui Pengawas");
  if (!batch.claimDeadline) throw badRequest("Batas waktu pengambilan belum ditetapkan untuk tahun buku ini");
  if (at < batch.claimDeadline) {
    throw badRequest(`Batas waktu pengambilan baru berakhir ${batch.claimDeadline.toLocaleDateString("id-ID")}; pengalihan belum boleh dilakukan`);
  }
  if (!batch.items.length) throw badRequest("Tidak ada SHU tertunda yang belum diambil");

  const total = batch.items.reduce((s, i) => s + i.amount, 0);
  const unit = await getKspUnit(tx);
  const je = await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Pengalihan SHU tahun buku ${p.year} yang tidak diambil (${batch.items.length} orang) ke ${ARREAR_TARGETS[p.target]} — keputusan No. ${decisionNo}`,
    referenceType: "SHU_ARREAR_TRANSFER",
    referenceId: batch.id,
    createdById: p.actor.id,
    lines: [
      ...batch.items.map((i) => ({ accountCode: COA_CODES.UTANG_SHU_ANGGOTA, debit: i.amount, memberId: i.memberId ?? undefined })),
      { accountCode: p.target, credit: total },
    ],
  });
  await tx.shuArrear.updateMany({
    where: { id: { in: batch.items.map((i) => i.id) } },
    data: { status: "DIALIHKAN", transferredTo: p.target, transferDecisionNo: decisionNo, paidAt: at },
  });
  await audit(tx, p.actor, "TRANSFER_SHU_ARREAR", batch.id, { year: p.year, target: p.target, decisionNo, count: batch.items.length, total, journal: je?.entryNumber });
  return { count: batch.items.length, total, journal: je?.entryNumber };
}

/** Batalkan pencatatan satu tahun buku (Ketua), hanya bila belum ada yang dibayar/dialihkan. Jurnal dibalik pada tanggal aslinya. */
export async function cancelShuArrearBatch(tx: Prisma.TransactionClient, p: { actor: SessionUser; year: number; reason: string }) {
  if (!hasAnyRole(p.actor, ["KETUA"])) throw forbidden("Pembatalan hanya oleh Ketua");
  const reason = p.reason.trim();
  if (reason.length < 10) throw badRequest("Alasan pembatalan wajib diisi (min. 10 karakter)");
  const batch = await tx.shuArrearBatch.findUnique({ where: { year: p.year }, include: { items: true } });
  if (!batch) throw badRequest(`SHU tertunda tahun buku ${p.year} belum dicatat`);
  const done = batch.items.filter((i) => i.status !== "BELUM").length;
  if (done) throw badRequest(`${done} orang sudah dibayar/dialihkan; pencatatan tidak dapat dibatalkan`);

  let reversed: string | null = null;
  if (batch.journalEntryId) {
    const je = await tx.journalEntry.findUnique({ where: { id: batch.journalEntryId }, include: { lines: { include: { account: true } } } });
    if (je) {
      await postJournalEntry(tx, {
        businessUnitId: je.businessUnitId,
        date: je.date,
        description: `Pembatalan pengakuan SHU tertunda ${p.year}: ${reason} [membalik ${je.entryNumber}]`,
        referenceType: "SHU_ARREAR_REVERSAL",
        referenceId: batch.id,
        createdById: p.actor.id,
        lines: je.lines.map((l) => ({ accountCode: l.account.code, debit: l.credit, credit: l.debit, memberId: l.memberId ?? undefined })),
      });
      reversed = je.entryNumber;
    }
  }
  await audit(tx, p.actor, "CANCEL_SHU_ARREAR", batch.id, { year: p.year, reason, total: batch.total, rows: batch.items.length, reversed });
  await tx.shuArrearBatch.delete({ where: { id: batch.id } });
  return { year: p.year, reversed };
}

/** Daftar seluruh SHU tertunda per tahun buku beserta ringkasannya. */
export async function listShuArrears(db: Db) {
  const batches = await db.shuArrearBatch.findMany({
    orderBy: { year: "asc" },
    include: { items: { orderBy: { fullName: "asc" }, include: { member: { select: { memberNumber: true, status: true } } } } },
  });
  return batches.map((b) => {
    const sum = (st: string) => b.items.filter((i) => i.status === st).reduce((s, i) => s + i.amount, 0);
    return {
      id: b.id,
      year: b.year,
      ratDecisionNo: b.ratDecisionNo,
      ratDecisionDate: b.ratDecisionDate,
      basisType: b.basisType,
      approvalStatus: b.approvalStatus,
      supervisorApprovedAt: b.supervisorApprovedAt,
      supervisorNote: b.supervisorNote,
      hasDocument: !!b.documentFile,
      documentName: b.documentName,
      sourceAccount: b.sourceAccount,
      claimDeadline: b.claimDeadline,
      total: b.total,
      paid: sum("DIBAYAR"),
      transferred: sum("DIALIHKAN"),
      outstanding: sum("BELUM"),
      items: b.items.map((i) => ({
        id: i.id,
        memberRef: i.memberRef,
        fullName: i.fullName,
        amount: i.amount,
        status: i.status,
        isExMember: !i.memberId || i.member?.status === "INACTIVE",
        linked: !!i.memberId,
        paidAt: i.paidAt,
        paidMethod: i.paidMethod,
        paidRef: i.paidRef,
        transferredTo: i.transferredTo,
      })),
    };
  });
}
