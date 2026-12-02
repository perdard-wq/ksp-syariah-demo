"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import { invalidateCashAccounts } from "./CashAccountSelect";

interface Rec {
  period: string;
  statementBalance: number;
  ledgerBalance: number;
  difference: number;
  note: string | null;
  createdAt: string;
}
interface Account {
  code: string;
  label: string;
  kind: string;
  bankName: string | null;
  accountNumber: string | null;
  isSyariah: boolean;
  isDefault: boolean;
  isActive: boolean;
  balance: number;
  lastReconciliation: Rec | null;
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const prevPeriod = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Rekening kas/bank (lebih dari satu bank) + rekonsiliasi bank bulanan. */
export default function RekeningTab({ canManage }: { canManage: boolean }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [form, setForm] = useState({ label: "", kind: "BANK", bankName: "", accountNumber: "", isSyariah: true });
  const [recPeriod, setRecPeriod] = useState(prevPeriod());
  const [recInput, setRecInput] = useState<Record<string, { balance: string; note: string }>>({});

  async function load() {
    const r = await fetch(`/api/cash-accounts${showAll ? "?all=1" : ""}`);
    if (r.ok) setAccounts((await r.json()).accounts || []);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAll]);

  async function call(url: string, body: unknown, ok: string) {
    setMsg(null);
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) {
      setMsg({ type: "err", text: d.error || "Gagal" });
      return false;
    }
    setMsg({ type: "ok", text: ok });
    invalidateCashAccounts();
    await load();
    return true;
  }

  async function addAccount(e: React.FormEvent) {
    e.preventDefault();
    const okk = await call("/api/cash-accounts", { ...form, bankName: form.kind === "BANK" ? form.bankName : null, accountNumber: form.kind === "BANK" ? form.accountNumber : null }, `Rekening ${form.label} ditambahkan.`);
    if (okk) setForm({ label: "", kind: "BANK", bankName: "", accountNumber: "", isSyariah: true });
  }

  async function reconcile(a: Account) {
    const inp = recInput[a.code];
    const n = Number((inp?.balance ?? "").replace(/[^\d-]/g, ""));
    if (!inp?.balance || Number.isNaN(n)) {
      setMsg({ type: "err", text: `Isi saldo rekening koran ${a.label} per akhir ${recPeriod}` });
      return;
    }
    await call(`/api/cash-accounts/${a.code}`, { action: "reconcile", period: recPeriod, statementBalance: n, note: inp.note || undefined }, `Rekonsiliasi ${a.label} ${recPeriod} tersimpan.`);
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="text-xs px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card-box rounded-xl p-5 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-sm">Rekening Kas &amp; Bank Koperasi</h3>
            <label className="text-xs flex items-center gap-1.5" style={{ color: "var(--muted)" }}>
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> tampilkan nonaktif
            </label>
          </div>
          <table className="w-full text-left text-xs">
            <thead className="surface-box">
              <tr>
                <th className="py-2 px-2.5">Rekening</th>
                <th className="py-2 px-2.5">Jenis</th>
                <th className="py-2 px-2.5 text-right">Saldo buku</th>
                <th className="py-2 px-2.5">Rekonsiliasi terakhir</th>
                {canManage && <th className="py-2 px-2.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {accounts.map((a) => (
                <tr key={a.code} style={a.isActive ? undefined : { opacity: 0.55 }}>
                  <td className="py-2.5 px-2.5">
                    <div className="font-semibold">
                      {a.label} {a.isDefault && <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>UTAMA</span>}
                    </div>
                    <div style={{ color: "var(--muted)" }}>
                      Akun {a.code}
                      {a.kind === "BANK" && ` • ${a.bankName ?? "nama bank belum diisi"}${a.accountNumber ? ` • ${a.accountNumber}` : ""}`}
                    </div>
                  </td>
                  <td className="py-2.5 px-2.5">
                    {a.kind === "TUNAI" ? "Kas tunai" : a.isSyariah ? "Bank syariah" : <span style={{ color: "var(--warning)" }}>Bank konvensional</span>}
                  </td>
                  <td className="py-2.5 px-2.5 text-right tabular-nums font-semibold">{formatRupiah(a.balance)}</td>
                  <td className="py-2.5 px-2.5">
                    {a.kind === "TUNAI" ? (
                      <span style={{ color: "var(--muted)" }}>— (kas opname)</span>
                    ) : a.lastReconciliation ? (
                      <span style={{ color: a.lastReconciliation.difference === 0 ? "var(--success)" : "var(--error)" }}>
                        {a.lastReconciliation.period}: {a.lastReconciliation.difference === 0 ? "cocok" : `selisih ${formatRupiah(a.lastReconciliation.difference)}`}
                      </span>
                    ) : (
                      <span style={{ color: "var(--warning)" }}>belum pernah</span>
                    )}
                  </td>
                  {canManage && (
                    <td className="py-2.5 px-2.5 text-right space-x-1 whitespace-nowrap">
                      <button
                        onClick={() => {
                          const label = prompt("Nama rekening:", a.label);
                          if (label === null) return;
                          const bankName = a.kind === "BANK" ? prompt("Nama bank (mis. BSI):", a.bankName ?? "") : null;
                          if (a.kind === "BANK" && bankName === null) return;
                          const accountNumber = a.kind === "BANK" ? prompt("Nomor rekening (boleh kosong):", a.accountNumber ?? "") : null;
                          if (a.kind === "BANK" && accountNumber === null) return;
                          call(`/api/cash-accounts/${a.code}`, { action: "update", label, bankName: bankName || null, accountNumber: accountNumber || null }, `Data ${label} diperbarui.`);
                        }}
                        className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                      >
                        Ubah data
                      </button>
                      {a.isActive && !a.isDefault && (
                        <button onClick={() => call(`/api/cash-accounts/${a.code}`, { action: "update", isDefault: true }, `${a.label} kini rekening utama.`)} className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer">
                          Jadikan utama
                        </button>
                      )}
                      {a.kind === "BANK" && (
                        <button
                          onClick={() => call(`/api/cash-accounts/${a.code}`, { action: "update", isSyariah: !a.isSyariah }, `${a.label} ditandai ${a.isSyariah ? "konvensional" : "syariah"}.`)}
                          className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                          title="Menentukan apakah bunga/bagi hasilnya menjadi pendapatan (syariah) atau dana non-halal (konvensional)"
                        >
                          Tandai {a.isSyariah ? "konvensional" : "syariah"}
                        </button>
                      )}
                      {!a.isDefault && (
                        <button
                          onClick={() => call(`/api/cash-accounts/${a.code}`, { action: "update", isActive: !a.isActive }, `${a.label} ${a.isActive ? "dinonaktifkan" : "diaktifkan"}.`)}
                          className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                        >
                          {a.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-bold">
                <td className="py-2 px-2.5" colSpan={2}>Total kas &amp; setara kas</td>
                <td className="py-2 px-2.5 text-right tabular-nums">{formatRupiah(accounts.filter((a) => a.isActive).reduce((s, a) => s + a.balance, 0))}</td>
                <td colSpan={canManage ? 2 : 1} />
              </tr>
            </tfoot>
          </table>
          <p className="text-[11px]" style={{ color: "var(--muted)" }}>
            Pindah dana antar rekening: Buku Kas → Kas Keluar → <strong>Mutasi Antar Rekening</strong>. Bunga dari bank konvensional otomatis dicatat sebagai dana non-halal (Dana Kebajikan), bukan pendapatan.
          </p>
        </div>

        {canManage && (
          <form onSubmit={addAccount} className="card-box rounded-xl p-5 space-y-3 h-fit text-xs">
            <h3 className="font-semibold text-sm">Tambah Rekening</h3>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="w-full px-3 py-2 rounded-lg" style={inputStyle}>
              <option value="BANK">Rekening bank</option>
              <option value="TUNAI">Kas tunai (brankas/kas kecil)</option>
            </select>
            <input required placeholder="Nama rekening, mis. Rekening Operasional" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} className="w-full px-3 py-2 rounded-lg" style={inputStyle} />
            {form.kind === "BANK" && (
              <>
                <input required placeholder="Nama bank, mis. BSI" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className="w-full px-3 py-2 rounded-lg" style={inputStyle} />
                <input placeholder="Nomor rekening (opsional)" value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} className="w-full px-3 py-2 rounded-lg" style={inputStyle} />
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={form.isSyariah} onChange={(e) => setForm({ ...form, isSyariah: e.target.checked })} />
                  Bank syariah (bagi hasil = pendapatan)
                </label>
              </>
            )}
            <button type="submit" className="w-full py-2 rounded-lg font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              Simpan Rekening
            </button>
          </form>
        )}
      </div>

      <div className="card-box rounded-xl p-5 space-y-3 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sm">Rekonsiliasi Bank</h3>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Cocokkan saldo akhir bulan di rekening koran/buku tabungan dengan saldo buku. Bila berbeda, catat transaksi yang belum tercatat (biaya admin, bagi hasil) di Buku Kas, lalu simpan ulang.
            </p>
          </div>
          <label className="text-xs flex items-center gap-2">
            Periode
            <input type="month" value={recPeriod} onChange={(e) => setRecPeriod(e.target.value)} className="px-2.5 py-1.5 rounded-lg" style={inputStyle} />
          </label>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="surface-box">
            <tr>
              <th className="py-2 px-2.5">Rekening bank</th>
              <th className="py-2 px-2.5">Saldo rekening koran akhir {recPeriod}</th>
              <th className="py-2 px-2.5">Catatan (wajib bila selisih)</th>
              <th className="py-2 px-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {accounts.filter((a) => a.kind === "BANK" && a.isActive).map((a) => (
              <tr key={a.code}>
                <td className="py-2 px-2.5">
                  {a.label}
                  {a.lastReconciliation && (
                    <div className="text-[11px]" style={{ color: "var(--muted)" }}>
                      Terakhir {a.lastReconciliation.period} ({formatDateId(a.lastReconciliation.createdAt)}): koran {formatRupiah(a.lastReconciliation.statementBalance)} • buku {formatRupiah(a.lastReconciliation.ledgerBalance)}
                    </div>
                  )}
                </td>
                <td className="py-2 px-2.5">
                  <input
                    inputMode="numeric"
                    placeholder="mis. 12500000"
                    disabled={!canManage}
                    value={recInput[a.code]?.balance ?? ""}
                    onChange={(e) => setRecInput({ ...recInput, [a.code]: { balance: e.target.value, note: recInput[a.code]?.note ?? "" } })}
                    className="w-40 px-2.5 py-1.5 rounded-lg"
                    style={inputStyle}
                  />
                </td>
                <td className="py-2 px-2.5">
                  <input
                    disabled={!canManage}
                    value={recInput[a.code]?.note ?? ""}
                    onChange={(e) => setRecInput({ ...recInput, [a.code]: { balance: recInput[a.code]?.balance ?? "", note: e.target.value } })}
                    className="w-full px-2.5 py-1.5 rounded-lg"
                    style={inputStyle}
                  />
                </td>
                <td className="py-2 px-2.5 text-right">
                  {canManage && (
                    <button onClick={() => reconcile(a)} className="px-2.5 py-1 rounded-md cursor-pointer font-semibold" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                      Simpan
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
