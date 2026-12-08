"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileSpreadsheet,
  HandCoins,
  Info,
  PiggyBank,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import StatCard from "./ui/StatCard";
import { formatDateId, formatRupiah } from "@/lib/format";

interface Summary {
  generatedAt: string;
  members: { active: number; leave: number; exited: number; upcoming?: number; text?: string; exitBy?: Record<string, number> };
  savings: { pokok: number; wajib: number; sukarela: number };
  loans: { cashCount: number; cashOutstanding: number; goodsCount: number; goodsOutstanding: number; officeCount: number; officeOutstanding: number; overdueCount: number; overdueAmount: number };
  pipeline: { diajukan: number; terverifikasi: number; disetujui: number; formulirSukarela: number };
  finance: { cash: number; revenue: number; expense: number; shu: number; balanced: boolean };
  payroll: { period: string; status: string; totalAmount: number; postedAt: string | null } | null;
  documentsThisMonth: number;
  findings: Array<{ level: "TINGGI" | "SEDANG" | "INFO"; title: string; detail: string }>;
  reconciliation?: Array<{ code: string; account: string; subledger: string; sub: number; ledger: number; diff: number }>;
  recentAudit: Array<{ id: string; action: string; entityType: string; createdAt: string; user: string; role: string }>;
}

const LEVEL = {
  TINGGI: { color: "error", Icon: AlertTriangle },
  SEDANG: { color: "warning", Icon: AlertTriangle },
  INFO: { color: "info", Icon: Info },
} as const;

type Tone = "primary" | "success" | "warning" | "error" | "info" | "accent";
const ICONS: Record<string, LucideIcon> = {
  "Anggota aktif": Users,
  "Total simpanan": PiggyBank,
  "Piutang pinjaman anggota": HandCoins,
  "Angsuran menunggak": CalendarClock,
  "Piutang pinjaman kantor": Building2,
  "Saldo kas (pembukuan)": Wallet,
  "SHU berjalan": TrendingUp,
  "Payroll terakhir": FileSpreadsheet,
};
function Stat({ label, value, sub, accent = "primary" }: { label: string; value: string; sub?: string; accent?: Tone }) {
  return <StatCard icon={ICONS[label] ?? Info} label={label} value={value} sub={sub} tone={accent} />;
}

