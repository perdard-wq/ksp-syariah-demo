"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId, getPeriodString } from "@/lib/format";
import type { AppRole } from "@/lib/roles";
import KopSurat, { TandaTangan } from "./KopSurat";
import DaftarPotongan from "./reports/DaftarPotongan";
import KartuPegawai from "./reports/KartuPegawai";
import CashAccountSelect from "./CashAccountSelect";
import LaporanKeuanganLengkap from "./LaporanKeuanganLengkap";
import TutupBukuTab from "./TutupBukuTab";
import ShuTertundaTab from "./ShuTertundaTab";
import OdsTab from "./OdsTab";

interface AccountBalance {
  code: string;
  name: string;
  category: string;
  balance: number;
}

interface JournalEntryRow {
  id: string;
  entryNumber: string;
  date: string;
  description: string;
  lines: Array<{ id: string; debit: number; credit: number; account: { code: string; name: string } }>;
}

interface PL {
  revenues: AccountBalance[];
  expenses: AccountBalance[];
  totalRevenue: number;
  totalExpense: number;
}

interface MonthlyReport {
  period: string;
  neraca: {
    assets: AccountBalance[];
    liabilities: AccountBalance[];
    equity: AccountBalance[];
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    isBalanced: boolean;
  };
  phu: PL & { shuBulanIni: number };
  phuYtd: PL & { shu: number };
  trialBalance: {
    rows: Array<{ code: string; name: string; debit: number; credit: number }>;
    totalDebit: number;
    totalCredit: number;
  };
  cashFlow: { cashIn: number; cashOut: number; netCashFlow: number; closingBalance: number };
  journals: JournalEntryRow[];
}

interface MemberSimple {
  id: string;
  memberNumber: string;
  fullName: string;
  status: string;
}

interface ShuReport {
  year: number;
  status: "SIMULASI" | "DITETAPKAN";
  finalizedAt: string | null;
  revenues: Array<{ code: string; name: string; amount: number }>;
  expenses: Array<{ code: string; name: string; amount: number }>;
  totalRevenue: number;
  totalExpense: number;
  netShu: number;
  percentTotal: number;
  allocations: Array<{ key: string; label: string; percent: number; amount: number; accountCode: string }>;
  distribution: Array<{
    memberId: string;
    memberNumber: string;
    fullName: string;
    savingBase: number;
    financingBase: number;
    savingServiceShare: number;
    loanServiceShare: number;
    totalShare: number;
    paidAt?: string | null;
    paidMethod?: string | null;
  }>;
  notes: string[];
  ratDecisionNo?: string | null;
  ratDecisionDate?: string | null;
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return `${MONTHS[m - 1] ?? ""} ${y}`;
};

const tabStyle = (active: boolean) =>
  active ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : { backgroundColor: "var(--surface)" };

function Row({ label, value, strong, muted }: { label: string; value: number; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-bold pt-1.5" : ""}`} style={strong ? { borderTop: "1px solid var(--border)" } : undefined}>
      <span style={muted ? { color: "var(--muted)" } : undefined}>{label}</span>
      <span className="tabular-nums whitespace-nowrap">{formatRupiah(value)}</span>
    </div>
  );
}

