import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import { addMonths, generateInstallmentAmounts } from "../format";
import type { SessionUser } from "../roles";
import { badRequest } from "./errors";
import { getKspUnit } from "./ledger";

type Tx = Prisma.TransactionClient;

export const migrationItemSchema = z.object({
  memberNumber: z.string().trim().min(1, "No Anggota wajib diisi"),
  employeeId: z.string().trim().min(1, "NIP wajib diisi"),
  fullName: z.string().trim().min(2, "Nama minimal 2 huruf"),
  department: z.string().trim().min(1).default("Umum"),
  phone: z.string().trim().optional(),
  username: z.string().trim().optional(),
  joinDate: z.string().optional(),
  employmentType: z.preprocess((v) => (typeof v === "string" ? v.toUpperCase() : v), z.enum(["ASN", "PPNPN", "OUTSOURCING"])).default("ASN"),
  positionCode: z.preprocess((v) => (typeof v === "string" ? v.trim().toUpperCase() : v), z.string().optional()),
  contractEndDate: z.string().optional(),
  monthlyVoluntarySaving: z.number().int().min(0).default(0),
  pokokBalance: z.number().int().min(0).default(0),
  wajibBalance: z.number().int().min(0).default(0),
  sukarelaBalance: z.number().int().min(0).default(0),
  activeLoanType: z.enum(["NONE", "CASH", "GOODS"]).default("NONE"),
  activeLoanRemaining: z.number().int().min(0).default(0),
  activeLoanRemainingTenor: z.number().int().min(0).default(0),
  activeLoanGoodsName: z.string().optional(),
  activeLoanDeferredMargin: z.number().int().min(0).default(0),
  nextDueDate: z.string().optional(),
});

export type MigrationItem = z.infer<typeof migrationItemSchema>;
export { MIGRATION_TEMPLATE_COLUMNS } from "../migration-columns";