/** Ringkasan pengawasan (hanya baca) — indikator utama & temuan otomatis. */
export default function PengawasanTab({ onOpenAudit }: { onOpenAudit: () => void }) {
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/oversight/summary")
      .then(async (r) => (r.ok ? setS(await r.json()) : setErr((await r.json()).error)))
      .catch(() => setErr("Gagal memuat ringkasan"));
  }, []);

  if (err) return <div className="card-box rounded-xl p-5 text-sm" style={{ color: "var(--error)" }}>{err}</div>;
  if (!s) return <div className="card-box rounded-xl p-5 text-sm" style={{ color: "var(--muted)" }}>Memuat ringkasan…</div>;

  const totalSaving = s.savings.pokok + s.savings.wajib + s.savings.sukarela;
  return (
    <div className="space-y-5">
      <p className="text-xs" style={{ color: "var(--muted)" }}>
        Mode baca saja. Data per {new Date(s.generatedAt).toLocaleString("id-ID")}. Pengawas tidak dapat mengubah transaksi.
      </p>

      <section className="card-box rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-sm">Temuan Otomatis ({s.findings.length})</h2>
        {s.findings.length === 0 ? (
          <div className="flex items-center gap-2 text-sm" style={{ color: "var(--success)" }}>
            <CheckCircle2 size={18} /> Tidak ada temuan.
          </div>
        ) : (
          <ul className="space-y-2">
            {s.findings.map((f) => {
              const { color, Icon } = LEVEL[f.level];
              return (
                <li key={f.title} className="flex gap-3 p-3 rounded-lg text-xs" style={{ backgroundColor: `color-mix(in srgb, var(--${color}) 10%, transparent)` }}>
                  <Icon size={18} className="shrink-0" style={{ color: `var(--${color})` }} aria-hidden="true" />
                  <div>
                    <div className="font-semibold">
                      <span className="mr-2 px-1.5 py-0.5 rounded text-[10px]" style={{ backgroundColor: `var(--${color})`, color: "#fff" }}>{f.level}</span>
                      {f.title}
                    </div>
                    <div className="mt-0.5 break-words" style={{ color: "var(--muted)" }}>{f.detail}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {s.reconciliation && (
        <section className="card-box rounded-xl p-5 space-y-3 overflow-x-auto">
          <div>
            <h2 className="font-semibold text-sm">Rekonsiliasi Buku Pembantu vs Buku Besar</h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Total kartu anggota / daftar pinjaman harus sama dengan saldo akun di pembukuan. Selisih berarti ada transaksi yang tercatat di satu sisi saja.
            </p>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="surface-box">
              <tr>
                <th className="py-2 px-2.5">Akun</th>
                <th className="py-2 px-2.5">Buku pembantu</th>
                <th className="py-2 px-2.5 text-right">Buku pembantu</th>
                <th className="py-2 px-2.5 text-right">Buku besar</th>
                <th className="py-2 px-2.5 text-right">Selisih</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {s.reconciliation.map((r) => (
                <tr key={r.code}>
                  <td className="py-2 px-2.5">{r.code} {r.account}</td>
                  <td className="py-2 px-2.5" style={{ color: "var(--muted)" }}>{r.subledger}</td>
                  <td className="py-2 px-2.5 text-right tabular-nums">{formatRupiah(r.sub)}</td>
                  <td className="py-2 px-2.5 text-right tabular-nums">{formatRupiah(r.ledger)}</td>
                  <td className="py-2 px-2.5 text-right tabular-nums font-semibold" style={{ color: r.diff === 0 ? "var(--success)" : "var(--error)" }}>
                    {r.diff === 0 ? "✓ Cocok" : formatRupiah(r.diff)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Anggota aktif" value={String(s.members.active)} sub={[s.members.leave ? `${s.members.leave} cuti` : "", s.members.upcoming ? `${s.members.upcoming} akan keluar` : "", s.members.exited ? `${s.members.exited} telah keluar${s.members.exitBy && Object.keys(s.members.exitBy).length ? ` (${Object.entries(s.members.exitBy).map(([k, v]) => `${k.toLowerCase()} ${v}`).join(", ")})` : ""}` : ""].filter(Boolean).join(" • ") || "tidak ada yang cuti/keluar"} />
        <Stat label="Total simpanan" value={formatRupiah(totalSaving)} sub={`Pokok ${formatRupiah(s.savings.pokok)} • Wajib ${formatRupiah(s.savings.wajib)}`} accent="accent" />
        <Stat label="Piutang pinjaman anggota" value={formatRupiah(s.loans.cashOutstanding + s.loans.goodsOutstanding)} sub={`${s.loans.cashCount} pribadi • ${s.loans.goodsCount} barang`} accent="info" />
        <Stat
          label="Angsuran menunggak"
          value={formatRupiah(s.loans.overdueAmount)}
          sub={`${s.loans.overdueCount} angsuran lewat jatuh tempo`}
          accent={s.loans.overdueCount ? "error" : "success"}
        />
        <Stat label="Piutang pinjaman kantor" value={formatRupiah(s.loans.officeOutstanding)} sub={`${s.loans.officeCount} pinjaman berjalan`} accent="warning" />
        <Stat label="Saldo kas (pembukuan)" value={formatRupiah(s.finance.cash)} sub={s.finance.balanced ? "Jurnal seimbang ✓" : "JURNAL TIDAK SEIMBANG"} accent={s.finance.balanced ? "success" : "error"} />
        <Stat label="SHU berjalan" value={formatRupiah(s.finance.shu)} sub={`Pendapatan ${formatRupiah(s.finance.revenue)} − beban ${formatRupiah(s.finance.expense)}`} />
        <Stat
          label="Payroll terakhir"
          value={s.payroll ? `${s.payroll.period} • ${s.payroll.status}` : "Belum ada"}
          sub={s.payroll ? `${formatRupiah(s.payroll.totalAmount)}${s.payroll.postedAt ? ` • diposting ${formatDateId(s.payroll.postedAt)}` : ""}` : undefined}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="card-box rounded-xl p-5 space-y-2 text-xs">
          <h2 className="font-semibold text-sm">Antrean Proses</h2>
          {[
            ["Pengajuan menunggu verifikasi", s.pipeline.diajukan],
            ["Menunggu persetujuan Ketua/Wakil", s.pipeline.terverifikasi],
            ["Menunggu pencairan Bendahara", s.pipeline.disetujui],
            ["Formulir sukarela menunggu Bendahara", s.pipeline.formulirSukarela],
            ["Dokumentasi kegiatan bulan ini", s.documentsThisMonth],
          ].map(([k, v]) => (
            <div key={k as string} className="flex justify-between py-1" style={{ borderBottom: "1px solid var(--border)" }}>
              <span>{k}</span>
              <span className="font-semibold tabular-nums">{v}</span>
            </div>
          ))}
        </section>

        <section className="card-box rounded-xl p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Aktivitas Terbaru</h2>
            <button onClick={onOpenAudit} className="underline cursor-pointer" style={{ color: "var(--primary)" }}>Buka Audit Trail →</button>
          </div>
          {s.recentAudit.map((a) => (
            <div key={a.id} className="flex justify-between gap-2 py-1" style={{ borderBottom: "1px solid var(--border)" }}>
              <span>
                <span className="font-semibold">{a.action}</span> <span style={{ color: "var(--muted)" }}>• {a.user}</span>
              </span>
              <span className="whitespace-nowrap" style={{ color: "var(--muted)" }}>{new Date(a.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
