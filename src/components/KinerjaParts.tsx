"use client";

import { useEffect, useState } from "react";
import { ClipboardCheck, Droplets, Landmark, RotateCcw, Save, Settings2, ShieldCheck, Target, TrendingUp, Users, X, Zap } from "lucide-react";
import { formatRupiah } from "@/lib/format";
import { PARAM_DEFS, TARGET_DEFS, describeRule, type KinerjaParams, type Rule } from "@/lib/kinerjaParams";

export type Status = "BAIK" | "CUKUP" | "PERHATIAN" | "NA";

export const ASPECT_ICON: Record<string, typeof Landmark> = {
  Permodalan: Landmark,
  "Kualitas Pinjaman": ShieldCheck,
  Efisiensi: Zap,
  Likuiditas: Droplets,
  "Rentabilitas & Pertumbuhan": TrendingUp,
  "Jatidiri Koperasi": Users,
  "Layanan & Kepatuhan": ClipboardCheck,
};

const n1 = (v: number) => v.toLocaleString("id-ID", { maximumFractionDigits: 1 });

/**
 * Grafik bullet: zona perhatian / cukup / baik sesuai ambang, dan penanda nilai saat ini.
 * Warna zona = warna status (selalu disertai pill berlabel di kartu, tidak bergantung warna saja).
 */
export function ZoneBar({ value, rule, min = 0, max, unit }: { value: number | null; rule: Rule; min?: number; max: number; unit: string }) {
  const lo = min;
  const hi = Math.max(max, lo + 1);
  const cuts: { from: number; to: number; cls: string }[] = [];
  if (rule.kind === "min") cuts.push({ from: lo, to: rule.fair, cls: "st-crit" }, { from: rule.fair, to: rule.good, cls: "st-warn" }, { from: rule.good, to: hi, cls: "st-good" });
  else if (rule.kind === "max") cuts.push({ from: lo, to: rule.good, cls: "st-good" }, { from: rule.good, to: rule.fair, cls: "st-warn" }, { from: rule.fair, to: hi, cls: "st-crit" });
  else
    cuts.push(
      { from: lo, to: rule.fair, cls: "st-crit" }, { from: rule.fair, to: rule.good, cls: "st-warn" }, { from: rule.good, to: rule.goodHi!, cls: "st-good" },
      { from: rule.goodHi!, to: rule.fairHi!, cls: "st-warn" }, { from: rule.fairHi!, to: hi, cls: "st-crit" }
    );
  const segs = cuts.map((c) => ({ ...c, w: Math.max(0, Math.min(hi, c.to) - Math.max(lo, c.from)) })).filter((c) => c.w > 0);
  const pos = value === null ? null : ((Math.min(hi, Math.max(lo, value)) - lo) / (hi - lo)) * 100;
  const u = unit === "pct" ? "%" : unit === "days" ? " hari" : unit === "months" ? " bln" : "";
  return (
    <div className="pt-1" aria-label={`Nilai ${value === null ? "belum ada" : n1(value) + u}; skala ${n1(lo)} sampai ${n1(hi)}${u}`} role="img">
      <div className="zone-wrap">
        <div className="zone-bar">
          {segs.map((s, i) => <div key={i} className={`zone ${s.cls}`} style={{ flexGrow: s.w }} />)}
        </div>
        {pos !== null && <div className="zone-marker" style={{ left: `${pos}%` }} />}
      </div>
      <div className="flex justify-between text-[10px] mt-1" style={{ color: "var(--muted)" }}>
        <span>{n1(lo)}{u}</span>
        <span>{n1(hi)}{u}{value !== null && value > hi ? "+" : ""}</span>
      </div>
    </div>
  );
}