export default function LaporanTab({ settings, userRoles }: { settings: Record<string, string>; userRoles: AppRole[] }) {
  const [subTab, setSubTab] = useState<"monthly" | "lengkap" | "tutup" | "potongan" | "simpanan" | "utang" | "shu" | "shuTertunda" | "ods">("monthly");
  const canSeeClosing = userRoles.some((r) => ["KETUA", "WAKIL_KETUA", "BENDAHARA", "PENGAWAS", "ADMIN"].includes(r));
  const canSeeOds = canSeeClosing || userRoles.includes("SEKRETARIS");
  const [period, setPeriod] = useState(getPeriodString());
  const [monthly, setMonthly] = useState<MonthlyReport | null>(null);
  const [members, setMembers] = useState<MemberSimple[]>([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [shu, setShu] = useState<ShuReport | null>(null);
  const [shuMsg, setShuMsg] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const canFinalizeShu = userRoles.some((r) => ["KETUA", "BENDAHARA"].includes(r));
  const canPayShu = userRoles.some((r) => ["BENDAHARA"].includes(r));
  const [shuAcc, setShuAcc] = useState("");
  const isKetua = userRoles.some((r) => ["KETUA"].includes(r));

  useEffect(() => {
    const ctrl = new AbortController();
    setLoadErr(null);
    fetch(`/api/reports/monthly?period=${period}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setMonthly(d))
      .catch((e) => { if ((e as Error).name !== "AbortError") setLoadErr("Tidak dapat terhubung ke server. Periksa jaringan kantor, lalu muat ulang halaman."); });
    return () => ctrl.abort();
  }, [period]);

  useEffect(() => {
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.members?.length) setMembers(d.members);
      })
      .catch(() => {}); // daftar anggota hanya untuk pilihan kartu anggota; laporan lain tetap bisa dibuka
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/reports/shu?year=${year}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setShu(d))
      .catch((e) => { if ((e as Error).name !== "AbortError") setLoadErr("Tidak dapat terhubung ke server. Periksa jaringan kantor, lalu muat ulang halaman."); });
    return () => ctrl.abort();
  }, [year]);

  async function finalizeShu() {
    const ratDecisionNo = prompt(
      `Penetapan SHU ${year} harus berdasarkan keputusan Rapat Anggota Tahunan (RAT), termasuk persentase alokasinya.\nPastikan persentase di menu Pengaturan sudah sama dengan keputusan RAT.\n\nNomor keputusan / berita acara RAT:`,
      ""
    );
    if (!ratDecisionNo) return;
    const ratDecisionDate = prompt("Tanggal keputusan RAT (format TTTT-BB-HH, mis. 2027-02-20):", "");
    if (!ratDecisionDate) return;
    if (!confirm(`Tetapkan & bukukan SHU ${year} berdasarkan RAT No. ${ratDecisionNo} tanggal ${ratDecisionDate}? Jurnal penutup tidak dapat dibatalkan dari aplikasi.`)) return;
    setShuMsg(null);
    const res = await fetch("/api/reports/shu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "finalize", year, ratDecisionNo, ratDecisionDate }),
    });
    const d = await res.json();
    if (!res.ok) {
      setShuMsg(d.error || "Gagal menetapkan SHU");
      return;
    }
    setShu(d);
    setShuMsg(`SHU ${year} berhasil ditetapkan dan dibukukan.`);
  }

  async function payShu(method: "SUKARELA" | "KAS") {
    let referenceNo: string | undefined;
    if (method === "KAS") {
      const r = prompt("Bayar SHU tunai/transfer ke semua anggota yang belum dibayar.\n\nNo. bukti transfer massal / kuitansi (wajib):", "");
      if (!r) return;
      referenceNo = r;
    } else if (!confirm(`Kreditkan SHU ${year} ke Simpanan Sukarela semua anggota aktif yang belum dibayar? (tanpa kas keluar)`)) return;
    setShuMsg(null);
    const res = await fetch("/api/reports/shu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pay", year, method, referenceNo, cashAccountCode: method === "KAS" ? shuAcc || undefined : undefined }),
    });
    const d = await res.json();
    if (!res.ok) {
      setShuMsg(d.error || "Gagal membayarkan SHU");
      return;
    }
    setShu(d);
    const pr = d.payResult;
    setShuMsg(
      `SHU dibayarkan ke ${pr.count} anggota (${formatRupiah(pr.total)}).` +
        (pr.skippedInactive ? ` ${pr.skippedInactive} anggota yang sudah keluar belum dibayar — gunakan tombol Tunai/Transfer.` : "")
    );
  }

  const shuUnpaid = shu?.status === "DITETAPKAN" ? shu.distribution.filter((d) => d.totalShare > 0 && !d.paidAt) : [];
  const shuAnyPaid = shu?.status === "DITETAPKAN" && shu.distribution.some((d) => !!d.paidAt);

  async function cancelShuFn() {
    const reason = prompt(
      `BATALKAN penetapan SHU ${year}?\n\nJurnal penutup akan dibalik pada tanggal aslinya dan status kembali ke SIMULASI, sehingga SHU dapat ditetapkan ulang. Tercatat di Audit Trail.\n\nAlasan (min. 10 karakter, mis. nomor keputusan RAT perubahan):`,
      ""
    );
    if (!reason) return;
    setShuMsg(null);
    const res = await fetch("/api/reports/shu", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel", year, reason }) });
    const d = await res.json();
    if (!res.ok) {
      setShuMsg(d.error || "Gagal membatalkan penetapan SHU");
      return;
    }
    setShu(d);
    setShuMsg(`Penetapan SHU ${year} dibatalkan (jurnal ${d.cancelResult?.reversedJournal ?? "-"} dibalik). Status kembali SIMULASI.`);
  }

  return (
    <div className="space-y-4">
      {loadErr && (
        <div role="alert" className="text-xs px-3 py-2 rounded-lg font-medium no-print" style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}>{loadErr}</div>
      )}
      <div className="tab-pills no-print">
        <button onClick={() => setSubTab("monthly")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "monthly")}>
          Laporan Bulanan (PSAK)
        </button>
        <button onClick={() => setSubTab("lengkap")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "lengkap")}>
          Laporan Keuangan Lengkap
        </button>
        {canSeeClosing && (
          <button onClick={() => setSubTab("tutup")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "tutup")}>
            Tutup Buku &amp; Penyisihan
          </button>
        )}
        <button onClick={() => setSubTab("potongan")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "potongan")}>
          Daftar Potongan Bulanan
        </button>
        <button onClick={() => setSubTab("simpanan")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "simpanan")}>
          Kartu Simpanan
        </button>
        <button onClick={() => setSubTab("utang")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "utang")}>
          Kartu Utang
        </button>
        <button onClick={() => setSubTab("shu")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "shu")}>
          Laporan SHU Tahunan
        </button>
        {canSeeClosing && (
          <button onClick={() => setSubTab("shuTertunda")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "shuTertunda")}>
            SHU Tertunda
          </button>
        )}
        {canSeeOds && (
          <button onClick={() => setSubTab("ods")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={tabStyle(subTab === "ods")}>
            Pelaporan ODS
          </button>
        )}
      </div>

      {/* ============================ LAPORAN BULANAN ============================ */}
      {subTab === "monthly" && (
        <div className="space-y-4">
          <KopSurat settings={settings} title="Laporan Keuangan Bulanan" subtitle={`Periode ${periodLabel(period)}`} />
          <div className="card-box rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-3">
              <h2 className="font-semibold text-sm">Laporan Keuangan &amp; Jurnal</h2>
              <input
                type="month"
                value={period}
                onChange={(e) => e.target.value && setPeriod(e.target.value)}
                aria-label="Periode laporan"
                className="px-2.5 py-1.5 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
            </div>
            <div className="flex gap-2">
              <a href={`/api/reports/monthly?period=${period}&format=xlsx`} className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
                Ekspor Excel (.xlsx)
              </a>
              <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                Cetak / PDF
              </button>
            </div>
          </div>

          {!monthly && <div className="card-box rounded-xl p-5 text-xs" style={{ color: "var(--muted)" }}>Memuat laporan…</div>}

          {monthly && (
            <>
              {!monthly.neraca.isBalanced && (
                <div className="text-xs px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}>
                  Peringatan: Neraca tidak seimbang. Periksa jurnal periode ini.
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="card-box rounded-xl p-4 space-y-1.5 text-xs">
                  <div className="font-semibold text-sm" style={{ color: "var(--primary)" }}>Neraca — Aset</div>
                  <div className="text-[11px]" style={{ color: "var(--muted)" }}>Per akhir {periodLabel(period)}</div>
                  {monthly.neraca.assets.map((a) => (
                    <Row key={a.code} label={`${a.code} ${a.name}`} value={a.balance} muted />
                  ))}
                  <Row label="Total Aset" value={monthly.neraca.totalAssets} strong />
                </div>

                <div className="card-box rounded-xl p-4 space-y-1.5 text-xs">
                  <div className="font-semibold text-sm" style={{ color: "var(--accent)" }}>Neraca — Liabilitas &amp; Ekuitas</div>
                  <div className="text-[11px] font-semibold pt-1">Liabilitas</div>
                  {monthly.neraca.liabilities.map((a) => (
                    <Row key={a.code} label={`${a.code} ${a.name}`} value={a.balance} muted />
                  ))}
                  <Row label="Total Liabilitas" value={monthly.neraca.totalLiabilities} strong />
                  <div className="text-[11px] font-semibold pt-2">Ekuitas</div>
                  {monthly.neraca.equity.map((a) => (
                    <Row key={a.code} label={`${a.code === "SHU" ? "" : a.code + " "}${a.name}`} value={a.balance} muted />
                  ))}
                  <Row label="Total Liabilitas + Ekuitas" value={monthly.neraca.totalLiabilities + monthly.neraca.totalEquity} strong />
                </div>

                <div className="card-box rounded-xl p-4 space-y-1.5 text-xs">
                  <div className="font-semibold text-sm">Laba Rugi (PHU)</div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ color: "var(--muted)" }}>
                        <th className="text-left font-medium py-1">Akun</th>
                        <th className="text-right font-medium py-1">Bulan Ini</th>
                        <th className="text-right font-medium py-1">s.d. Bulan Ini</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthly.phu.revenues.map((r) => (
                        <tr key={r.code}>
                          <td className="py-0.5">{r.name}</td>
                          <td className="py-0.5 text-right tabular-nums">{formatRupiah(r.balance)}</td>
                          <td className="py-0.5 text-right tabular-nums">{formatRupiah(monthly.phuYtd.revenues.find((x) => x.code === r.code)?.balance ?? 0)}</td>
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td className="py-0.5">Total Pendapatan</td>
                        <td className="py-0.5 text-right tabular-nums">{formatRupiah(monthly.phu.totalRevenue)}</td>
                        <td className="py-0.5 text-right tabular-nums">{formatRupiah(monthly.phuYtd.totalRevenue)}</td>
                      </tr>
                      {monthly.phu.expenses.map((e) => (
                        <tr key={e.code}>
                          <td className="py-0.5">{e.name}</td>
                          <td className="py-0.5 text-right tabular-nums">({formatRupiah(e.balance)})</td>
                          <td className="py-0.5 text-right tabular-nums">({formatRupiah(monthly.phuYtd.expenses.find((x) => x.code === e.code)?.balance ?? 0)})</td>
                        </tr>
                      ))}
                      <tr className="font-bold" style={{ borderTop: "1px solid var(--border)" }}>
                        <td className="py-1">SHU</td>
                        <td className="py-1 text-right tabular-nums">{formatRupiah(monthly.phu.shuBulanIni)}</td>
                        <td className="py-1 text-right tabular-nums">{formatRupiah(monthly.phuYtd.shu)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="pt-2 space-y-1" style={{ borderTop: "1px solid var(--border)" }}>
                    <div className="font-semibold">Arus Kas Bulan Ini</div>
                    <Row label="Kas masuk" value={monthly.cashFlow.cashIn} muted />
                    <Row label="Kas keluar" value={monthly.cashFlow.cashOut} muted />
                    <Row label="Saldo kas akhir" value={monthly.cashFlow.closingBalance} strong />
                  </div>
                </div>
              </div>

              <div className="card-box rounded-xl p-5 space-y-3 overflow-x-auto">
                <h3 className="font-semibold text-sm">Neraca Saldo (Trial Balance) per akhir {periodLabel(period)}</h3>
                <table className="w-full text-left text-xs">
                  <thead className="surface-box">
                    <tr>
                      <th className="py-2 px-2.5">Kode</th>
                      <th className="py-2 px-2.5">Nama Akun</th>
                      <th className="py-2 px-2.5 text-right">Debit</th>
                      <th className="py-2 px-2.5 text-right">Kredit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                    {monthly.trialBalance.rows.map((r) => (
                      <tr key={r.code}>
                        <td className="py-1.5 px-2.5">{r.code}</td>
                        <td className="py-1.5 px-2.5">{r.name}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{r.debit ? formatRupiah(r.debit) : "-"}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{r.credit ? formatRupiah(r.credit) : "-"}</td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td className="py-1.5 px-2.5" colSpan={2}>TOTAL {monthly.trialBalance.totalDebit === monthly.trialBalance.totalCredit ? "(seimbang)" : "(TIDAK SEIMBANG)"}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(monthly.trialBalance.totalDebit)}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(monthly.trialBalance.totalCredit)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="card-box rounded-xl p-5 space-y-3 overflow-x-auto">
                <h3 className="font-semibold text-sm">Jurnal Umum {periodLabel(period)} ({monthly.journals.length} entri)</h3>
                <table className="w-full text-left text-xs">
                  <thead className="surface-box">
                    <tr>
                      <th className="py-2 px-2.5">Tanggal / No</th>
                      <th className="py-2 px-2.5">Keterangan</th>
                      <th className="py-2 px-2.5">Akun</th>
                      <th className="py-2 px-2.5 text-right">Debit</th>
                      <th className="py-2 px-2.5 text-right">Kredit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                    {monthly.journals.flatMap((j) =>
                      j.lines.map((l, idx) => (
                        <tr key={l.id}>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">{idx === 0 ? <>{formatDateId(j.date)}<div className="text-[10px]" style={{ color: "var(--muted)" }}>{j.entryNumber}</div></> : ""}</td>
                          <td className="py-1.5 px-2.5">{idx === 0 ? j.description : ""}</td>
                          <td className="py-1.5 px-2.5">{l.account.code} {l.account.name}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">{l.debit > 0 ? formatRupiah(l.debit) : "-"}</td>
                          <td className="py-1.5 px-2.5 text-right tabular-nums">{l.credit > 0 ? formatRupiah(l.credit) : "-"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <TandaTangan />
            </>
          )}
        </div>
      )}

      {/* ============================ DAFTAR POTONGAN & KARTU PEGAWAI ============================ */}
      {subTab === "lengkap" && <LaporanKeuanganLengkap settings={settings} canEditCalk={userRoles.some((r) => ["BENDAHARA", "SEKRETARIS", "KETUA"].includes(r))} />}
      {subTab === "tutup" && canSeeClosing && <TutupBukuTab userRoles={userRoles} />}
      {subTab === "shuTertunda" && canSeeClosing && <ShuTertundaTab userRoles={userRoles} />}
      {subTab === "ods" && canSeeOds && <OdsTab userRoles={userRoles} />}
      {subTab === "potongan" && <DaftarPotongan settings={settings} defaultPeriod={getPeriodString()} />}
      {subTab === "simpanan" && members.length > 0 && <KartuPegawai kind="simpanan" settings={settings} members={members} />}
      {subTab === "utang" && members.length > 0 && <KartuPegawai kind="utang" settings={settings} members={members} />}

      {/* ============================ LAPORAN SHU ============================ */}
      {subTab === "shu" && (
        <div className="card-box rounded-xl p-5 space-y-4">
          <KopSurat settings={settings} title={`Perhitungan & Distribusi SHU Tahun Buku ${year}`} subtitle={shu ? `Status: ${shu.status}` : undefined} />
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 no-print" style={{ borderBottom: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2">
              <h2 className="font-semibold text-sm">Laporan SHU Tahun</h2>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                aria-label="Tahun buku"
                className="px-3 py-1.5 rounded-lg text-xs w-24"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              {shu && (
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full font-semibold"
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--${shu.status === "DITETAPKAN" ? "success" : "warning"}) 16%, transparent)`,
                    color: `var(--${shu.status === "DITETAPKAN" ? "success" : "warning"})`,
                  }}
                >
                  {shu.status}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <a href={`/api/reports/shu?year=${year}&format=xlsx`} className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
                Ekspor Excel (.xlsx)
              </a>
              <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                Cetak / PDF
              </button>
              {canFinalizeShu && shu?.status === "SIMULASI" && (
                <button onClick={finalizeShu} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: "var(--accent)", color: "#0B1B3F" }}>
                  Tetapkan &amp; Bukukan SHU
                </button>
              )}
              {isKetua && shu?.status === "DITETAPKAN" && !shuAnyPaid && (
                <button onClick={cancelShuFn} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box" style={{ color: "var(--error)" }}>
                  Batalkan Penetapan
                </button>
              )}
              {canPayShu && shuUnpaid.length > 0 && (
                <>
                  <button onClick={() => payShu("SUKARELA")} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: "var(--accent)", color: "#0B1B3F" }}>
                    Bayar SHU ke Simpanan Sukarela
                  </button>
                  <button onClick={() => payShu("KAS")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">
                    Bayar SHU Tunai/Transfer
                  </button>
                  <div className="w-56"><CashAccountSelect value={shuAcc} onChange={setShuAcc} label="Tunai/transfer dari" /></div>
                </>
              )}
            </div>
          </div>

          {shu?.status === "DITETAPKAN" && shu.ratDecisionNo && (
            <div className="text-xs px-3 py-2 rounded-lg surface-box">
              Dasar penetapan: Keputusan RAT No. <strong>{shu.ratDecisionNo}</strong>
              {shu.ratDecisionDate && <> tanggal {formatDateId(shu.ratDecisionDate)}</>}
              {" • "}SHU anggota belum dibayar: <strong>{shuUnpaid.length}</strong> orang ({formatRupiah(shuUnpaid.reduce((s, d) => s + d.totalShare, 0))})
            </div>
          )}
          {shuMsg && <div className="text-xs px-3 py-2 rounded-lg surface-box no-print">{shuMsg}</div>}
          {shu?.notes.map((n) => (
            <div key={n} className="text-xs px-3 py-2 rounded-lg" style={{ backgroundColor: "color-mix(in srgb, var(--info) 10%, transparent)", color: "var(--info)" }}>
              {n}
            </div>
          ))}

          {shu && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5 surface-box rounded-lg p-3">
                  <div className="font-semibold text-sm">Perhitungan SHU Bersih</div>
                  {shu.revenues.map((r) => <Row key={r.code} label={`${r.code} ${r.name}`} value={r.amount} muted />)}
                  <Row label="Total Pendapatan (4xxx)" value={shu.totalRevenue} strong />
                  {shu.expenses.map((e) => <Row key={e.code} label={`${e.code} ${e.name}`} value={-e.amount} muted />)}
                  <Row label="Total Beban (5xxx)" value={-shu.totalExpense} strong />
                  <Row label={`SHU Bersih ${shu.year}`} value={shu.netShu} strong />
                </div>
                <div className="surface-box rounded-lg p-3">
                  <div className="font-semibold text-sm mb-1.5">Alokasi SHU sesuai AD/ART</div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ color: "var(--muted)" }}>
                        <th className="text-left font-medium py-1">Pos</th>
                        <th className="text-right font-medium py-1">%</th>
                        <th className="text-right font-medium py-1">Akun</th>
                        <th className="text-right font-medium py-1">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shu.allocations.map((a) => (
                        <tr key={a.key}>
                          <td className="py-0.5">{a.label}</td>
                          <td className="py-0.5 text-right tabular-nums">{a.percent}</td>
                          <td className="py-0.5 text-right">{a.accountCode}</td>
                          <td className="py-0.5 text-right tabular-nums">{formatRupiah(a.amount)}</td>
                        </tr>
                      ))}
                      <tr className="font-bold" style={{ borderTop: "1px solid var(--border)" }}>
                        <td className="py-1">Total</td>
                        <td className="py-1 text-right tabular-nums">{shu.percentTotal}</td>
                        <td />
                        <td className="py-1 text-right tabular-nums">{formatRupiah(shu.allocations.reduce((s, a) => s + a.amount, 0))}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="overflow-x-auto">
                <h3 className="font-semibold text-sm mb-2">Distribusi SHU per Anggota (Jasa Simpanan &amp; Jasa Pinjaman)</h3>
                <table className="w-full text-left text-xs">
                  <thead className="surface-box">
                    <tr>
                      <th className="py-2 px-2.5">Anggota</th>
                      <th className="py-2 px-2.5 text-right">Saldo Simpanan 31/12</th>
                      <th className="py-2 px-2.5 text-right">Partisipasi Pembiayaan</th>
                      <th className="py-2 px-2.5 text-right">Jasa Simpanan</th>
                      <th className="py-2 px-2.5 text-right">Jasa Pinjaman</th>
                      <th className="py-2 px-2.5 text-right font-semibold">Total SHU</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                    {shu.distribution.map((d) => (
                      <tr key={d.memberId}>
                        <td className="py-1.5 px-2.5 font-medium">{d.memberNumber} — {d.fullName}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(d.savingBase)}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(d.financingBase)}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(d.savingServiceShare)}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(d.loanServiceShare)}</td>
                        <td className="py-1.5 px-2.5 text-right tabular-nums font-bold" style={{ color: "var(--success)" }}>
                          {formatRupiah(d.totalShare)}
                          {d.paidAt && (
                            <div className="text-[10px] font-medium" style={{ color: "var(--muted)" }}>
                              dibayar {formatDateId(d.paidAt)} • {d.paidMethod === "SUKARELA" ? "ke Sukarela" : "Tunai/Transfer"}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td className="py-1.5 px-2.5">TOTAL</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(shu.distribution.reduce((s, d) => s + d.savingBase, 0))}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(shu.distribution.reduce((s, d) => s + d.financingBase, 0))}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(shu.distribution.reduce((s, d) => s + d.savingServiceShare, 0))}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(shu.distribution.reduce((s, d) => s + d.loanServiceShare, 0))}</td>
                      <td className="py-1.5 px-2.5 text-right tabular-nums">{formatRupiah(shu.distribution.reduce((s, d) => s + d.totalShare, 0))}</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-[11px] mt-2" style={{ color: "var(--muted)" }}>
                  Jasa Simpanan dibagi proporsional terhadap saldo simpanan (pokok + wajib + sukarela) per 31 Desember. Jasa Pinjaman dibagi proporsional
                  terhadap partisipasi pembiayaan tahun berjalan (biaya administrasi pinjaman &amp; jasa pembiayaan yang dibayar tahun ini).
                </p>
              </div>
              <TandaTangan leftRole="Bendahara" rightRole="Ketua" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
