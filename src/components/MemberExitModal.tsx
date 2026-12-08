"use client";

import { useEffect, useState } from "react";
import { formatRupiah } from "@/lib/format";
import { EXIT_REASON_INFO, EXIT_REASON_KEYS, type ExitReason } from "@/lib/memberStatus";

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

/** Anggota keluar (pensiun, mutasi, mengundurkan diri, dll.): pencairan seluruh simpanan, dipotong sisa pinjaman. */
export default function MemberExitModal({
  memberId,
  plannedReason,
  onClose,
  onDone,
}: {
  memberId: string;
  plannedReason?: string | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [preview, setPreview] = useState<ExitPreview | null>(null);
  const [reason, setReason] = useState<ExitReason>(plannedReason && plannedReason in EXIT_REASON_INFO ? (plannedReason as ExitReason) : "PENSIUN");
  const info = EXIT_REASON_INFO[reason];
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
      onDone(`${preview?.member.fullName} tercatat keluar: ${info.label}. Simpanan ${formatRupiah(d.result.totalSaving)} − utang ${formatRupiah(d.result.totalDebt)} = dibayarkan ${formatRupiah(d.result.netPayout)}.`);
    } finally {
      setBusy(false);
    }
  }

  const typeLabel: Record<string, string> = { POKOK: "Simpanan Pokok", WAJIB: "Simpanan Wajib", SUKARELA: "Simpanan Sukarela" };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="exit-title">
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="card-box rounded-xl p-5 w-full max-w-lg space-y-3 shadow-lg max-h-[90vh] overflow-y-auto text-xs">
        <h2 id="exit-title" className="font-semibold text-sm">Anggota Keluar — Pencairan Seluruh Simpanan</h2>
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
                <span>{reason === "MENINGGAL" ? "Dibayarkan ke ahli waris" : "Dibayarkan ke anggota"}</span>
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
                    <select value={reason} onChange={(e) => setReason(e.target.value as ExitReason)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                      {EXIT_REASON_KEYS.map((k) => <option key={k} value={k}>{EXIT_REASON_INFO[k].long}</option>)}
                    </select>
                    {plannedReason && <span className="text-[11px]" style={{ color: "var(--muted)" }}>Terisi dari rencana keluar di data anggota.</span>}
                  </label>
                  <label className="block">
                    <span style={{ color: "var(--muted)" }}>Tanggal pencairan</span>
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                  </label>
                </div>
                <label className="block">
                  <span style={{ color: "var(--muted)" }}>Keterangan {info.noteRequired ? "(wajib)" : "(opsional)"} — {info.hint}</span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} required={info.noteRequired} minLength={info.noteRequired ? 3 : undefined} maxLength={300}
                    placeholder={reason === "PINDAH" ? "mis. Mutasi ke kantor wilayah X per 1 Januari" : reason === "MENINGGAL" ? "Nama ahli waris & hubungan keluarga" : reason === "DIBERHENTIKAN" ? "No./tanggal keputusan pengurus atau RAT" : ""} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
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