/** Donat komposisi status indikator (4 status, celah 2px antar segmen). */
export function StatusDonut({ summary }: { summary: Record<Status, number> }) {
  const order: { s: Status; cls: string; label: string }[] = [
    { s: "BAIK", cls: "st-good", label: "Baik" }, { s: "CUKUP", cls: "st-warn", label: "Cukup" },
    { s: "PERHATIAN", cls: "st-crit", label: "Perlu perhatian" }, { s: "NA", cls: "st-na", label: "Belum ada data" },
  ];
  const total = order.reduce((a, o) => a + summary[o.s], 0) || 1;
  const R = 42, C = 2 * Math.PI * R, GAP = 2;
  let acc = 0;
  const good = Math.round((summary.BAIK / Math.max(1, total - summary.NA)) * 100);
  return (
    <div className="flex items-center gap-4">
      <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label={order.map((o) => `${o.label} ${summary[o.s]}`).join(", ")}>
        <circle cx="56" cy="56" r={R} fill="none" stroke="var(--border)" strokeWidth="12" />
        {order.map((o) => {
          const len = (summary[o.s] / total) * C;
          const el = len > 0 && (
            <circle key={o.s} cx="56" cy="56" r={R} fill="none" className={`donut-seg ${o.cls}`} strokeWidth="12"
              strokeDasharray={`${Math.max(0, len - GAP)} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 56 56)" />
          );
          acc += len;
          return el;
        })}
        <text x="56" y="54" textAnchor="middle" className="donut-num">{good}%</text>
        <text x="56" y="70" textAnchor="middle" className="donut-cap">indikator baik</text>
      </svg>
      <div className="space-y-1 text-xs">
        {order.map((o) => (
          <div key={o.s} className="flex items-center gap-2"><span className={`chart-key ${o.cls}`} /> {o.label} <b className="ml-auto pl-3">{summary[o.s]}</b></div>
        ))}
      </div>
    </div>
  );
}

/** Skor per aspek: baik = 100, cukup = 50, perlu perhatian = 0 (indikator tanpa data diabaikan). */
export function AspectScores({ groups }: { groups: { aspect: string; items: { status: Status }[] }[] }) {
  return (
    <div className="space-y-2">
      {groups.map((g) => {
        const rated = g.items.filter((i) => i.status !== "NA");
        const score = rated.length ? Math.round(rated.reduce((s, i) => s + (i.status === "BAIK" ? 100 : i.status === "CUKUP" ? 50 : 0), 0) / rated.length) : null;
        const cls = score === null ? "st-na" : score >= 75 ? "st-good" : score >= 50 ? "st-warn" : "st-crit";
        const Icon = ASPECT_ICON[g.aspect] ?? Target;
        return (
          <div key={g.aspect} className="grid grid-cols-[18px_150px_1fr_38px] items-center gap-2 text-xs">
            <Icon size={15} style={{ color: "var(--primary)" }} />
            <span className="truncate">{g.aspect}</span>
            <div className="score-track"><div className={`score-fill ${cls}`} style={{ width: `${score ?? 0}%` }} /></div>
            <b className="text-right">{score === null ? "–" : score}</b>
          </div>
        );
      })}
    </div>
  );
}

type TargetRow = { key: string; label: string; unit: string; flow: boolean; target: number | null; actual: number; pct: number | null; expectedPct: number };

export function TargetPanel({ rows, year, canEdit, onEdit }: { rows: TargetRow[]; year: number; canEdit: boolean; onEdit: () => void }) {
  const set = rows.filter((r) => r.target);
  const fmtV = (r: TargetRow, v: number) => (r.unit === "Rp" ? formatRupiah(v) : `${v.toLocaleString("id-ID")} orang`);
  return (
    <section className="card-box rounded-xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-sm flex items-center gap-1.5"><Target size={15} style={{ color: "var(--primary)" }} /> Target tahunan {year}</h2>
          <p className="text-xs" style={{ color: "var(--muted)" }}>Garis tegak = capaian yang seharusnya sesuai bulan berjalan</p>
        </div>
        {canEdit && (
          <button onClick={onEdit} className="text-xs px-2.5 py-1 rounded-lg surface-box inline-flex items-center gap-1 cursor-pointer"><Settings2 size={13} /> Atur target &amp; parameter</button>
        )}
      </div>
      {set.length === 0 ? (
        <div className="text-xs" style={{ color: "var(--muted)" }}>
          Belum ada target untuk {year}.{canEdit ? " Klik “Atur target & parameter” untuk mengisi target sesuai rencana kerja RAT." : " Target diisi Ketua/Bendahara/Sekretaris."}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {set.map((r) => {
            const pct = r.pct ?? 0;
            const cls = pct >= r.expectedPct ? "st-good" : pct >= r.expectedPct * 0.8 ? "st-warn" : "st-crit";
            const lbl = pct >= r.expectedPct ? "Sesuai jalur" : pct >= r.expectedPct * 0.8 ? "Sedikit tertinggal" : "Tertinggal";
            return (
              <div key={r.key} className="surface-box rounded-lg p-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2 text-xs">
                  <span className="font-medium">{r.label}</span>
                  <span className={`st-pill ${cls}`}>{lbl}</span>
                </div>
                <div className="text-lg font-bold tracking-tight">{n1(pct)}%</div>
                <div className="score-track relative" aria-label={`${r.label}: ${n1(pct)}% dari target, seharusnya ${n1(r.expectedPct)}%`} role="img">
                  <div className={`score-fill ${cls}`} style={{ width: `${Math.min(100, pct)}%` }} />
                  <div className="pace-mark" style={{ left: `${Math.min(100, r.expectedPct)}%` }} />
                </div>
                <div className="text-[11px]" style={{ color: "var(--muted)" }}>{fmtV(r, r.actual)} dari {fmtV(r, r.target!)}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Modal pengaturan: target tahunan + ambang penilaian setiap indikator (dengan rekomendasi & alasannya). */
export function ParamEditor({ year, onClose, onSaved }: { year: number; onClose: () => void; onSaved: () => void }) {
  const [tab, setTab] = useState<"target" | "ambang">("target");
  const [params, setParams] = useState<KinerjaParams | null>(null);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [rules, setRules] = useState<Record<string, Rule>>({});
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/kinerja/parameter").then((r) => r.json()).then((d) => {
      setParams(d.params);
      setRules(d.params.rules);
      const t = d.params.targets[String(year)] ?? {};
      setTargets(Object.fromEntries(TARGET_DEFS.map((x) => [x.key, t[x.key] ? String(t[x.key]) : ""])));
    });
  }, [year]);

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/kinerja/parameter", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ type: "err", text: d.error || "Gagal menyimpan" });
      setParams(d.params);
      setRules(d.params.rules);
      setMsg({ type: "ok", text: d.unchanged ? "Tidak ada perubahan." : "Tersimpan. Penilaian kinerja diperbarui." });
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  const setRule = (key: string, field: keyof Rule, v: string) => setRules((p) => ({ ...p, [key]: { ...p[key], [field]: v === "" ? NaN : Number(v.replace(",", ".")) } }));
  const numInput = "w-20 rounded-md px-2 py-1 text-xs text-right";
  const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} role="dialog" aria-modal="true" aria-label="Atur target dan parameter kinerja">
      <div className="card-box rounded-2xl w-full max-w-4xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-lg">Target &amp; parameter kinerja</h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>Perubahan tercatat di audit trail. Nilai rekomendasi dapat dipulihkan kapan saja.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg surface-box cursor-pointer" aria-label="Tutup"><X size={16} /></button>
        </div>
        <div className="flex rounded-lg p-1 surface-box text-xs font-semibold w-fit">
          {(["target", "ambang"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className="px-4 py-1.5 rounded-md cursor-pointer" style={tab === t ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}>
              {t === "target" ? `Target tahunan ${year}` : "Ambang baik / cukup"}
            </button>
          ))}
        </div>
        {msg && <div role="status" className="text-xs font-medium" style={{ color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>{msg.text}</div>}
        {!params ? (
          <p className="text-sm" style={{ color: "var(--muted)" }}>Memuat…</p>
        ) : tab === "target" ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              {TARGET_DEFS.map((t) => (
                <label key={t.key} className="surface-box rounded-lg p-3 space-y-1 block">
                  <span className="text-xs font-semibold">{t.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs" style={{ color: "var(--muted)" }}>{t.unit === "Rp" ? "Rp" : ""}</span>
                    <input inputMode="numeric" className="flex-1 rounded-md px-2 py-1.5 text-sm" style={inputStyle} placeholder="kosongkan bila tidak ditarget"
                      value={targets[t.key] ? Number(targets[t.key]).toLocaleString("id-ID") : ""}
                      onChange={(e) => setTargets((p) => ({ ...p, [t.key]: e.target.value.replace(/\D/g, "") }))} />
                    {t.unit === "orang" && <span className="text-xs">orang</span>}
                  </div>
                  <span className="text-[11px]" style={{ color: "var(--muted)" }}>{t.hint}</span>
                </label>
              ))}
            </div>
            <button disabled={busy} onClick={() => save({ year, targets: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, v ? Number(v) : null])) })}
              className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer inline-flex items-center gap-2" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              <Save size={15} /> Simpan target {year}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ color: "var(--muted)" }} className="text-left">
                    <th className="py-1.5 pr-2">Indikator</th><th className="pr-2">Baik</th><th className="pr-2">Cukup</th><th>Rekomendasi &amp; alasan</th>
                  </tr>
                </thead>
                <tbody>
                  {PARAM_DEFS.map((d) => {
                    const r = rules[d.key] ?? d.rule;
                    const sign = d.rule.kind === "min" ? "≥" : d.rule.kind === "max" ? "≤" : "";
                    const changed = JSON.stringify(r) !== JSON.stringify(d.rule);
                    return (
                      <tr key={d.key} className="border-t align-top" style={{ borderColor: "var(--border)" }}>
                        <td className="py-2 pr-2 font-medium">{d.label}{changed && <span className="ml-1 text-[10px]" style={{ color: "var(--primary)" }}>(diubah)</span>}</td>
                        <td className="py-2 pr-2 whitespace-nowrap">
                          {sign} <input className={numInput} style={inputStyle} value={Number.isNaN(r.good) ? "" : r.good} onChange={(e) => setRule(d.key, "good", e.target.value)} aria-label={`${d.label} batas baik`} />
                          {d.rule.kind === "range" && <> – <input className={numInput} style={inputStyle} value={Number.isNaN(r.goodHi!) ? "" : r.goodHi} onChange={(e) => setRule(d.key, "goodHi", e.target.value)} aria-label={`${d.label} batas baik atas`} /></>} {d.unit}
                        </td>
                        <td className="py-2 pr-2 whitespace-nowrap">
                          {sign} <input className={numInput} style={inputStyle} value={Number.isNaN(r.fair) ? "" : r.fair} onChange={(e) => setRule(d.key, "fair", e.target.value)} aria-label={`${d.label} batas cukup`} />
                          {d.rule.kind === "range" && <> – <input className={numInput} style={inputStyle} value={Number.isNaN(r.fairHi!) ? "" : r.fairHi} onChange={(e) => setRule(d.key, "fairHi", e.target.value)} aria-label={`${d.label} batas cukup atas`} /></>} {d.unit}
                        </td>
                        <td className="py-2" style={{ color: "var(--muted)" }}>
                          <div className="font-medium" style={{ color: "var(--text)" }}>{describeRule(d.rule, d.unit)}</div>
                          <div>{d.why}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => save({ rules })} className="px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer inline-flex items-center gap-2" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                <Save size={15} /> Simpan ambang
              </button>
              <button disabled={busy} onClick={() => save({ resetRules: true })} className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer surface-box inline-flex items-center gap-2">
                <RotateCcw size={15} /> Kembalikan ke rekomendasi
              </button>
            </div>
            <p className="text-[11px]" style={{ color: "var(--muted)" }}>
              Untuk rasio “baik” yang berupa rentang (kas, pinjaman/dana anggota), nilai di luar rentang “cukup” dinilai perlu perhatian, baik terlalu rendah maupun terlalu tinggi.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
