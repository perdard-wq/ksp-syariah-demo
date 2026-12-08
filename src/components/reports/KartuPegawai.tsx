"use client";

import { useEffect, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import { memberStatusInfo } from "@/lib/memberStatus";
import KopSurat, { TandaTangan } from "../KopSurat";

interface Tx {
  id: string;
  direction: string;
  amount: number;
  description: string;
  occurredAt: string;
}
interface Installment {
  id: string;
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  paidAt: string | null;
  status: string;
}
interface Loan {
  id: string;
  loanNumber: string;
  type: string;
  goodsName: string | null;
  principalAmount: number;
  remainingPrincipal: number;
  adminFeeAmount: number;
  adminFeePercent: number;
  adminFeePaidAt: string | null;
  disbursedAmount: number;
  payoffAmount: number;
  renewsLoanId: string | null;
  tenorMonths: number;
  status: string;
  disbursedAt: string | null;
  installments: Installment[];
}
interface Member {
  id: string;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  status: string;
  employmentType: string;
  position: { name: string } | null;
  savingAccounts: Array<{ type: string; balance: number; transactions: Tx[] }>;
  loans: Loan[];
}

const TYPE_LABEL: Record<string, string> = { POKOK: "Simpanan Pokok", WAJIB: "Simpanan Wajib", SUKARELA: "Simpanan Sukarela" };

/** Kartu Simpanan / Kartu Utang per pegawai. */
export default function KartuPegawai({
  kind,
  settings,
  members,
}: {
  kind: "simpanan" | "utang";
  settings: Record<string, string>;
  members: Array<{ id: string; memberNumber: string; fullName: string; status?: string }>;
}) {
  const [memberId, setMemberId] = useState(members[0]?.id ?? "");
  const [m, setM] = useState<Member | null>(null);

  useEffect(() => {
    if (!memberId && members[0]) setMemberId(members[0].id);
  }, [members, memberId]);

  useEffect(() => {
    if (!memberId) return;
    // Abaikan respons lama bila pengguna sudah memilih pegawai lain (mencegah data tertukar)
    const ctrl = new AbortController();
    setM(null);
    fetch(`/api/reports/member/${memberId}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setM(d?.member ?? null))
      .catch(() => {});
    return () => ctrl.abort();
  }, [memberId]);

  const title = kind === "simpanan" ? "Kartu Simpanan Pegawai" : "Kartu Utang Pegawai";

  return (
    <div className="card-box rounded-xl p-5 space-y-4">
      <KopSurat settings={settings} title={title} subtitle={m ? `${m.memberNumber} — ${m.fullName}` : undefined} />
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 no-print" style={{ borderBottom: "1px solid var(--border)" }}>
        <label className="flex items-center gap-2 text-xs font-medium">
          Pegawai:
          <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="px-3 py-1.5 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
            {members.map((x) => (
              <option key={x.id} value={x.id}>
                {x.memberNumber} — {x.fullName}{x.status === "INACTIVE" ? " (sudah keluar)" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          {memberId && (
            <a href={`/api/reports/member/${memberId}?format=xlsx&card=${kind}`} className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
              Ekspor Excel (.xlsx)
            </a>
          )}
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            Cetak / PDF
          </button>
        </div>
      </div>

      {!m && <p className="text-xs" style={{ color: "var(--muted)" }}>Memuat…</p>}
      {m && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
            <div><div style={{ color: "var(--muted)" }}>No Anggota</div><div className="font-semibold">{m.memberNumber}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Nama</div><div className="font-semibold">{m.fullName}</div></div>
            <div><div style={{ color: "var(--muted)" }}>NIP</div><div className="font-semibold">{m.employeeId}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Unit / Jabatan</div><div className="font-semibold">{m.department} • {m.position?.name ?? "-"}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Jenis / Status</div><div className="font-semibold">{m.employmentType} • {memberStatusInfo(m).label}</div>{memberStatusInfo(m).detail && <div className="text-[11px]" style={{ color: "var(--muted)" }}>{memberStatusInfo(m).detail}</div>}</div>
          </div>

          {kind === "simpanan" ? <SimpananBody m={m} /> : <UtangBody m={m} />}
          <TandaTangan leftRole="Pegawai" rightRole="Bendahara" />
        </>
      )}
    </div>
  );
}

function SimpananBody({ m }: { m: Member }) {
  const order = ["POKOK", "WAJIB", "SUKARELA"];
  const accounts = [...m.savingAccounts].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
        {accounts.map((a) => (
          <div key={a.type} className="surface-box rounded-lg p-2.5">
            <div style={{ color: "var(--muted)" }}>{TYPE_LABEL[a.type]}</div>
            <div className="font-bold tabular-nums">{formatRupiah(a.balance)}</div>
          </div>
        ))}
        <div className="surface-box rounded-lg p-2.5">
          <div style={{ color: "var(--muted)" }}>Total Simpanan</div>
          <div className="font-bold tabular-nums">{formatRupiah(total)}</div>
        </div>
      </div>
      {accounts.map((a) => {
        let saldo = 0;
        const txs = [...a.transactions].sort((x, y) => x.occurredAt.localeCompare(y.occurredAt));
        return (
          <section key={a.type}>
            <h3 className="font-semibold text-xs mb-1.5">{TYPE_LABEL[a.type]}</h3>
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-1.5 px-2">Tanggal</th>
                  <th className="py-1.5 px-2">Keterangan</th>
                  <th className="py-1.5 px-2 text-right">Setor</th>
                  <th className="py-1.5 px-2 text-right">Tarik</th>
                  <th className="py-1.5 px-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {txs.length === 0 && (
                  <tr><td colSpan={5} className="py-1.5 px-2" style={{ color: "var(--muted)" }}>Belum ada transaksi</td></tr>
                )}
                {txs.map((t) => {
                  const out = t.direction === "WITHDRAW";
                  saldo += out ? -t.amount : t.amount;
                  return (
                    <tr key={t.id}>
                      <td className="py-1 px-2 whitespace-nowrap">{formatDateId(t.occurredAt)}</td>
                      <td className="py-1 px-2">{t.description}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{out ? "-" : formatRupiah(t.amount)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{out ? formatRupiah(t.amount) : "-"}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(saldo)}</td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td className="py-1 px-2" colSpan={4}>Saldo akhir</td>
                  <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(a.balance)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

function UtangBody({ m }: { m: Member }) {
  const loans = m.loans.filter((l) => ["DICAIRKAN", "LUNAS"].includes(l.status));
  const byId = new Map(m.loans.map((l) => [l.id, l.loanNumber]));
  const totalSisa = loans.reduce((s, l) => s + l.remainingPrincipal, 0);
  const pendingAdmin = loans.reduce((s, l) => s + (l.adminFeeAmount > 0 && !l.adminFeePaidAt ? l.adminFeeAmount : 0), 0);
  if (loans.length === 0) return <p className="text-xs" style={{ color: "var(--muted)" }}>Pegawai ini belum pernah memiliki pinjaman yang dicairkan.</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
        <div className="surface-box rounded-lg p-2.5"><div style={{ color: "var(--muted)" }}>Pinjaman aktif</div><div className="font-bold">{loans.filter((l) => l.status === "DICAIRKAN").length}</div></div>
        <div className="surface-box rounded-lg p-2.5"><div style={{ color: "var(--muted)" }}>Total sisa utang</div><div className="font-bold tabular-nums">{formatRupiah(totalSisa)}</div></div>
        <div className="surface-box rounded-lg p-2.5"><div style={{ color: "var(--muted)" }}>Admin belum terpotong</div><div className="font-bold tabular-nums">{formatRupiah(pendingAdmin)}</div></div>
      </div>
      {loans.map((l) => {
        let sisa = l.principalAmount;
        return (
          <section key={l.id} className="space-y-1">
            <h3 className="font-semibold text-xs">
              {l.loanNumber} — {l.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${l.goodsName ?? ""}`}{" "}
              <span className="font-normal" style={{ color: "var(--muted)" }}>({l.status})</span>
            </h3>
            <div className="text-xs" style={{ color: "var(--muted)" }}>
              Cair {l.disbursedAt ? formatDateId(l.disbursedAt) : "-"} • Kewajiban {formatRupiah(l.principalAmount)} • Tenor {l.tenorMonths} bln •
              Admin {formatRupiah(l.adminFeeAmount)}{l.adminFeeAmount ? (l.adminFeePaidAt ? " (lunas)" : " (belum terpotong)") : ""}
              {l.type === "CASH" ? ` • Dana diterima ${formatRupiah(l.disbursedAmount)}` : ""}
              {l.renewsLoanId ? ` • Pembaruan dari ${byId.get(l.renewsLoanId) ?? "-"} (pelunasan ${formatRupiah(l.payoffAmount)})` : ""}
            </div>
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-1.5 px-2">Ke</th>
                  <th className="py-1.5 px-2">Jatuh Tempo</th>
                  <th className="py-1.5 px-2 text-right">Cicilan</th>
                  <th className="py-1.5 px-2 text-right">Dibayar</th>
                  <th className="py-1.5 px-2">Tgl Bayar</th>
                  <th className="py-1.5 px-2">Status</th>
                  <th className="py-1.5 px-2 text-right">Sisa Utang</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {l.installments.map((i) => {
                  const cancelled = i.status === "CANCELLED";
                  if (!cancelled) sisa -= i.paidAmount;
                  return (
                    <tr key={i.id} style={cancelled ? { color: "var(--muted)" } : undefined}>
                      <td className="py-1 px-2">{i.installmentNo}</td>
                      <td className="py-1 px-2 whitespace-nowrap">{formatDateId(i.dueDate)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(i.amount)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{i.paidAmount ? formatRupiah(i.paidAmount) : "-"}</td>
                      <td className="py-1 px-2 whitespace-nowrap">{i.paidAt ? formatDateId(i.paidAt) : ""}</td>
                      <td className="py-1 px-2">{cancelled ? "DILUNASI" : i.status}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{cancelled ? "" : formatRupiah(sisa)}</td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td className="py-1 px-2" colSpan={6}>Sisa utang saat ini</td>
                  <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(l.remainingPrincipal)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
