import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { COA_CODES, postJournalEntry, type JournalLineInput } from "../accounting";
import { logAudit } from "../audit";
import { addMonths, generateInstallmentAmounts } from "../format";
import { hasAnyRole, type SessionUser } from "../roles";
import { badRequest, forbidden, notFound } from "./errors";
import { getKspUnit, notifyRoles } from "./ledger";

type Tx = Prisma.TransactionClient;

export const migrationItemSchema = z.object({
  // NIP = kunci pencocokan. No. anggota opsional: anggota lama tetap memakai nomornya, anggota baru dibuat otomatis bila kosong.
  memberNumber: z.preprocess((v) => (v === undefined || v === null ? "" : String(v)), z.string().trim()).default(""),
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
  // defaultPasswordHash hanya untuk data DEMO. Impor data asli tidak membuat akun login: akun + password sementara
  // acak dibuat di menu Akun Pengguna (password bawaan yang sama untuk semua akun bisa dipakai mengambil alih akun).
  p: { actor: SessionUser; items: MigrationItem[]; at?: Date; defaultPasswordHash?: string }
) {
  const at = p.at ?? new Date();
  const unit = await getKspUnit(tx);

  // Validasi duplikat di dalam file
  const seen = new Set<string>();
  for (const [i, it] of p.items.entries()) {
    // Hanya NIP yang wajib unik; No. anggota di file boleh kosong/berulang (dibuat otomatis bila bentrok)
    if (seen.has(it.employeeId)) throw badRequest(`Baris ${i + 1}: NIP duplikat di dalam file (${it.employeeId})`);
    seen.add(it.employeeId);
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

  // Nomor anggota otomatis: ANG-xxxx berikutnya setelah nomor terbesar yang ada
  const existingNos = await tx.member.findMany({ where: { memberNumber: { startsWith: "ANG-" } }, select: { memberNumber: true } });
  let nextNo = existingNos.reduce((mx, m) => Math.max(mx, Number(m.memberNumber.slice(4)) || 0), 0);
  const autoNumber = async () => {
    for (;;) {
      nextNo += 1;
      const no = `ANG-${String(nextNo).padStart(4, "0")}`;
      if (!(await tx.member.findUnique({ where: { memberNumber: no } }))) return no;
    }
  };

  for (const item of p.items) {
    // Dicocokkan lewat NIP; No. anggota di file tidak dipakai untuk mencocokkan (bisa berupa nomor urut).
    let member = await tx.member.findUnique({ where: { employeeId: item.employeeId }, include: { savingAccounts: true } });
    if (!member) {
      let memberNumber = item.memberNumber;
      if (memberNumber) {
        const noUsed = await tx.member.findUnique({ where: { memberNumber } });
        if (noUsed) memberNumber = ""; // nomor di file sudah dipakai anggota lain (mis. nomor urut) → buat otomatis
      }
      if (!memberNumber) memberNumber = await autoNumber();
      member = await tx.member.create({
        data: {
          memberNumber,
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
      if (p.defaultPasswordHash && !(await tx.user.findUnique({ where: { username: uname } }))) {
        await tx.user.create({
          data: {
            username: uname,
            fullName: item.fullName,
            passwordHash: p.defaultPasswordHash,
            mustChangePassword: true, // password bawaan impor wajib diganti saat login pertama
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

export const openingBalanceSchema = z.object({
  pokok: z.number().int().min(0).default(0),
  wajib: z.number().int().min(0).default(0),
  sukarela: z.number().int().min(0).default(0),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal posisi saldo tidak valid"),
  note: z.string().trim().min(5, "Keterangan sumber saldo wajib diisi (min. 5 huruf)").max(300),
});
export type OpeningBalanceInput = z.infer<typeof openingBalanceSchema>;

/**
 * Tambah saldo awal simpanan satu anggota (input manual, pelengkap impor Excel).
 * Nominal DITAMBAHKAN ke saldo yang ada (bukan menimpa). Jurnal: D 3301 Ekuitas Saldo Awal / K simpanan.
 * Kontrol: hanya Sekretaris/Bendahara; tidak boleh untuk rekening sendiri; anggota harus aktif;
 * tanggal tidak boleh di masa depan atau di periode yang sudah tutup buku (dicek postJournalEntry);
 * Ketua & Pengawas diberi notifikasi, tercatat di audit trail.
 */
export async function addOpeningBalance(tx: Tx, p: { actor: SessionUser; memberId: string } & OpeningBalanceInput) {
  if (!hasAnyRole(p.actor, ["SEKRETARIS", "BENDAHARA"])) throw forbidden("Hanya Sekretaris/Bendahara yang dapat menambah saldo awal");
  if (p.actor.memberId === p.memberId) throw forbidden("Konflik kepentingan: saldo awal rekening sendiri harus diinput pengurus lain");
  const amounts = { POKOK: p.pokok, WAJIB: p.wajib, SUKARELA: p.sukarela } as const;
  const total = p.pokok + p.wajib + p.sukarela;
  if (total <= 0) throw badRequest("Isi minimal satu nominal saldo awal");
  const at = new Date(`${p.date}T12:00:00`);
  if (at.getTime() > Date.now() + 12 * 3600_000) throw badRequest("Tanggal posisi saldo tidak boleh di masa depan");

  const member = await tx.member.findUnique({ where: { id: p.memberId }, include: { savingAccounts: true } });
  if (!member) throw notFound("Anggota tidak ditemukan");
  if (member.status !== "ACTIVE") throw badRequest("Saldo awal hanya untuk anggota aktif");

  const unit = await getKspUnit(tx);
  const savingCoa = { POKOK: COA_CODES.SIMPANAN_POKOK, WAJIB: COA_CODES.SIMPANAN_WAJIB, SUKARELA: COA_CODES.SIMPANAN_SUKARELA };
  const lines: JournalLineInput[] = [{ accountCode: COA_CODES.EKUITAS_SALDO_AWAL, debit: total }];
  for (const type of ["POKOK", "WAJIB", "SUKARELA"] as const) {
    const amount = amounts[type];
    if (!amount) continue;
    const acc = member.savingAccounts.find((a) => a.type === type) ?? (await tx.savingAccount.create({ data: { memberId: member.id, type } }));
    await tx.savingAccount.update({ where: { id: acc.id }, data: { balance: { increment: amount } } });
    await tx.savingTransaction.create({
      data: {
        savingAccountId: acc.id,
        direction: "OPENING_BALANCE",
        amount,
        description: `Saldo awal (input manual): ${p.note.trim()}`.slice(0, 300),
        referenceNo: "SALDO-AWAL",
        recordedById: p.actor.id,
        occurredAt: at,
      },
    });
    lines.push({ accountCode: savingCoa[type], credit: amount });
  }

  await postJournalEntry(tx, {
    businessUnitId: unit.id,
    date: at,
    description: `Saldo awal simpanan ${member.memberNumber} (input manual)`,
    referenceType: "OPENING_BALANCE",
    referenceId: member.id,
    createdById: p.actor.id,
    lines,
  });
  await logAudit(tx, {
    userId: p.actor.id,
    role: p.actor.roles.join(","),
    action: "ADD_OPENING_BALANCE",
    entityType: "Member",
    entityId: member.id,
    details: { memberNumber: member.memberNumber, pokok: p.pokok, wajib: p.wajib, sukarela: p.sukarela, date: p.date, note: p.note.trim() },
  });
  await notifyRoles(
    tx,
    ["KETUA", "PENGAWAS"],
    `Saldo awal ditambahkan: ${member.memberNumber}`,
    `Saldo awal simpanan Rp ${total.toLocaleString("id-ID")} per ${p.date} diinput manual. Keterangan: ${p.note.trim()}`.slice(0, 500),
    p.actor.id
  );
  return { memberNumber: member.memberNumber, total };
}
