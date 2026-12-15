"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import KopSurat, { TandaTangan } from "./KopSurat";
import CalkPart from "./CalkPart";
import type { CalkNoteView, CalkSection } from "@/lib/calk";

type Row = { code: string; name: string; balance: number };
interface Report {
  type: string;
  title: string;
  from: string;
  to: string;
  posisiKeuangan: {
    asetGroups: Array<{ label: string; rows: Row[]; total: number }>;
    liabilities: Row[];
    totalLiabilities: number;
    equity: Row[];
    totalEquity: number;
    totalAssets: number;
  };
  phu: {
    revenues: Array<{ code: string; name: string; anggota: number; nonAnggota: number }>;
    expenses: Array<{ code: string; name: string; amount: number }>;
    revAnggota: number;
    revNonAnggota: number;
    totalRevenue: number;
    totalExpense: number;
    shu: number;
    totalComprehensive: number;
  };
  perubahanEkuitas: { rows: Array<{ code: string; name: string; opening: number; increase: number; decrease: number; closing: number }>; totalOpening: number; totalClosing: number };
  arusKas: {
    operasi: { rows: Array<{ label: string; amount: number }>; total: number };
    investasi: { rows: Array<{ label: string; amount: number }>; total: number };
    pendanaan: { rows: Array<{ label: string; amount: number }>; total: number };
    netChange: number;
    cashOpening: number;
    cashClosing: number;
  };
  danaKebajikan: { opening: number; sources: Array<{ label: string; amount: number }>; uses: Array<{ label: string; amount: number }>; closing: number; nonHalalBalance: number };
  calk: {
    general: { name: string; address: string; legal: string; kuk: number; membersText: string };
    basis: string[];
    policies: string[];
    cashAccounts: Array<{ code: string; label: string; kind: string; bankName: string | null; accountNumber: string | null; isSyariah: boolean; balance: number }>;
    allowance: { summary: Array<{ key: string; label: string; rate: number; count: number; outstanding: number; allowance: number }>; required: number; booked: number };
    fixedAssets: Array<{ id: string; name: string; acquiredAt: string; cost: number; accumulated: number; bookValue: number; usefulLifeMonths: number }>;
    relatedParties: Array<{ name: string; memberNumber: string; position: string; loanOutstanding: number; savings: number }>;
    events: string[];
    reconciliations: Array<{ account: string; statementBalance: number; ledgerBalance: number; difference: number; note: string | null }>;
    periodKey: string;
    notes: Partial<Record<CalkSection, CalkNoteView>>;
  };
  checks: { balanced: boolean; cashFlowMatches: boolean; equityMatches: boolean };
  schedule: Array<{ type: string; label: string; periodYear: number; due: string }>;
}

const TYPES = [
  { v: "BULAN", l: "Bulanan (internal)" },
  { v: "TW1", l: "Triwulan I (Jan–Mar)" },
  { v: "SEM1", l: "Triwulan II / Semester I (Jan–Jun)" },
  { v: "TW3", l: "Triwulan III (Jan–Sep)" },
  { v: "TAHUN", l: "Tahunan (Jan–Des)" },
  { v: "TANGGAL", l: "Cut-off per tanggal" },
];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const money = (n: number) => (n < 0 ? `(${formatRupiah(-n)})` : formatRupiah(n));

