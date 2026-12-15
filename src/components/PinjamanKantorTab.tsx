"use client";

import { useEffect, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import type { AppRole } from "@/lib/roles";
import KopSurat, { TandaTangan } from "./KopSurat";
import { BrandingToggles } from "./DocBranding";
import CashAccountSelect from "./CashAccountSelect";

interface Payment {
  id: string;
  amount: number;
  paidAt: string;
  note: string | null;
}
interface OfficeLoan {
  id: string;
  loanNumber: string;
  officeUnit: string;
  purpose: string;
  responsibleName: string;
  responsiblePhone: string | null;
  principalAmount: number;
  remainingAmount: number;
  tenorMonths: number;
  dueDate: string | null;
  status: string;
  notes: string | null;
  rejectionReason: string | null;
  appliedAt: string;
  disbursedAt: string | null;
  settledAt: string | null;
  appliedById: string | null;
  approvedOnBehalf?: string | null;
  disbursedOnBehalf?: string | null;
  payments: Payment[];
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const today = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/** Menu Pinjaman Kantor: pinjaman unit kerja untuk keperluan dinas, tanpa admin, dibayar bebas. */
export default function PinjamanKantorTab({ userRoles, userId, settings }: { userRoles: AppRole[]; userId: string; settings: Record<string, string> }) {
  const [loans, setLoans] = useState<OfficeLoan[]>([]);
  const [maxTenor, setMaxTenor] = useState(12);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [selected, setSelected] = useState<OfficeLoan | null>(null);
  const [busy, setBusy] = useState(false);

  // Form pengajuan
  const [officeUnit, setOfficeUnit] = useState("");
  const [purpose, setPurpose] = useState("");
  const [responsibleName, setResponsibleName] = useState("");
  const [responsiblePhone, setResponsiblePhone] = useState("");
  const [amount, setAmount] = useState(5000000);
  const [tenor, setTenor] = useState(6);
  // Form bayar
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(today());
  const [payNote, setPayNote] = useState("");
  const [payAcc, setPayAcc] = useState("");
  const [filter, setFilter] = useState<"SEMUA" | "PROSES" | "BERJALAN" | "LEWAT" | "LUNAS">("SEMUA");
  const [docView, setDocView] = useState<"KARTU" | "SKL">("KARTU");

  const has = (r: AppRole[]) => userRoles.some((x) => r.includes(x));
  const canApply = has(["SEKRETARIS", "BENDAHARA", "KETUA", "WAKIL_KETUA"]);
  const canApprove = has(["KETUA", "WAKIL_KETUA"]);
  const isBendahara = has(["BENDAHARA"]);

  async function load(keepId?: string) {
    const r = await fetch("/api/office-loans");
    if (!r.ok) return;
    const d = await r.json();
    setLoans(d.loans);
    setMaxTenor(d.maxTenorMonths);
    if (keepId) setSelected(d.loans.find((l: OfficeLoan) => l.id === keepId) ?? null);
  }
  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const r = await fetch("/api/office-loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ officeUnit, purpose, responsibleName, responsiblePhone: responsiblePhone || undefined, amount, tenorMonths: tenor }),
      });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      setMsg({ type: "ok", text: `Pengajuan ${d.loan.loanNumber} tercatat dan menunggu persetujuan Ketua/Wakil Ketua.` });
      setOfficeUnit("");
      setPurpose("");
      setResponsibleName("");
      setResponsiblePhone("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function act(loan: OfficeLoan, action: "APPROVE" | "REJECT" | "DISBURSE" | "PAY") {
    setMsg(null);
    const body: Record<string, unknown> = { action };
    if (action === "REJECT") {
      const reason = window.prompt("Alasan penolakan:");
      if (reason === null) return;
      body.rejectionReason = reason;
    }
    if (action === "DISBURSE") {
      const ref = window.prompt(`Cairkan ${formatRupiah(loan.principalAmount)} ke ${loan.officeUnit}? Nomor referensi transfer (opsional):`, "");
      if (ref === null) return;
      body.transferRef = ref;
      if (payAcc) body.cashAccountCode = payAcc;
    }
    if (action === "PAY") {
      if (payAmount <= 0) return setMsg({ type: "err", text: "Isi nominal pembayaran" });
      Object.assign(body, { amount: payAmount, date: payDate, note: payNote || undefined, cashAccountCode: payAcc || undefined });
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/office-loans/${loan.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      const labels = { APPROVE: "disetujui", REJECT: "ditolak", DISBURSE: "dicairkan", PAY: d.loan.status === "LUNAS" ? "LUNAS" : `dibayar ${formatRupiah(payAmount)}` };
      setMsg({ type: "ok", text: `${loan.loanNumber} ${labels[action]}.` });
      if (action === "PAY") {
        setPayAmount(0);
        setPayNote("");
      }
      await load(loan.id);
    } finally {
      setBusy(false);
    }
  }

  const now = new Date();
  const active = loans.filter((l) => l.status === "DICAIRKAN");
  const totalOutstanding = active.reduce((s, l) => s + l.remainingAmount, 0);
  const overdueCount = active.filter((l) => l.dueDate && new Date(l.dueDate) < now).length;
  const isOverdue = (l: OfficeLoan) => l.status === "DICAIRKAN" && !!l.dueDate && new Date(l.dueDate) < now;
  const FILTERS = {
    SEMUA: { label: "Semua", test: () => true },
    PROSES: { label: "Diajukan/disetujui", test: (l: OfficeLoan) => l.status === "DIAJUKAN" || l.status === "DISETUJUI" },
    BERJALAN: { label: "Berjalan", test: (l: OfficeLoan) => l.status === "DICAIRKAN" },
    LEWAT: { label: "Lewat jatuh tempo", test: isOverdue },
    LUNAS: { label: "Lunas", test: (l: OfficeLoan) => l.status === "LUNAS" },
  } as const;
  const shown = loans.filter(FILTERS[filter].test);
  const settledThisYear = loans.filter((l) => l.status === "LUNAS" && l.settledAt && new Date(l.settledAt).getFullYear() === now.getFullYear());

  const statusBadge = (l: OfficeLoan) => {
    const overdue = l.status === "DICAIRKAN" && l.dueDate && new Date(l.dueDate) < now;
    const color = overdue ? "error" : l.status === "LUNAS" ? "success" : l.status === "DITOLAK" ? "muted" : "primary";
    return (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${color}) 14%, transparent)`, color: `var(--${color})` }}>
        {overdue ? "LEWAT JATUH TEMPO" : l.status}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 no-print">
        <div className="card-box rounded-xl p-4" style={{ borderLeft: "4px solid var(--primary)" }}>
          <div className="text-xs" style={{ color: "var(--muted)" }}>Pinjaman kantor berjalan</div>
          <div className="text-xl font-bold">{active.length}</div>
        </div>
        <div className="card-box rounded-xl p-4" style={{ borderLeft: "4px solid var(--warning)" }}>
          <div className="text-xs" style={{ color: "var(--muted)" }}>Total sisa piutang kantor (1203)</div>
          <div className="text-xl font-bold tabular-nums">{formatRupiah(totalOutstanding)}</div>
        </div>
        <div className="card-box rounded-xl p-4" style={{ borderLeft: `4px solid var(--${overdueCount ? "error" : "success"})` }}>
          <div className="text-xs" style={{ color: "var(--muted)" }}>Lewat jatuh tempo</div>
          <div className="text-xl font-bold" style={{ color: overdueCount ? "var(--error)" : undefined }}>{overdueCount}</div>
        </div>
      </div>

      {msg && (
        <div className="text-xs px-3 py-2 rounded-lg font-medium no-print" role="status" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${canApply ? "lg:col-span-2" : "lg:col-span-3"} card-box rounded-xl p-5 overflow-x-auto no-print`}>
          <h3 className="font-semibold text-sm mb-1">Daftar Pinjaman Kantor</h3>
          <p className="text-xs mb-3" style={{ color: "var(--muted)" }}>
            Tanpa biaya admin, tidak dipotong gaji. Dibayar bebas (nominal berapa pun) sampai lunas, paling lambat {maxTenor} bulan sejak cair.
          </p>
          <div className="flex flex-wrap gap-1 mb-2" role="tablist" aria-label="Saring pinjaman kantor">
            {(Object.keys(FILTERS) as Array<keyof typeof FILTERS>).map((k) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
                className="px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer"
                style={filter === k ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : { backgroundColor: "var(--surface)" }}>
                {FILTERS[k].label} ({loans.filter(FILTERS[k].test).length})
              </button>
            ))}
          </div>
          {filter === "LUNAS" && (
            <p className="text-xs mb-2" style={{ color: "var(--muted)" }}>
              Lunas tahun ini: {settledThisYear.length} pinjaman, {formatRupiah(settledThisYear.reduce((s, l) => s + l.principalAmount, 0))}. Buka <b>Kartu</b> untuk mencetak Surat Keterangan Lunas.
            </p>
          )}
          <table className="w-full text-left text-xs">
            <thead className="surface-box">
              <tr>
                <th className="py-2 px-2">No / Tanggal</th>
                <th className="py-2 px-2">Unit / Keperluan</th>
                <th className="py-2 px-2 text-right">Pinjaman</th>
                <th className="py-2 px-2 text-right">Sisa</th>
                <th className="py-2 px-2">Jatuh Tempo</th>
                <th className="py-2 px-2 text-right">Status / Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {shown.length === 0 && (
                <tr><td colSpan={6} className="py-3 px-2" style={{ color: "var(--muted)" }}>{loans.length === 0 ? "Belum ada pinjaman kantor." : "Tidak ada data pada saringan ini."}</td></tr>
              )}
              {shown.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 px-2">
                    <div className="font-semibold">{l.loanNumber}</div>
                    <div style={{ color: "var(--muted)" }}>{formatDateId(l.appliedAt)}</div>
                  </td>
                  <td className="py-2 px-2">
                    <div className="font-medium">{l.officeUnit}</div>
                    <div style={{ color: "var(--muted)" }}>{l.purpose}</div>
                    <div style={{ color: "var(--muted)" }}>PJ: {l.responsibleName}</div>
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums">{formatRupiah(l.principalAmount)}</td>
                  <td className="py-2 px-2 text-right tabular-nums font-semibold">{formatRupiah(l.remainingAmount)}</td>
                  <td className="py-2 px-2">{l.dueDate ? formatDateId(l.dueDate) : `${l.tenorMonths} bln sejak cair`}</td>
                  <td className="py-2 px-2 text-right space-y-1">
                    {statusBadge(l)}
                    <div className="flex justify-end flex-wrap gap-1">
                      {l.status === "DIAJUKAN" && canApprove && l.appliedById !== userId && (
                        <>
                          <button disabled={busy} onClick={() => act(l, "APPROVE")} className="px-1.5 py-0.5 rounded text-[11px] cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Setujui</button>
                          <button disabled={busy} onClick={() => act(l, "REJECT")} className="px-1.5 py-0.5 rounded text-[11px] cursor-pointer" style={{ backgroundColor: "color-mix(in srgb, var(--error) 14%, transparent)", color: "var(--error)" }}>Tolak</button>
                        </>
                      )}
                      {l.status === "DISETUJUI" && isBendahara && (
                        <button disabled={busy} onClick={() => act(l, "DISBURSE")} className="px-1.5 py-0.5 rounded text-[11px] cursor-pointer font-semibold" style={{ backgroundColor: "var(--accent)", color: "#0B1B3F" }}>Cairkan</button>
                      )}
                      {l.status !== "DIAJUKAN" && l.status !== "DITOLAK" && (
                        <button onClick={() => { setSelected(l); setPayAmount(0); setDocView("KARTU"); }} className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer">
                          {l.status === "DICAIRKAN" && isBendahara ? "Bayar / Kartu" : "Kartu"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canApply && (
          <form onSubmit={submit} className="card-box rounded-xl p-5 space-y-3 h-fit text-xs no-print">
            <h3 className="font-semibold text-sm">Catat Pengajuan Pinjaman Kantor</h3>
            <label className="block"><span style={{ color: "var(--muted)" }}>Unit / kantor peminjam</span>
              <input required minLength={2} value={officeUnit} onChange={(e) => setOfficeUnit(e.target.value)} placeholder="mis. Bagian Umum" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <label className="block"><span style={{ color: "var(--muted)" }}>Keperluan</span>
              <input required minLength={3} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="mis. Talangan konsumsi rapat koordinasi" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <label className="block"><span style={{ color: "var(--muted)" }}>Penanggung jawab (nama & jabatan)</span>
              <input required minLength={2} value={responsibleName} onChange={(e) => setResponsibleName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <label className="block"><span style={{ color: "var(--muted)" }}>No HP penanggung jawab (opsional)</span>
              <input value={responsiblePhone} onChange={(e) => setResponsiblePhone(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span style={{ color: "var(--muted)" }}>Nominal (Rp)</span>
                <input type="number" required min={1000} step={1000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
              <label className="block"><span style={{ color: "var(--muted)" }}>Jangka waktu (bln, maks {maxTenor})</span>
                <input type="number" required min={1} max={maxTenor} value={tenor} onChange={(e) => setTenor(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            </div>
            {(tenor < 1 || tenor > maxTenor) && <p role="alert" style={{ color: "var(--error)" }}>Jangka waktu 1–{maxTenor} bulan.</p>}
            <p style={{ color: "var(--muted)" }}>Tanpa biaya admin. Dana diterima penuh {formatRupiah(amount || 0)}.</p>
            <button type="submit" disabled={busy || tenor < 1 || tenor > maxTenor || amount <= 0} className="w-full py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              Simpan Pengajuan
            </button>
          </form>
        )}
      </div>

      {selected && (
        <div className="card-box rounded-xl p-5 space-y-3 text-xs">
          <KopSurat settings={settings} title={docView === "SKL" && selected.status === "LUNAS" ? "Surat Keterangan Lunas" : "Kartu Pinjaman Kantor"} subtitle={docView === "SKL" && selected.status === "LUNAS" ? `Nomor: SKL/${selected.loanNumber}` : `${selected.loanNumber} — ${selected.officeUnit}`} />
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <h3 className="font-semibold text-sm">Kartu {selected.loanNumber} — {selected.officeUnit}</h3>
            <div className="flex items-center gap-2">
              <BrandingToggles />
              {selected.status === "LUNAS" && (
                <button onClick={() => setDocView(docView === "SKL" ? "KARTU" : "SKL")} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box">
                  {docView === "SKL" ? "Lihat Kartu" : "Surat Keterangan Lunas"}
                </button>
              )}
              <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Cetak / PDF</button>
              <button onClick={() => setSelected(null)} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box">Tutup</button>
            </div>
          </div>
          {docView === "SKL" && selected.status === "LUNAS" ? (
            <SuratLunas loan={selected} coopName={settings.coopName || "KSP Syariah"} />
          ) : (
          <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div><div style={{ color: "var(--muted)" }}>Keperluan</div><div className="font-semibold">{selected.purpose}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Penanggung jawab</div><div className="font-semibold">{selected.responsibleName}{selected.responsiblePhone ? ` • ${selected.responsiblePhone}` : ""}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Dicairkan / Jatuh tempo</div><div className="font-semibold">{selected.disbursedAt ? formatDateId(selected.disbursedAt) : "-"} / {selected.dueDate ? formatDateId(selected.dueDate) : "-"}</div></div>
            <div><div style={{ color: "var(--muted)" }}>Status</div><div>{statusBadge(selected)}</div></div>
          </div>
          <table className="w-full text-left">
            <thead className="surface-box">
              <tr>
                <th className="py-1.5 px-2">Tanggal</th>
                <th className="py-1.5 px-2">Keterangan</th>
                <th className="py-1.5 px-2 text-right">Pinjaman</th>
                <th className="py-1.5 px-2 text-right">Bayar</th>
                <th className="py-1.5 px-2 text-right">Sisa</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              <tr>
                <td className="py-1 px-2">{selected.disbursedAt ? formatDateId(selected.disbursedAt) : "-"}</td>
                <td className="py-1 px-2">Pencairan</td>
                <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(selected.principalAmount)}</td>
                <td className="py-1 px-2 text-right">-</td>
                <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(selected.principalAmount)}</td>
              </tr>
              {(() => {
                let sisa = selected.principalAmount;
                return selected.payments.map((p) => {
                  sisa -= p.amount;
                  return (
                    <tr key={p.id}>
                      <td className="py-1 px-2">{formatDateId(p.paidAt)}</td>
                      <td className="py-1 px-2">Pembayaran{p.note ? ` — ${p.note}` : ""}</td>
                      <td className="py-1 px-2 text-right">-</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(p.amount)}</td>
                      <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(sisa)}</td>
                    </tr>
                  );
                });
              })()}
              <tr className="font-semibold">
                <td className="py-1 px-2" colSpan={4}>Sisa pinjaman</td>
                <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(selected.remainingAmount)}</td>
              </tr>
            </tbody>
          </table>

          {selected.status === "DICAIRKAN" && isBendahara && (
            <div className="surface-box rounded-lg p-3 flex flex-wrap items-end gap-2 no-print">
              <label className="block"><span style={{ color: "var(--muted)" }}>Nominal bayar (bebas)</span>
                <input type="number" min={1} max={selected.remainingAmount} value={payAmount || ""} onChange={(e) => setPayAmount(Number(e.target.value))} className="mt-1 w-36 px-2 py-1.5 rounded-lg" style={inputStyle} /></label>
              <button type="button" onClick={() => setPayAmount(selected.remainingAmount)} className="px-2 py-1.5 rounded-lg surface-box cursor-pointer">Lunasi semua</button>
              <label className="block"><span style={{ color: "var(--muted)" }}>Tanggal</span>
                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="mt-1 px-2 py-1.5 rounded-lg" style={inputStyle} /></label>
              <div className="w-56"><CashAccountSelect value={payAcc} onChange={setPayAcc} label="Masuk ke rekening" /></div>
              <label className="block grow"><span style={{ color: "var(--muted)" }}>Keterangan (opsional)</span>
                <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="mis. transfer dari bendahara pengeluaran" className="mt-1 w-full px-2 py-1.5 rounded-lg" style={inputStyle} /></label>
              <button type="button" disabled={busy || payAmount <= 0 || payAmount > selected.remainingAmount} onClick={() => act(selected, "PAY")} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                Catat Pembayaran
              </button>
              {payAmount > selected.remainingAmount && <span role="alert" style={{ color: "var(--error)" }}>Melebihi sisa {formatRupiah(selected.remainingAmount)}</span>}
            </div>
          )}
          <TandaTangan leftRole="Penanggung Jawab Unit" rightRole="Bendahara" rightOnBehalf={selected.disbursedOnBehalf} />
          {selected.approvedOnBehalf && <p className="print-only text-[10px]">Disetujui {selected.approvedOnBehalf}</p>}
          </>
          )}
        </div>
      )}
    </div>
  );
}

/** Surat Keterangan Lunas pinjaman kantor (dicetak dari kartu pinjaman berstatus LUNAS). */
function SuratLunas({ loan, coopName }: { loan: OfficeLoan; coopName: string }) {
  const paid = loan.payments.reduce((sum, p) => sum + p.amount, 0);
  const settled = loan.settledAt ?? loan.payments[loan.payments.length - 1]?.paidAt ?? null;
  const lateDays = settled && loan.dueDate ? Math.floor((new Date(settled).getTime() - new Date(loan.dueDate).getTime()) / 86_400_000) : 0;
  const rows: Array<[string, string]> = [
    ["Nomor pinjaman", loan.loanNumber],
    ["Unit kerja", loan.officeUnit],
    ["Keperluan", loan.purpose],
    ["Penanggung jawab", loan.responsibleName],
    ["Pokok pinjaman", formatRupiah(loan.principalAmount)],
    ["Tanggal pencairan", loan.disbursedAt ? formatDateId(loan.disbursedAt) : "-"],
    ["Jatuh tempo", loan.dueDate ? formatDateId(loan.dueDate) : "-"],
    ["Tanggal lunas", settled ? formatDateId(settled) : "-"],
    ["Jumlah pembayaran", `${loan.payments.length} kali, total ${formatRupiah(paid)}`],
    ["Sisa kewajiban", formatRupiah(loan.remainingAmount)],
  ];
  return (
    <div className="space-y-3 text-xs leading-relaxed">
      <p>Bendahara {coopName} menerangkan bahwa pinjaman kantor dengan rincian berikut:</p>
      <table className="w-full max-w-xl">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><td className="py-0.5 pr-3 w-44 align-top" style={{ color: "var(--muted)" }}>{k}</td><td className="py-0.5 font-medium">: {v}</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        telah <b>dilunasi seluruhnya</b>{settled ? ` pada tanggal ${formatDateId(settled)}` : ""}
        {lateDays > 0 ? ` (${lateDays} hari setelah jatuh tempo)` : ""}, sehingga tidak terdapat lagi kewajiban unit kerja tersebut atas pinjaman ini kepada koperasi.
      </p>
      <p>Demikian surat keterangan ini dibuat untuk dipergunakan sebagaimana mestinya.</p>
      <TandaTangan leftRole="Bendahara" rightRole="Ketua" />
    </div>
  );
}