export async function importOpeningBalances(
  tx: Tx,
  p: { actor: SessionUser; items: MigrationItem[]; at?: Date; defaultPasswordHash: string }
) {
  const at = p.at ?? new Date();
  const unit = await getKspUnit(tx);

  // Validasi duplikat di dalam file
  const seen = new Set<string>();
  for (const [i, it] of p.items.entries()) {
    for (const key of [`no:${it.memberNumber}`, `nip:${it.employeeId}`]) {
      if (seen.has(key)) throw badRequest(`Baris ${i + 1}: ${key.startsWith("no:") ? "No Anggota" : "NIP"} duplikat di dalam file (${key.slice(key.indexOf(":") + 1)})`);
      seen.add(key);
    }
  }

  let importedMembers = 0;
  let updatedMembers = 0;
  let importedLoans = 0;
  const delta = { POKOK: 0, WAJIB: 0, SUKARELA: 0 };
  let totalPiutangTunai = 0;
  let totalPiutangBarang = 0;
  let totalMarginTangguhan = 0;

  const grades = new Set((await tx.positionGrade.findMany({ select: { code: true } })).map((g) => g.code));
  for (const [i, item] of p.items.entries()) {
    if (item.positionCode && !grades.has(item.positionCode)) {
      throw badRequest(`Baris ${i + 1}: kode jabatan "${item.positionCode}" tidak ada di tabel Jabatan (menu Pengaturan)`);
    }
    if (item.employmentType === "OUTSOURCING" && !item.contractEndDate) {
      throw badRequest(`Baris ${i + 1}: pegawai OUTSOURCING wajib mengisi Akhir Kontrak`);
    }
  }
  const employment = (item: MigrationItem) => ({
    employmentType: item.employmentType,
    positionCode: item.positionCode || null,
    contractEndDate: item.contractEndDate ? new Date(`${item.contractEndDate}T23:59:59`) : null,
    monthlyVoluntarySaving: item.monthlyVoluntarySaving,
  });

  for (const [i, item] of p.items.entries()) {
    let member = await tx.member.findUnique({ where: { memberNumber: item.memberNumber }, include: { savingAccounts: true } });
    if (!member) {
      const nipUsed = await tx.member.findUnique({ where: { employeeId: item.employeeId } });
      if (nipUsed) throw badRequest(`Baris ${i + 1}: NIP ${item.employeeId} sudah dipakai anggota ${nipUsed.memberNumber}`);
      member = await tx.member.create({
        data: {
          memberNumber: item.memberNumber,
          employeeId: item.employeeId,
          fullName: item.fullName,
          department: item.department,
          phone: item.phone || undefined,
          joinDate: item.joinDate ? new Date(item.joinDate) : at,
          status: "ACTIVE",
          ...employment(item),
          savingAccounts: { create: [{ type: "POKOK" }, { type: "WAJIB" }, { type: "SUKARELA" }] },
        },
        include: { savingAccounts: true },
      });
      importedMembers++;

      const uname = item.username || item.employeeId;
      if (!(await tx.user.findUnique({ where: { username: uname } }))) {
        await tx.user.create({
          data: {
            username: uname,
            fullName: item.fullName,
            passwordHash: p.defaultPasswordHash,
            memberId: member.id,
            roles: { create: [{ role: "ANGGOTA" }] },
          },
        });
      }
    } else {
      // Tanggal masuk dari file impor dipakai bila diisi (syarat SOP: minimal 1 bulan menjadi anggota sebelum meminjam)
      await tx.member.update({ where: { id: member.id }, data: { ...employment(item), ...(item.joinDate ? { joinDate: new Date(item.joinDate) } : {}) } });
      updatedMembers++;
    }

    // Saldo simpanan: catat SELISIH terhadap saldo saat ini agar tidak terhitung dobel
    const targets = { POKOK: item.pokokBalance, WAJIB: item.wajibBalance, SUKARELA: item.sukarelaBalance };
    for (const type of ["POKOK", "WAJIB", "SUKARELA"] as const) {
      const acc = member.savingAccounts.find((a) => a.type === type)
        ?? (await tx.savingAccount.create({ data: { memberId: member.id, type } }));
      const diff = targets[type] - acc.balance;
      if (diff === 0) continue;
      await tx.savingAccount.update({ where: { id: acc.id }, data: { balance: targets[type] } });
      await tx.savingTransaction.create({
        data: {
          savingAccountId: acc.id,
          direction: diff > 0 ? "OPENING_BALANCE" : "WITHDRAW",
          amount: Math.abs(diff),
          description: diff > 0 ? "Saldo awal migrasi" : "Koreksi saldo awal migrasi",
          referenceNo: "MIGRASI",
          recordedById: p.actor.id,
          occurredAt: at,
        },
      });
      delta[type] += diff;
    }

    if (item.activeLoanType !== "NONE" && item.activeLoanRemaining > 0 && item.activeLoanRemainingTenor > 0) {
      const isGoods = item.activeLoanType === "GOODS";
      const marginRem = isGoods ? Math.min(item.activeLoanDeferredMargin, item.activeLoanRemaining) : 0;
      const schedule = generateInstallmentAmounts(item.activeLoanRemaining - marginRem, marginRem, item.activeLoanRemainingTenor);
      const startDue = item.nextDueDate ? new Date(`${item.nextDueDate}T12:00:00`) : addMonths(at, 1);
      await tx.loan.create({
        data: {
          loanNumber: `MIG-${isGoods ? "PB" : "PT"}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
          businessUnitId: unit.id,
          memberId: member.id,
          type: item.activeLoanType,
          isMigrated: true,
          principalAmount: item.activeLoanRemaining,
          remainingPrincipal: item.activeLoanRemaining,
          goodsName: isGoods ? item.activeLoanGoodsName || "Pinjaman Barang Migrasi" : null,
          marginAmount: marginRem,
          deferredMarginRemaining: marginRem,
          tenorMonths: item.activeLoanRemainingTenor,
          status: "DICAIRKAN",
          appliedAt: at,
          disbursedAt: at,
          installments: {
            create: schedule.map((row, idx) => ({
              installmentNo: idx + 1,
              dueDate: addMonths(startDue, idx),
              principalPortion: row.principalPortion,
              marginPortion: row.marginPortion,
              amount: row.amount,
              status: "PENDING",
            })),
          },
        },
      });
      importedLoans++;
      if (isGoods) {
        totalPiutangBarang += item.activeLoanRemaining;
        totalMarginTangguhan += marginRem;
      } else {
        totalPiutangTunai += item.activeLoanRemaining;
      }
    }
  }

  // Jurnal pembukaan seimbang; selisih ke Ekuitas Saldo Awal (3301)
  const lines: JournalLineInput[] = [
    { accountCode: COA_CODES.PIUTANG_TUNAI, debit: totalPiutangTunai },
    { accountCode: COA_CODES.PIUTANG_MURABAHAH, debit: totalPiutangBarang },
    { accountCode: COA_CODES.MARGIN_TANGGUHAN, credit: totalMarginTangguhan },
  ];
  const savingCoa = { POKOK: COA_CODES.SIMPANAN_POKOK, WAJIB: COA_CODES.SIMPANAN_WAJIB, SUKARELA: COA_CODES.SIMPANAN_SUKARELA };
  for (const type of ["POKOK", "WAJIB", "SUKARELA"] as const) {
    if (delta[type] > 0) lines.push({ accountCode: savingCoa[type], credit: delta[type] });
    if (delta[type] < 0) lines.push({ accountCode: savingCoa[type], debit: -delta[type] });
  }
  const debit = lines.reduce((s, l) => s + (l.debit ?? 0), 0);
  const credit = lines.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (debit > credit) lines.push({ accountCode: COA_CODES.EKUITAS_SALDO_AWAL, credit: debit - credit });
  if (credit > debit) lines.push({ accountCode: COA_CODES.EKUITAS_SALDO_AWAL, debit: credit - debit });

  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Migrasi Saldo Awal Anggota, Simpanan & Pinjaman Berjalan (${p.items.length} baris)`,
    referenceType: "OPENING_BALANCE",
    createdById: p.actor.id,
    lines,
  });

  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "IMPORT_OPENING_BALANCE",
    entityType: "Migration",
    details: { importedMembers, updatedMembers, importedLoans, delta },
  });

  return { importedMembers, updatedMembers, importedLoans };
}
