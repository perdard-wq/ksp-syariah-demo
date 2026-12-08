import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canView } from "@/lib/auth";
import { odsStatus } from "@/lib/services/ods";

export const dynamic = "force-dynamic";

type Task = { module: string; count: number; text: string };

/**
 * GET /api/dashboard — ringkasan Beranda: konteks tahun buku & tugas yang menunggu, HANYA sesuai peran pengguna.
 * Hanya jumlah (tanpa nama/nominal per anggota).
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const is = (r: Parameters<typeof canView>[1]) => canView(user, r);
  const now = new Date();
  const year = now.getFullYear();
  const tasks: Task[] = [];
  const add = (module: string, count: number, text: string) => { if (count > 0) tasks.push({ module, count, text }); };

  const jobs: Promise<void>[] = [];
  if (is(["VERIFIKATUR"])) jobs.push(prisma.loan.count({ where: { status: "DIAJUKAN" } }).then((n) => add("workflow", n, "pengajuan menunggu verifikasi")));
  if (is(["KETUA", "WAKIL_KETUA", "SEKRETARIS"])) jobs.push(prisma.loan.count({ where: { status: "TERVERIFIKASI" } }).then((n) => add("workflow", n, "pengajuan menunggu persetujuan")));
  if (is(["BENDAHARA"])) {
    jobs.push(prisma.loan.count({ where: { status: "DISETUJUI" } }).then((n) => add("workflow", n, "pinjaman siap dicairkan")));
    jobs.push(prisma.voluntarySavingRequest.count({ where: { status: "DIAJUKAN" } }).then((n) => add("sukarela", n, "formulir sukarela menunggu diproses")));
    jobs.push(prisma.officeLoan.count({ where: { status: "DISETUJUI" } }).then((n) => add("kantor", n, "pinjaman kantor menunggu pencairan")));
    jobs.push(prisma.payrollBatch.count({ where: { status: "DRAFT" } }).then((n) => add("payroll", n, "rekap potongan belum diposting")));
  }
  if (is(["KETUA", "WAKIL_KETUA"])) jobs.push(prisma.officeLoan.count({ where: { status: "DIAJUKAN" } }).then((n) => add("kantor", n, "pinjaman kantor menunggu persetujuan")));
  if (is(["PENGAWAS"])) jobs.push(prisma.shuArrearBatch.count({ where: { approvalStatus: "MENUNGGU_PENGAWAS" } }).then((n) => add("laporan", n, "berita acara SHU tertunda menunggu persetujuan Pengawas")));
  if (is(["KETUA", "BENDAHARA", "SEKRETARIS"])) {
    jobs.push(
      Promise.all([odsStatus(prisma, year - 1, now), odsStatus(prisma, year, now)]).then((list) => {
        const rows = list.flatMap((s) => s.schedule);
        add("laporan", rows.filter((r) => r.status === "TERLAMBAT").length, "laporan ODS terlambat disampaikan");
        add("laporan", rows.filter((r) => r.status === "SIAP_DISAMPAIKAN").length, "laporan ODS siap disampaikan");
      })
    );
  }
  if (is(["SEKRETARIS", "BENDAHARA"])) {
    const soon = new Date(now.getTime() + 90 * 86400000);
    jobs.push(prisma.member.count({ where: { status: { not: "INACTIVE" }, contractEndDate: { lt: now } } }).then((n) => add("members", n, "anggota lewat akhir masa kerja — proses keluar")));
    jobs.push(prisma.member.count({ where: { status: { not: "INACTIVE" }, contractEndDate: { gte: now, lte: soon } } }).then((n) => add("members", n, "anggota akan pensiun/mutasi/berakhir kontrak ≤ 3 bulan")));
  }
  jobs.push(prisma.approvalDelegation.count({ where: { fromUserId: user.id, status: "MENUNGGU" } }).then((n) => add("kuasa", n, "permohonan kuasa menunggu keputusan Anda")));
  if (is(["SEKRETARIS", "ADMIN"])) jobs.push(prisma.user.count({ where: { isActive: true, lockedUntil: { gt: now } } }).then((n) => add("akun", n, "akun terkunci karena salah password")));
  if (user.memberId) {
    jobs.push(
      prisma.loan.count({ where: { memberId: user.memberId, status: { in: ["DIAJUKAN", "TERVERIFIKASI", "DISETUJUI"] } } }).then((n) => add("anggota", n, "pengajuan pinjaman Anda sedang diproses"))
    );
  }

  const [lastLock] = await Promise.all([prisma.bookLock.findFirst({ orderBy: { period: "desc" }, select: { period: true } }), ...jobs]);
  return NextResponse.json(
    { context: { year, lastLockedPeriod: lastLock?.period ?? null }, tasks },
    { headers: { "Cache-Control": "no-store" } }
  );
}
