"use client";

import { useMemo, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import KopSurat, { TandaTangan } from "./KopSurat";

interface EStatementMember {
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  savingAccounts: Array<{
    type: string;
    balance: number;
    transactions: Array<{ id: string; direction: string; amount: number; description: string; occurredAt: string }>;
  }>;
  loans: Array<{
    id: string;
    loanNumber: string;
    type: string;
    goodsName: string | null;
    principalAmount: number;
    remainingPrincipal: number;
    tenorMonths: number;
    status: string;
    installments: Array<{
      id: string;
      installmentNo: number;
      dueDate: string;
      amount: number;
      paidAmount: number;
      status: string;
      principalPortion: number;
      marginPortion: number;
    }>;
  }>;
}

const TYPE_ORDER = ["POKOK", "WAJIB", "SUKARELA"];
const TYPE_LABEL: Record<string, string> = { POKOK: "Simpanan Pokok", WAJIB: "Simpanan Wajib", SUKARELA: "Simpanan Sukarela" };

export default function EStatement({
  member,
  settings,
  memberId,
  onClose,
}: {
  member: EStatementMember;
  settings: Record<string, string>;
  memberId: string | null;
  onClose: () => void;
}) {
  const today = new Date();
  const [from, setFrom] = useState(`${today.getFullYear()}-01-01`);
  const [to, setTo] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  );

  const accounts = useMemo(() => {
    const fromD = new Date(`${from}T00:00:00`);
    const toD = new Date(`${to}T23:59:59`);
    return [...member.savingAccounts]
      .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type))
      .map((acc) => {
        const txs = [...acc.transactions].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
        let opening = 0;
        const rows: Array<{ id: string; date: string; desc: string; masuk: number; keluar: number; saldo: number }> = [];
        let running = 0;
        for (const t of txs) {
          const signed = t.direction === "WITHDRAW" ? -t.amount : t.amount;
          const d = new Date(t.occurredAt);
          if (d < fromD) {
            opening += signed;
            running = opening;
            continue;
          }
          if (d > toD) continue;
          running += signed;
          rows.push({
            id: t.id,
            date: t.occurredAt,
            desc: t.description,
            masuk: signed > 0 ? t.amount : 0,
            keluar: signed < 0 ? t.amount : 0,
            saldo: running,
          });
        }
        return { type: acc.type, opening, rows, closing: running };
      });
  }, [member, from, to]);

  const activeLoans = member.loans.filter((l) => ["DICAIRKAN", "LUNAS"].includes(l.status));
  const periodLabel = `${formatDateId(`${from}T00:00:00`)} s.d. ${formatDateId(`${to}T00:00:00`)}`;

  return (
    <div className="space-y-4">
      <div className="card-box rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-sm">e-Statement Anggota</span>
          <label className="flex items-center gap-1">
            Dari
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 py-1 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
          </label>
          <label className="flex items-center gap-1">
            s.d.
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2 py-1 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
          </label>
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">
            ← Kembali
          </button>
          {memberId && (
            <a href={`/api/reports/member/${memberId}?format=xlsx`} className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
              Unduh Excel (.xlsx)
            </a>
          )}
          <button
            onClick={() => window.print()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            Cetak / Simpan PDF
          </button>
        </div>
      </div>

      <div className="card-box rounded-xl p-5 space-y-5">
        <KopSurat settings={settings} title="Rekening Koran & Kartu Pembiayaan Anggota" subtitle={`Periode ${periodLabel}`} />

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          <div><div style={{ color: "var(--muted)" }}>No Anggota</div><div className="font-semibold">{member.memberNumber}</div></div>
          <div><div style={{ color: "var(--muted)" }}>Nama</div><div className="font-semibold">{member.fullName}</div></div>
          <div><div style={{ color: "var(--muted)" }}>NIP</div><div className="font-semibold">{member.employeeId}</div></div>
          <div><div style={{ color: "var(--muted)" }}>Unit Kerja</div><div className="font-semibold">{member.department}</div></div>
        </div>

        {accounts.map((acc) => (
          <section key={acc.type} className="space-y-1.5">
            <h3 className="font-semibold text-sm">{TYPE_LABEL[acc.type] ?? acc.type}</h3>
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-1.5 px-2">Tanggal</th>
                  <th className="py-1.5 px-2">Keterangan</th>
                  <th className="py-1.5 px-2 text-right">Masuk</th>
                  <th className="py-1.5 px-2 text-right">Keluar</th>
                  <th className="py-1.5 px-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                <tr>
                  <td className="py-1 px-2" colSpan={4} style={{ color: "var(--muted)" }}>Saldo awal periode</td>
                  <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(acc.opening)}</td>
                </tr>
                {acc.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1 px-2 whitespace-nowrap">{formatDateId(r.date)}</td>
                    <td className="py-1 px-2">{r.desc}</td>
                    <td className="py-1 px-2 text-right tabular-nums">{r.masuk ? formatRupiah(r.masuk) : "-"}</td>
                    <td className="py-1 px-2 text-right tabular-nums">{r.keluar ? formatRupiah(r.keluar) : "-"}</td>
                    <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(r.saldo)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="py-1 px-2" colSpan={4}>Saldo akhir periode</td>
                  <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(acc.closing)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        ))}

        <section className="space-y-2">
          <h3 className="font-semibold text-sm">Kartu Pembiayaan ({activeLoans.length})</h3>
          {activeLoans.length === 0 && <p className="text-xs" style={{ color: "var(--muted)" }}>Tidak ada pembiayaan aktif/lunas.</p>}
          {activeLoans.map((l) => (
            <div key={l.id} className="space-y-1">
              <div className="text-xs font-medium">
                {l.loanNumber} — {l.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${l.goodsName ?? "Barang"}`} • Kewajiban {formatRupiah(l.principalAmount)} • Sisa {formatRupiah(l.remainingPrincipal)} • {l.status}
              </div>
              <table className="w-full text-left text-xs">
                <thead className="surface-box">
                  <tr>
                    <th className="py-1 px-2">Ke</th>
                    <th className="py-1 px-2">Jatuh Tempo</th>
                    <th className="py-1 px-2 text-right">Pokok</th>
                    <th className="py-1 px-2 text-right">Margin</th>
                    <th className="py-1 px-2 text-right">Tagihan</th>
                    <th className="py-1 px-2 text-right">Dibayar</th>
                    <th className="py-1 px-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {l.installments.map((i) => (
                    <tr key={i.id}>
                      <td className="py-1 px-2">{i.installmentNo}</td>
                      <td className="py-1 px-2">{formatDateId(i.dueDate)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(i.principalPortion)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(i.marginPortion)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(i.amount)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(i.paidAmount)}</td>
                      <td className="py-1 px-2 text-right">{i.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>

        <p className="text-[11px]" style={{ color: "var(--muted)" }}>
          Dokumen ini dihasilkan sistem. Mohon laporkan ke Bendahara bila terdapat perbedaan saldo dalam 14 hari.
        </p>
        <TandaTangan leftRole="Anggota" rightRole="Bendahara" />
      </div>
    </div>
  );
}