function Line({ label, value, strong, indent }: { label: string; value: number | string; strong?: boolean; indent?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-0.5 ${strong ? "font-bold" : ""}`} style={strong ? { borderTop: "1px solid var(--border)" } : undefined}>
      <span style={indent ? { paddingLeft: 12, color: "var(--muted)" } : undefined}>{label}</span>
      <span className="tabular-nums">{typeof value === "number" ? money(value) : value}</span>
    </div>
  );
}

function Section({ no, title, children }: { no: number; title: string; children: React.ReactNode }) {
  return (
    <section className="card-box rounded-xl p-5 space-y-2 text-xs break-inside-avoid">
      <h3 className="font-semibold text-sm">
        {no}. {title}
      </h3>
      {children}
    </section>
  );
}

/** Laporan keuangan lengkap koperasi (Permenkop UKM 2/2024 berbasis SAK EP + penyajian syariah). */
export default function LaporanKeuanganLengkap({ settings, canEditCalk = false }: { settings: Record<string, string>; canEditCalk?: boolean }) {
  const [reloadKey, setReloadKey] = useState(0);
  const now = new Date();
  const [type, setType] = useState("BULAN");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [fromDate, setFromDate] = useState(ymd(new Date(now.getFullYear(), 0, 1)));
  const [toDate, setToDate] = useState(ymd(now));
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const qs = type === "TANGGAL" ? `type=TANGGAL&year=${year}&month=${month}&from=${fromDate}&to=${toDate}` : `type=${type}&year=${year}&month=${month}`;

  useEffect(() => {
    const ctrl = new AbortController();
    setErr(null);
    fetch(`/api/reports/financial?${qs}`, { signal: ctrl.signal })
      .then(async (res) => (res.ok ? setR(await res.json()) : setErr((await res.json().catch(() => ({}))).error || "Laporan gagal disusun. Coba muat ulang; bila berulang, hubungi Bendahara/Admin.")))
      .catch((e) => { if ((e as Error).name !== "AbortError") setErr("Tidak dapat terhubung ke server. Periksa jaringan kantor, lalu muat ulang halaman."); });
    return () => ctrl.abort();
  }, [qs, reloadKey]);

  const pk = r?.posisiKeuangan;
  return (
    <div className="space-y-4">
      <div className="card-box rounded-xl p-4 flex flex-wrap items-end gap-3 no-print text-xs">
        <label>
          <span style={{ color: "var(--muted)" }}>Jenis laporan</span>
          <select value={type} onChange={(e) => setType(e.target.value)} className="block mt-1 px-3 py-2 rounded-lg" style={inputStyle}>
            {TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
          </select>
        </label>
        {type === "TANGGAL" ? (
          <>
            <label>
              <span style={{ color: "var(--muted)" }}>Dari tanggal</span>
              <input type="date" value={fromDate} max={toDate} onChange={(e) => e.target.value && setFromDate(e.target.value)} className="block mt-1 px-3 py-2 rounded-lg" style={inputStyle} />
            </label>
            <label>
              <span style={{ color: "var(--muted)" }}>Cut-off (sampai tanggal)</span>
              <input type="date" value={toDate} min={fromDate} onChange={(e) => e.target.value && setToDate(e.target.value)} className="block mt-1 px-3 py-2 rounded-lg" style={inputStyle} />
            </label>
            <span className="self-center max-w-xs" style={{ color: "var(--muted)" }}>Neraca per akhir hari cut-off; PHU, arus kas &amp; perubahan ekuitas untuk rentang tanggal.</span>
          </>
        ) : (
          <label>
            <span style={{ color: "var(--muted)" }}>Tahun</span>
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="block mt-1 w-24 px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
        )}
        {type === "BULAN" && (
          <label>
            <span style={{ color: "var(--muted)" }}>Bulan</span>
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="block mt-1 px-3 py-2 rounded-lg" style={inputStyle}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2000, i, 1).toLocaleDateString("id-ID", { month: "long" })}</option>)}
            </select>
          </label>
        )}
        <div className="flex gap-2 ml-auto">
          <a href={`/api/reports/financial?${qs}&format=xlsx`} className="px-3 py-2 rounded-lg font-medium surface-box">Ekspor Excel (untuk ODS Mandiri)</a>
          <button onClick={() => window.print()} className="px-3 py-2 rounded-lg font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Cetak / PDF</button>
        </div>
      </div>

      {r && type !== "TANGGAL" && (
        <div className="card-box rounded-xl p-4 text-xs space-y-1 no-print">
          <div className="font-semibold text-sm">Jadwal laporan wajib {year} (KUK {r.calk.general.kuk}, Permenkop UKM 2/2024)</div>
          <div className="flex flex-wrap gap-2">
            {r.schedule.map((s) => {
              const days = Math.ceil((new Date(s.due).getTime() - Date.now()) / 86400000);
              return (
                <span key={s.type} className="px-2 py-1 rounded-lg surface-box">
                  {s.label}: <strong>{formatDateId(s.due)}</strong>
                  {days >= 0 && days <= 30 && <span style={{ color: days <= 7 ? "var(--error)" : "var(--warning)" }}> ({days} hari lagi)</span>}
                </span>
              );
            })}
          </div>
          <div style={{ color: "var(--muted)" }}>Diunggah lewat ODS Mandiri Kemenkop UKM dan ditandatangani pengurus. Kategori KUK diatur di menu Pengaturan.</div>
        </div>
      )}

      {err && <div className="text-xs px-3 py-2 rounded-lg" style={{ color: "var(--error)" }}>{err}</div>}
      {r && pk && (
        <div className="space-y-4">
          <KopSurat settings={settings} title="Laporan Keuangan" subtitle={`${r.title} • per ${formatDateId(r.to)}`} />
          <div className="flex flex-wrap gap-2 text-[11px] no-print">
            {[
              [r.checks.balanced, "Aset = Liabilitas + Ekuitas"],
              [r.checks.cashFlowMatches, "Arus kas = perubahan saldo kas"],
              [r.checks.equityMatches, "Perubahan ekuitas = ekuitas neraca"],
            ].map(([ok, l]) => (
              <span key={String(l)} className="px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: `color-mix(in srgb, var(--${ok ? "success" : "error"}) 14%, transparent)`, color: `var(--${ok ? "success" : "error"})` }}>
                {ok ? "✓" : "✗"} {String(l)}
              </span>
            ))}
          </div>

          <Section no={1} title={`Laporan Posisi Keuangan per ${formatDateId(r.to)}`}>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <div className="font-semibold mb-1">ASET (urut likuiditas)</div>
                {pk.asetGroups.map((g) => (
                  <div key={g.label} className="mb-2">
                    <div className="font-medium">{g.label}</div>
                    {g.rows.map((x) => <Line key={x.code} label={`${x.code} ${x.name}`} value={x.balance} indent />)}
                    <Line label={`Jumlah ${g.label}`} value={g.total} strong />
                  </div>
                ))}
                <Line label="JUMLAH ASET" value={pk.totalAssets} strong />
              </div>
              <div>
                <div className="font-semibold mb-1">LIABILITAS (urut jatuh tempo)</div>
                {pk.liabilities.map((x) => <Line key={x.code} label={`${x.code} ${x.name}`} value={x.balance} indent />)}
                <Line label="Jumlah Liabilitas" value={pk.totalLiabilities} strong />
                <div className="font-semibold mt-3 mb-1">EKUITAS</div>
                {pk.equity.map((x) => <Line key={x.code} label={`${x.code === "SHU" ? "" : x.code + " "}${x.name}`} value={x.balance} indent />)}
                <Line label="Jumlah Ekuitas" value={pk.totalEquity} strong />
                <Line label="JUMLAH LIABILITAS DAN EKUITAS" value={pk.totalLiabilities + pk.totalEquity} strong />
              </div>
            </div>
          </Section>

          <Section no={2} title={`Laporan Perhitungan Hasil Usaha ${formatDateId(r.from)} – ${formatDateId(r.to)}`}>
            <table className="w-full">
              <thead>
                <tr style={{ color: "var(--muted)" }}>
                  <th className="text-left font-medium py-1">Pendapatan</th>
                  <th className="text-right font-medium">Partisipasi anggota</th>
                  <th className="text-right font-medium">Non-anggota</th>
                  <th className="text-right font-medium">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {r.phu.revenues.map((x) => (
                  <tr key={x.code}>
                    <td className="py-0.5">{x.code} {x.name}</td>
                    <td className="text-right tabular-nums">{money(x.anggota)}</td>
                    <td className="text-right tabular-nums">{money(x.nonAnggota)}</td>
                    <td className="text-right tabular-nums">{money(x.anggota + x.nonAnggota)}</td>
                  </tr>
                ))}
                <tr className="font-bold" style={{ borderTop: "1px solid var(--border)" }}>
                  <td className="py-1">Jumlah pendapatan</td>
                  <td className="text-right tabular-nums">{money(r.phu.revAnggota)}</td>
                  <td className="text-right tabular-nums">{money(r.phu.revNonAnggota)}</td>
                  <td className="text-right tabular-nums">{money(r.phu.totalRevenue)}</td>
                </tr>
              </tbody>
            </table>
            <div className="pt-2">
              {r.phu.expenses.map((x) => <Line key={x.code} label={`${x.code} ${x.name}`} value={-x.amount} indent />)}
              <Line label="Jumlah beban" value={-r.phu.totalExpense} strong />
              <Line label="SISA HASIL USAHA" value={r.phu.shu} strong />
              <Line label="Penghasilan komprehensif lain" value={0} indent />
              <Line label="TOTAL PENGHASILAN KOMPREHENSIF" value={r.phu.totalComprehensive} strong />
            </div>
          </Section>

          <Section no={3} title="Laporan Perubahan Ekuitas">
            <table className="w-full">
              <thead>
                <tr style={{ color: "var(--muted)" }}>
                  <th className="text-left font-medium py-1">Pos</th>
                  <th className="text-right font-medium">Saldo awal</th>
                  <th className="text-right font-medium">Penambahan</th>
                  <th className="text-right font-medium">Pengurangan</th>
                  <th className="text-right font-medium">Saldo akhir</th>
                </tr>
              </thead>
              <tbody>
                {r.perubahanEkuitas.rows.map((x) => (
                  <tr key={x.code}>
                    <td className="py-0.5">{x.code === "SHU" ? "" : x.code + " "}{x.name}</td>
                    <td className="text-right tabular-nums">{money(x.opening)}</td>
                    <td className="text-right tabular-nums">{money(x.increase)}</td>
                    <td className="text-right tabular-nums">{money(-x.decrease)}</td>
                    <td className="text-right tabular-nums">{money(x.closing)}</td>
                  </tr>
                ))}
                <tr className="font-bold" style={{ borderTop: "1px solid var(--border)" }}>
                  <td className="py-1">Jumlah</td>
                  <td className="text-right tabular-nums">{money(r.perubahanEkuitas.totalOpening)}</td>
                  <td />
                  <td />
                  <td className="text-right tabular-nums">{money(r.perubahanEkuitas.totalClosing)}</td>
                </tr>
              </tbody>
            </table>
          </Section>

          <Section no={4} title="Laporan Arus Kas (metode langsung)">
            {([["Aktivitas operasi", r.arusKas.operasi], ["Aktivitas investasi", r.arusKas.investasi], ["Aktivitas pendanaan", r.arusKas.pendanaan]] as const).map(([label, a]) => (
              <div key={label} className="mb-2">
                <div className="font-medium">{label}</div>
                {a.rows.length === 0 && <Line label="(tidak ada)" value={0} indent />}
                {a.rows.map((x) => <Line key={x.label} label={x.label} value={x.amount} indent />)}
                <Line label={`Arus kas bersih dari ${label.toLowerCase()}`} value={a.total} strong />
              </div>
            ))}
            <Line label="Kenaikan (penurunan) bersih kas" value={r.arusKas.netChange} strong />
            <Line label="Kas dan setara kas awal periode" value={r.arusKas.cashOpening} />
            <Line label="Kas dan setara kas akhir periode" value={r.arusKas.cashClosing} strong />
          </Section>

          <Section no={5} title="Laporan Sumber dan Penggunaan Dana Kebajikan">
            <Line label="Saldo awal dana kebajikan" value={r.danaKebajikan.opening} />
            <div className="font-medium pt-1">Sumber dana kebajikan</div>
            {r.danaKebajikan.sources.map((x) => <Line key={x.label} label={x.label} value={x.amount} indent />)}
            <div className="font-medium pt-1">Penggunaan dana kebajikan</div>
            {r.danaKebajikan.uses.map((x) => <Line key={x.label} label={x.label} value={-x.amount} indent />)}
            <Line label="Saldo akhir dana kebajikan" value={r.danaKebajikan.closing} strong />
            {r.danaKebajikan.nonHalalBalance > 0 && (
              <p style={{ color: "var(--warning)" }}>Termasuk dana non-halal belum disalurkan {formatRupiah(r.danaKebajikan.nonHalalBalance)}.</p>
            )}
          </Section>

          <Section no={6} title="Catatan atas Laporan Keuangan">
            <div className="space-y-3">
              <CalkPart section="a" note={r.calk.notes.a} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)} autoText={[`${r.calk.general.name} — ${r.calk.general.legal}. ${r.calk.general.address}. Kategori Usaha Koperasi: KUK ${r.calk.general.kuk}. Anggota: ${r.calk.general.membersText}.`].join("\n")}>
                <p>{r.calk.general.name} — {r.calk.general.legal}. {r.calk.general.address}. Kategori Usaha Koperasi: KUK {r.calk.general.kuk}. Anggota: {r.calk.general.membersText}.</p>
              </CalkPart>
              <CalkPart section="b" note={r.calk.notes.b} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)} autoText={r.calk.basis.join("\n")}>
                {r.calk.basis.map((x) => <p key={x}>{x}</p>)}
              </CalkPart>
              <CalkPart section="c" note={r.calk.notes.c} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)} autoText={r.calk.policies.join("\n")}>
                <ul className="list-disc pl-5 space-y-0.5">{r.calk.policies.map((x) => <li key={x}>{x}</li>)}</ul>
              </CalkPart>
              <CalkPart section="d" note={r.calk.notes.d} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)}>
                {r.calk.cashAccounts.map((c) => (
                  <Line key={c.code} label={`${c.label} — ${c.kind === "BANK" ? `${c.bankName ?? "Bank"}${c.accountNumber ? ` ${c.accountNumber}` : ""} (${c.isSyariah ? "syariah" : "konvensional"})` : "tunai"}`} value={c.balance} indent />
                ))}
              </CalkPart>
              <CalkPart section="e" note={r.calk.notes.e} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)}>
                <table className="w-full">
                  <thead><tr style={{ color: "var(--muted)" }}><th className="text-left font-medium">Kolektibilitas</th><th className="text-right font-medium">Tarif</th><th className="text-right font-medium">Jumlah</th><th className="text-right font-medium">Sisa pinjaman</th><th className="text-right font-medium">Penyisihan</th></tr></thead>
                  <tbody>
                    {r.calk.allowance.summary.map((k) => (
                      <tr key={k.key}><td>{k.label}</td><td className="text-right">{k.rate}%</td><td className="text-right">{k.count}</td><td className="text-right tabular-nums">{formatRupiah(k.outstanding)}</td><td className="text-right tabular-nums">{formatRupiah(k.allowance)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p style={{ color: r.calk.allowance.required === r.calk.allowance.booked ? "var(--muted)" : "var(--warning)" }}>
                  Penyisihan dibutuhkan {formatRupiah(r.calk.allowance.required)}; tercatat {formatRupiah(r.calk.allowance.booked)}.
                  {r.calk.allowance.required !== r.calk.allowance.booked && " Jalankan Proses Akhir Bulan di menu Tutup Buku."}
                </p>
              </CalkPart>
              <CalkPart section="f" note={r.calk.notes.f} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)}>
                {r.calk.fixedAssets.length === 0 ? <p style={{ color: "var(--muted)" }}>Tidak ada.</p> : r.calk.fixedAssets.map((a) => (
                  <Line key={a.id} label={`${a.name} (perolehan ${formatDateId(a.acquiredAt)}, ${formatRupiah(a.cost)}, akum. penyusutan ${formatRupiah(a.accumulated)})`} value={a.bookValue} indent />
                ))}
              </CalkPart>
              <CalkPart section="g" note={r.calk.notes.g} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)}>
                {r.calk.relatedParties.length === 0 ? <p style={{ color: "var(--muted)" }}>Tidak ada akun pengurus/pengawas yang terhubung ke data anggota.</p> : (
                  <table className="w-full">
                    <thead><tr style={{ color: "var(--muted)" }}><th className="text-left font-medium">Nama</th><th className="text-left font-medium">Jabatan</th><th className="text-right font-medium">Sisa pinjaman</th><th className="text-right font-medium">Simpanan</th></tr></thead>
                    <tbody>{r.calk.relatedParties.map((p) => <tr key={p.memberNumber}><td>{p.name}</td><td>{p.position}</td><td className="text-right tabular-nums">{formatRupiah(p.loanOutstanding)}</td><td className="text-right tabular-nums">{formatRupiah(p.savings)}</td></tr>)}</tbody>
                  </table>
                )}
              </CalkPart>
              <CalkPart section="h" note={r.calk.notes.h} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)} autoText={r.calk.events.join("\n")}>
                {r.calk.events.length === 0 ? <p style={{ color: "var(--muted)" }}>Tidak ada.</p> : <ul className="list-disc pl-5">{r.calk.events.map((e) => <li key={e}>{e}</li>)}</ul>}
              </CalkPart>
              <CalkPart section="i" note={r.calk.notes.i} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)}>
                {r.calk.reconciliations.length === 0 ? <p style={{ color: "var(--warning)" }}>Belum ada rekonsiliasi untuk bulan akhir periode ini.</p> : r.calk.reconciliations.map((x) => (
                  <Line key={x.account} label={`${x.account}: koran ${formatRupiah(x.statementBalance)}, buku ${formatRupiah(x.ledgerBalance)}${x.note ? ` — ${x.note}` : ""}`} value={x.difference === 0 ? "cocok" : `selisih ${formatRupiah(x.difference)}`} indent />
                ))}
              </CalkPart>
              <CalkPart section="j" note={r.calk.notes.j} periodKey={r.calk.periodKey} canEdit={canEditCalk} onSaved={() => setReloadKey((k) => k + 1)} />
            </div>
          </Section>
          <TandaTangan leftRole="Bendahara" rightRole="Ketua" />
        </div>
      )}
    </div>
  );
}
