"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertOctagon, AlertTriangle, BarChart3, Banknote, CheckCircle2, CircleDashed, HandCoins, Info, PiggyBank, Scale, Table2, Target, UsersRound, Wallet } from "lucide-react";
import { formatRupiah } from "@/lib/format";
import type { Rule } from "@/lib/kinerjaParams";
import { ASPECT_ICON, AspectScores, ParamEditor, StatusDonut, TargetPanel, ZoneBar } from "./KinerjaParts";

type Status = "BAIK" | "CUKUP" | "PERHATIAN" | "NA";
type Indicator = { key: string; aspect: string; label: string; value: number | null; unit: string; display?: string; status: Status; target: string; formula: string; note?: string; rule?: Rule; scaleMin?: number; scaleMax?: number };
type Month = { month: number; penyaluran: number; pendapatan: number; beban: number };
type Data = {
  year: number;
  asOf: string;
  monthsElapsed: number;
  headline: Record<string, number>;
  collectibility: { key: string; label: string; amount: number; count: number }[];
  months: Month[];
  indicators: Indicator[];
  summary: Record<Status, number>;
  balanced: boolean;
  targets: { key: string; label: string; unit: string; flow: boolean; target: number | null; actual: number; pct: number | null; expectedPct: number }[];
  hasTargets: boolean;
};

const ASPECTS = ["Permodalan", "Kualitas Pinjaman", "Efisiensi", "Likuiditas", "Rentabilitas & Pertumbuhan", "Jatidiri Koperasi", "Layanan & Kepatuhan"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const STATUS: Record<Status, { label: string; icon: typeof CheckCircle2; cls: string }> = {
  BAIK: { label: "Baik", icon: CheckCircle2, cls: "st-good" },
  CUKUP: { label: "Cukup", icon: AlertTriangle, cls: "st-warn" },
  PERHATIAN: { label: "Perlu perhatian", icon: AlertOctagon, cls: "st-crit" },
  NA: { label: "Belum ada data", icon: CircleDashed, cls: "st-na" },
};
// Kolektibilitas = status (baik → kritis), selalu disertai label
const COLL_CLS: Record<string, string> = { lancar: "st-good", d1_30: "st-warn", d31_90: "st-serious", d90: "st-crit" };

const short = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1).replace(".", ",")} M`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace(".", ",")} jt`;
  if (a >= 1e3) return `${Math.round(n / 1e3)} rb`;
  return String(n);
};
const fmtValue = (i: Indicator) => {
  if (i.display) return i.display;
  if (i.value === null) return "–";
  if (i.unit === "pct") return `${i.value.toFixed(1).replace(".", ",")}%`;
  if (i.unit === "days") return `${i.value.toFixed(1).replace(".", ",")} hari`;
  if (i.unit === "months") return i.value === 0 ? "Tepat waktu" : `${i.value} bulan`;
  return String(i.value);
};

function StatusPill({ s }: { s: Status }) {
  const m = STATUS[s];
  const Icon = m.icon;
  return (
    <span className={`st-pill ${m.cls}`}>
      <Icon size={13} /> {m.label}
    </span>
  );
}

function Tile({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon?: typeof Wallet }) {
  return (
    <div className="card-box rounded-xl p-4 space-y-1">
      <div className="text-xs font-medium flex items-center gap-1.5" style={{ color: "var(--muted)" }}>
        {Icon && <span className="tile-ico"><Icon size={14} /></span>} {label}
      </div>
      <div className="text-xl font-bold tracking-tight">{value}</div>
      {sub && <div className="text-xs" style={{ color: "var(--muted)" }}>{sub}</div>}
    </div>
  );
}

