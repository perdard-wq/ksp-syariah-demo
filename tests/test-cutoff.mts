// Uji laporan keuangan cut-off per tanggal (hanya baca) — DB uji ksp_test.
const APP = new URL("../src", import.meta.url).href;
const { prisma } = await import(`${APP}/lib/prisma.ts`);
const S = await import(`${APP}/lib/services/statements.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };
try {
  const m = await S.buildFinancialStatements(prisma, { type: "BULAN", year: 2026, month: 11 });
  const c = await S.buildFinancialStatements(prisma, { type: "TANGGAL", year: 2026, from: "2026-11-01", to: "2026-11-30" });
  check("Cut-off 1–30 Nov = laporan bulanan Nov", m.posisiKeuangan.totalAssets === c.posisiKeuangan.totalAssets && m.phu.shu === c.phu.shu && m.arusKas.netChange === c.arusKas.netChange);
  for (const [from, to] of [["2026-01-01", "2026-04-28"], ["2026-09-01", "2026-09-22"], ["2026-09-01", "2026-10-15"], ["2026-11-10", "2026-11-25"], ["2026-01-01", "2026-12-02"]]) {
    const r = await S.buildFinancialStatements(prisma, { type: "TANGGAL", year: 2026, from, to });
    check(`Cut-off ${from} s.d. ${to}: neraca, arus kas, ekuitas konsisten`, r.checks.balanced && r.checks.cashFlowMatches && r.checks.equityMatches, JSON.stringify(r.checks));
  }
  let rejected = false;
  try { await S.buildFinancialStatements(prisma, { type: "TANGGAL", year: 2026, from: "2026-12-01", to: "2026-11-01" }); } catch { rejected = true; }
  check("Rentang tanggal terbalik ditolak", rejected);
} catch (e) { console.error("ERROR", (e as Error).message); fail++; }
console.log(`\nHasil: ${pass} lulus, ${fail} gagal (hanya baca)`);
await prisma.$disconnect();
