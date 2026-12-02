"use client";

import { useEffect, useState } from "react";
import { formatRupiah } from "@/lib/format";

interface ExitPreview {
  member: { memberNumber: string; fullName: string };
  savings: Array<{ type: string; balance: number }>;
  totalSaving: number;
  loans: Array<{ id: string; loanNumber: string; type: string; remaining: number; pendingAdmin: number }>;
  totalDebt: number;
  inProcessLoans: Array<{ loanNumber: string; status: string }>;
  netPayout: number;
  canProcess: boolean;
  blockReason: string | null;
}

/** Pencairan seluruh simpanan pegawai pindah/pensiun, dipotong sisa pinjaman. */
export default function MemberExitModal({
  memberId,
  onClose,
  onDone,
}: {
  memberId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [preview, setPreview] = useState<ExitPreview | null>(null);
  const [reason, setReason] = useState<"PINDAH" | "PENSIUN" | "LAINNYA">("PINDAH");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(() => {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  });
  const [confirmText, setConfirmText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/members/${memberId}/exit`)
      .then((r) => r.json())
      .then((d) => (d.preview ? setPreview(d.preview) : setErr(d.error || "Gagal memuat")));
  }, [memberId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/members/${memberId}/exit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, note: note || undefined, date }),
      });
      const d = await res.json();
      if (!res.ok) {
        setErr(d.error || "Gagal memproses");
        return;
      }
      onDone(`${preview?.member.fullName} keluar (${reason}). Simpanan ${formatRupiah(d.result.totalSaving)} − utang ${formatRupiah(d.result.totalDebt)} = dibayarkan ${formatRupiah(d.result.netPayout)}.`);
    } finally {
      setBusy(false);
    }
  }

  const typeLabel: Record<string, string> = { POKOK: "Simpanan Pokok", WAJIB: "Simpanan Wajib", SUKARELA: "Simpanan Sukarela" };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="exit-title">
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="card-box rounded-xl p-5 w-full max-w-lg space-y-3 shadow-lg max-h-[90vh] overflow-y-auto text-xs">
        <h2 id="exit-title" className="font-semibold text-sm">Pegawai Keluar — Pencairan Seluruh Simpanan</h2>
        {!preview && !err && <p style={{ color: "var(--muted)" }}>Menghitung…</p>}
        {preview && (
          <>
            <div className="font-medium">{preview.member.memberNumber} — {preview.member.fullName}</div>
            <div className="surface-box rounded-lg p-3 space-y-1">
              {preview.savings.map((s) => (
                <div key={s.type} className="flex justify-between"><span>{typeLabel[s.type] ?? s.type}</span><span className="tabular-nums">{formatRupiah(s.balance)}</span></div>
              ))}
              <div className="flex justify-between font-semibold pt-1" style={{ borderTop: "1px solid var(--border)" }}><span>Total simpanan</span><span className="tabular-nums">{formatRupiah(preview.totalSaving)}</span></div>
              {preview.loans.map((l) => (
                <div key={l.id} className="flex justify-between" style={{ color: "var(--warning)" }}>
                  <span>Pelunasan {l.loanNumber} ({l.type === "CASH" ? "pribadi" : "barang"}){l.pendingAdmin ? " + admin" : ""}</span>
                  <span className="tabular-nums">− {formatRupiah(l.remaining + l.pendingAdmin)}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold pt-1" style={{ borderTop: "1px solid var(--border)" }}>
                <span>Dibayarkan ke pegawai</span>
                <span className="tabular-nums" style={{ color: preview.netPayout >= 0 ? "var(--success)" : "var(--error)" }}>{formatRupiah(preview.netPayout)}</span>
              </div>
            </div>
            {preview.inProcessLoans.length > 0 && (
              <p style={{ color: "var(--muted)" }}>Pengajuan yang masih diproses akan dibatalkan: {preview.inProcessLoans.map((l) => l.loanNumber).join(", ")}.</p>
            )}
            {preview.blockReason ? (
              <div className="px-3 py-2 rounded-lg font-medium" role="alert" style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}>{preview.blockReason}</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span style={{ color: "var(--muted)" }}>Alasan keluar</span>
                    <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                      <option value="PINDAH">Pindah tugas / mutasi</option>
                      <option value="PENSIUN">Pensiun</option>
                      <option value="LAINNYA">Lainnya</option>
                    </select>
                  </label>
                  <label className="block">
                    <span style={{ color: "var(--muted)" }}>Tanggal pencairan</span>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                  </label>
                </div>
                <label className="block">
                  <span style={{ color: "var(--muted)" }}>Keterangan {reason === "LAINNYA" ? "(wajib)" : "(opsional)"}</span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} required={reason === "LAINNYA"} maxLength={300} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                </label>
                <label className="block">
                  <span style={{ color: "var(--muted)" }}>Ketik <strong>{preview.member.memberNumber}</strong> untuk konfirmasi. Proses ini tidak dapat dibatalkan dari aplikasi; akun login pegawai akan dinonaktifkan.</span>
                  <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                </label>
              </>
            )}
          </>
        )}
        {err && <div className="px-3 py-2 rounded-lg font-medium" role="alert" style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}>{err}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box">Tutup</button>
          {preview?.canProcess && (
            <button type="submit" disabled={busy || confirmText.trim() !== preview.member.memberNumber} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--error)", color: "#fff" }}>
              {busy ? "Memproses..." : `Cairkan ${formatRupiah(preview.netPayout)} & Nonaktifkan`}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