/** Grafik batang sederhana (1–2 seri), satu sumbu, dengan tooltip saat disorot */
function BarChart({ months, series }: { months: Month[]; series: { key: keyof Month; label: string; cls: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...months.flatMap((m) => series.map((s) => Math.max(0, m[s.key] as number))));
  const ticks = [0, 0.5, 1].map((t) => t * max);
  return (
    <div className="relative">
      {series.length > 1 && (
        <div className="flex gap-4 text-xs mb-2" style={{ color: "var(--muted)" }}>
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1.5"><span className={`chart-key ${s.cls}`} /> {s.label}</span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <div className="flex flex-col justify-between text-[10px] text-right pb-5 w-10 shrink-0" style={{ color: "var(--muted)" }}>
          {[...ticks].reverse().map((t) => <span key={t}>{short(t)}</span>)}
        </div>
        <div className="flex-1 relative">
          <div className="absolute inset-x-0 top-0 bottom-5 flex flex-col justify-between pointer-events-none">
            {ticks.map((t) => <div key={t} className="chart-grid" />)}
          </div>
          <div className="relative h-44 flex gap-1.5">
            {months.map((m, i) => (
              <div
                key={m.month}
                className="flex-1 h-full flex flex-col relative cursor-default"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                <div className={`flex-1 min-h-0 flex items-end justify-center gap-[2px] ${hover === i ? "chart-col-hover" : ""}`}>
                  {series.map((s) => {
                    const v = Math.max(0, m[s.key] as number);
                    return <div key={s.label} className={`chart-bar ${s.cls}`} style={{ height: `${(v / max) * 100}%`, width: series.length > 1 ? "42%" : "62%" }} />;
                  })}
                </div>
                <div className="h-5 shrink-0 pt-1 text-center text-[10px]" style={{ color: "var(--muted)" }}>{BULAN[m.month - 1]}</div>
                {hover === i && (
                  <div className="chart-tip" style={{ left: "50%", bottom: "calc(100% - 4px)" }}>
                    <div className="font-semibold mb-0.5">{BULAN[m.month - 1]}</div>
                    {series.map((s) => (
                      <div key={s.label} className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className={`chart-key ${s.cls}`} /> {s.label}: <b>{formatRupiah(m[s.key] as number)}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function KinerjaTab() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [showTable, setShowTable] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    fetch("/api/kinerja/parameter").then((r) => (r.ok ? r.json() : null)).then((d) => setCanEdit(!!d?.canEdit)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!reload) setData(null);
    setErr("");
    fetch(`/api/kinerja?year=${year}`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject((await r.json().catch(() => ({}))).error || "Gagal memuat")))
      .then(setData)
      .catch((e) => setErr(String(e)));
  }, [year, reload]);

  const byAspect = useMemo(() => ASPECTS.map((a) => ({ aspect: a, items: data?.indicators.filter((i) => i.aspect === a) ?? [] })).filter((g) => g.items.length), [data]);

  if (err) return <div className="card-box rounded-xl p-4 text-sm" style={{ color: "var(--error)" }}>{err}</div>;
  if (!data) return <div className="card-box rounded-xl p-6 text-sm" style={{ color: "var(--muted)" }}>Menghitung kinerja koperasi...</div>;

  const h = data.headline;
  const asOf = new Date(data.asOf).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const collTotal = data.collectibility.reduce((s, c) => s + c.amount, 0);
  const assetDelta = h.assetsOpening ? ((h.totalAssets - h.assetsOpening) / h.assetsOpening) * 100 : null;

  return (
    <div className="space-y-5">
      {/* Ringkasan */}
      <section className="card-box rounded-2xl p-5 beranda-hero">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium" style={{ color: "var(--muted)" }}>Posisi s.d. {asOf}</div>
            <h1 className="text-xl font-bold tracking-tight">Kinerja Koperasi {data.year}</h1>
            <p className="text-sm max-w-2xl" style={{ color: "var(--muted)" }}>
              {data.indicators.length} indikator dari pembukuan dan transaksi di aplikasi, dikelompokkan menurut aspek penilaian kesehatan koperasi simpan pinjam.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["BAIK", "CUKUP", "PERHATIAN"] as Status[]).map((s) => (
              <span key={s} className={`st-pill st-pill-lg ${STATUS[s].cls}`}>
                {(() => { const I = STATUS[s].icon; return <I size={15} />; })()} {data.summary[s]} {STATUS[s].label.toLowerCase()}
              </span>
            ))}
            <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-sm px-3 py-1.5 rounded-lg surface-box" aria-label="Tahun buku">
              {[0, 1, 2, 3].map((d) => <option key={d} value={thisYear - d}>Tahun Buku {thisYear - d}</option>)}
            </select>
          </div>
        </div>
      </section>

      {/* Angka utama */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Tile icon={Scale} label="Total aset" value={short(h.totalAssets)} sub={assetDelta === null ? "Awal tahun: belum ada saldo" : `${assetDelta >= 0 ? "▲" : "▼"} ${Math.abs(assetDelta).toFixed(1).replace(".", ",")}% sejak 1 Januari`} />
        <Tile icon={PiggyBank} label="Modal sendiri" value={short(h.equity)} sub="termasuk SHU berjalan" />
        <Tile icon={HandCoins} label="Pinjaman beredar" value={short(h.outstanding)} sub="sisa pokok pinjaman anggota" />
        <Tile icon={Wallet} label="Dana anggota" value={short(h.danaAnggota)} sub="simpanan pokok, wajib, sukarela" />
        <Tile icon={Banknote} label={`SHU s.d. ${BULAN[data.monthsElapsed - 1]}`} value={short(h.shu)} sub={`Pendapatan ${short(h.revenue)} · Beban ${short(h.expense)}`} />
        <Tile icon={UsersRound} label="Anggota aktif" value={String(h.activeMembers)} sub={`+${h.joined} masuk · −${h.exited} keluar`} />
      </div>

      {/* Ringkasan status & target */}
      <div className="grid gap-4 xl:grid-cols-5">
        <section className="card-box rounded-xl p-4 space-y-3 xl:col-span-2">
          <h2 className="font-semibold text-sm flex items-center gap-1.5"><BarChart3 size={15} style={{ color: "var(--primary)" }} /> Komposisi status &amp; skor per aspek</h2>
          <StatusDonut summary={data.summary} />
          <AspectScores groups={byAspect} />
        </section>
        <div className="xl:col-span-3">
          <TargetPanel rows={data.targets} year={data.year} canEdit={canEdit} onEdit={() => setEditing(true)} />
        </div>
      </div>

      {/* Grafik */}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="card-box rounded-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-sm">Penyaluran pinjaman per bulan</h2>
              <p className="text-xs" style={{ color: "var(--muted)" }}>{h.disbursedCount} pinjaman · {formatRupiah(h.disbursedAmount)}</p>
            </div>
          </div>
          <BarChart months={data.months} series={[{ key: "penyaluran", label: "Penyaluran", cls: "c-blue" }]} />
        </section>
        <section className="card-box rounded-xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-sm">Pendapatan dan beban per bulan</h2>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Selisihnya adalah SHU bulan tersebut</p>
            </div>
            <button onClick={() => setShowTable((v) => !v)} className="text-xs px-2.5 py-1 rounded-lg surface-box inline-flex items-center gap-1">
              <Table2 size={13} /> {showTable ? "Grafik" : "Tabel"}
            </button>
          </div>
          {showTable ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr style={{ color: "var(--muted)" }}><th className="text-left py-1">Bulan</th><th className="text-right">Penyaluran</th><th className="text-right">Pendapatan</th><th className="text-right">Beban</th><th className="text-right">SHU</th></tr></thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month} className="border-t" style={{ borderColor: "var(--border)" }}>
                      <td className="py-1">{BULAN[m.month - 1]}</td>
                      <td className="text-right">{formatRupiah(m.penyaluran)}</td>
                      <td className="text-right">{formatRupiah(m.pendapatan)}</td>
                      <td className="text-right">{formatRupiah(m.beban)}</td>
                      <td className="text-right font-semibold">{formatRupiah(m.pendapatan - m.beban)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <BarChart months={data.months} series={[{ key: "pendapatan", label: "Pendapatan", cls: "c-blue" }, { key: "beban", label: "Beban", cls: "c-orange" }]} />
          )}
        </section>
      </div>

      {/* Kolektibilitas */}
      <section className="card-box rounded-xl p-4 space-y-3">
        <div>
          <h2 className="font-semibold text-sm">Kolektibilitas pinjaman anggota</h2>
          <p className="text-xs" style={{ color: "var(--muted)" }}>Sisa pokok {formatRupiah(collTotal)} menurut umur tunggakan angsuran tertua</p>
        </div>
        {collTotal > 0 ? (
          <div className="coll-bar" role="img" aria-label={data.collectibility.map((c) => `${c.label} ${c.count} pinjaman`).join(", ")}>
            {data.collectibility.filter((c) => c.amount > 0).map((c) => (
              <div key={c.key} className={`coll-seg ${COLL_CLS[c.key]}`} style={{ flexGrow: c.amount }} title={`${c.label}: ${formatRupiah(c.amount)} (${c.count} pinjaman)`} />
            ))}
          </div>
        ) : (
          <div className="text-xs" style={{ color: "var(--muted)" }}>Belum ada pinjaman berjalan.</div>
        )}
        <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
          {data.collectibility.map((c) => (
            <div key={c.key} className="flex items-start gap-2 text-xs">
              <span className={`chart-key mt-0.5 ${COLL_CLS[c.key]}`} />
              <div>
                <div className="font-medium">{c.label}</div>
                <div style={{ color: "var(--muted)" }}>{c.count} pinjaman · {formatRupiah(c.amount)}{collTotal ? ` · ${((c.amount / collTotal) * 100).toFixed(1).replace(".", ",")}%` : ""}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Indikator per aspek */}
      {byAspect.map((g) => (
        <section key={g.aspect} className="space-y-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider px-1 flex items-center gap-1.5" style={{ color: "var(--muted)" }}>
            {(() => { const I = ASPECT_ICON[g.aspect] ?? Target; return <span className="tile-ico"><I size={13} /></span>; })()} {g.aspect}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.items.map((i) => (
              <div key={i.key} className="card-box rounded-xl p-4 space-y-2 kpi-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-medium leading-snug">{i.label}</div>
                  <StatusPill s={i.status} />
                </div>
                <div className={i.display ? "text-base font-semibold leading-snug" : "text-2xl font-bold tracking-tight"}>{fmtValue(i)}</div>
                {i.note && <div className="text-xs" style={{ color: "var(--muted)" }}>{i.note}</div>}
                {i.rule && i.scaleMax !== undefined && !i.display && <ZoneBar value={i.value} rule={i.rule} min={i.scaleMin} max={i.scaleMax} unit={i.unit} />}
                <div className="text-xs pt-2 space-y-0.5" style={{ borderTop: "1px dashed var(--border)", color: "var(--muted)" }}>
                  <div><b>Acuan:</b> {i.target}</div>
                  <div><b>Rumus:</b> {i.formula}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs flex items-start gap-1.5 px-1" style={{ color: "var(--muted)" }}>
        <Info size={14} className="shrink-0 mt-0.5" />
        Ambang &quot;baik/cukup&quot; adalah acuan internal (rekomendasi aplikasi, dapat disesuaikan pengurus lewat “Atur target &amp; parameter”) untuk pemantauan pengurus dan pengawas, bukan hasil penilaian kesehatan koperasi resmi.
        Rasio SHU disetahunkan dari {data.monthsElapsed} bulan berjalan.{!data.balanced && " Perhatian: neraca belum seimbang, periksa jurnal."}
      </p>
      {editing && <ParamEditor year={data.year} onClose={() => setEditing(false)} onSaved={() => setReload((x) => x + 1)} />}
    </div>
  );
}
