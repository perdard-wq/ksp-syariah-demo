"use client";

import { useState } from "react";
import { formatRupiah } from "@/lib/format";

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const TYPES = [
  { key: "pokok", type: "POKOK", label: "Simpanan Pokok" },
  { key: "wajib", type: "WAJIB", label: "Simpanan Wajib" },
  { key: "sukarela", type: "SUKARELA", label: "Simpanan Sukarela" },
] as const;
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Form tambah saldo awal simpanan satu anggota (nominal ditambahkan ke saldo yang ada). */
export default function SaldoAwalModal({
  member,
  onClose,
  onDone,
}: {
  member: { id: string; memberNumber: string; fullName: string; savingAccounts: Array<{ type: string; balance: number }> };
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [amounts, setAmounts] = useState({ pokok: 0, wajib: 0, sukarela: 0 });
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const balance = (type: string) => member.savingAccounts.filter((a) => a.type === type).reduce((s, a) => s + a.balance, 0);
  const total = amounts.pokok + amounts.wajib + amounts.sukarela;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (total <= 0) return setErr("Isi minimal satu nominal.");
    if (!confirm(`Tambah saldo awal ${formatRupiah(total)} untuk ${member.memberNumber}? Jurnal dibukukan per ${date}.`)) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/members/${member.id}/opening-balance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...amounts, date, note }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Gagal menyimpan");
      onDone(`Saldo awal ${formatRupiah(total)} ditambahkan ke ${member.memberNumber}.`);
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="saldo-awal-title">
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="card-box rounded-xl p-5 w-full max-w-lg space-y-3 shadow-lg max-h-[90vh] overflow-y-auto text-xs">
        <h2 id="saldo-awal-title" className="font-semibold text-sm">Tambah Saldo Awal Simpanan</h2>
        <div className="font-medium">{member.memberNumber} — {member.fullName}</div>
        <p style={{ color: "var(--muted)" }}>
          Untuk simpanan yang sudah ada sebelum aplikasi dipakai (mis. dari buku manual). Nominal <b>ditambahkan</b> ke saldo sekarang,
          dibukukan D Ekuitas Saldo Awal / K Simpanan. Ketua dan Pengawas mendapat notifikasi.
        </p>
        <table className="w-full">
          <thead>
            <tr style={{ color: "var(--muted)" }}>
              <th className="text-left font-medium py-1">Jenis</th>
              <th className="text-right font-medium">Saldo sekarang</th>
              <th className="text-right font-medium">Tambah</th>
              <th className="text-right font-medium">Menjadi</th>
            </tr>
          </thead>
          <tbody>
            {TYPES.map((t) => (
              <tr key={t.key}>
                <td className="py-1">{t.label}</td>
                <td className="text-right tabular-nums">{formatRupiah(balance(t.type))}</td>
                <td className="text-right pl-2">
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={amounts[t.key] || ""}
                    onChange={(e) => setAmounts((a) => ({ ...a, [t.key]: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                    placeholder="0"
                    aria-label={`Tambah ${t.label}`}
                    className="w-32 px-2 py-1.5 rounded-lg text-right tabular-nums"
                    style={inputStyle}
                  />
                </td>
                <td className="text-right tabular-nums font-medium pl-2">{formatRupiah(balance(t.type) + amounts[t.key])}</td>
              </tr>
            ))}
            <tr style={{ borderTop: "1px solid var(--border)" }}>
              <td className="py-1 font-semibold">Total ditambahkan</td>
              <td />
              <td className="text-right tabular-nums font-semibold">{formatRupiah(total)}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="font-medium">Tanggal posisi saldo</span>
            <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} required className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
          <label className="block">
            <span className="font-medium">Keterangan / sumber data</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} required minLength={5} maxLength={300} placeholder="mis. Buku simpanan manual per 31-12-2025" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
        </div>
        <p style={{ color: "var(--muted)" }}>Tanggal di periode yang sudah tutup buku akan ditolak. Bila salah input, perbaiki lewat <b>Import Excel / Migrasi Awal</b> dengan saldo yang benar (sistem menyesuaikan selisihnya).</p>
        {err && <p style={{ color: "var(--error)" }}>{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg surface-box cursor-pointer">Batal</button>
          <button type="submit" disabled={busy || total <= 0} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            {busy ? "Menyimpan…" : "Simpan Saldo Awal"}
          </button>
        </div>
      </form>
    </div>
  );
}
