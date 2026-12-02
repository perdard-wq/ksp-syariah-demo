export function formatRupiah(amount: number): string {
  const prefix = amount < 0 ? "-Rp " : "Rp ";
  return prefix + Math.abs(Math.round(amount)).toLocaleString("id-ID");
}

export function formatDateId(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function getPeriodString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/**
 * Menentukan tanggal jatuh tempo angsuran ke-1 berdasarkan tanggal pencairan
 * dan tanggal cut-off payroll.
 * Jika pencairan <= cutoffDay, masuk payroll bulan berjalan; jika lewat, bulan berikutnya.
 */
export function computeFirstDueDate(disbursedAt: Date, cutoffDay: number): Date {
  const day = disbursedAt.getDate();
  const year = disbursedAt.getFullYear();
  const month = disbursedAt.getMonth();
  const targetMonth = day <= cutoffDay ? month : month + 1;
  return new Date(year, targetMonth, cutoffDay, 12, 0, 0, 0);
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate(), 12, 0, 0, 0);
}

/**
 * Menghasilkan daftar jadwal cicilan dengan pembulatan rupiah yang konsisten
 * (selisih pembulatan dibebankan pada angsuran terakhir).
 */
export function generateInstallmentAmounts(
  totalPrincipal: number,
  totalMargin: number,
  tenorMonths: number
): Array<{ principalPortion: number; marginPortion: number; amount: number }> {
  const basePrincipal = Math.floor(totalPrincipal / tenorMonths);
  const baseMargin = Math.floor(totalMargin / tenorMonths);

  let usedPrincipal = 0;
  let usedMargin = 0;
  const rows: Array<{ principalPortion: number; marginPortion: number; amount: number }> = [];

  for (let i = 1; i <= tenorMonths; i++) {
    const isLast = i === tenorMonths;
    const principalPortion = isLast ? totalPrincipal - usedPrincipal : basePrincipal;
    const marginPortion = isLast ? totalMargin - usedMargin : baseMargin;
    usedPrincipal += principalPortion;
    usedMargin += marginPortion;
    rows.push({
      principalPortion,
      marginPortion,
      amount: principalPortion + marginPortion,
    });
  }

  return rows;
}
