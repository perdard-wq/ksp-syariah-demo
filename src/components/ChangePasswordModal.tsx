"use client";

import { useState } from "react";

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

export default function ChangePasswordModal({ onClose, forced = false, onChanged }: { onClose: () => void; forced?: boolean; onChanged?: () => void }) {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const strongEnough = newPassword.length >= 8 && /[A-Za-z]/.test(newPassword) && /\d/.test(newPassword);
  const matches = newPassword.length > 0 && newPassword === confirmPassword;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Gagal mengganti password" });
        return;
      }
      setMsg({ type: "ok", text: "Password berhasil diganti. Sesi di perangkat lain otomatis keluar." });
      setCurrent("");
      setNew("");
      setConfirm("");
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={forced ? "no-print" : "fixed inset-0 z-50 flex items-center justify-center p-4 no-print"}
      style={forced ? undefined : { backgroundColor: "rgba(0,0,0,0.45)" }}
      onClick={forced ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="chg-pw-title"
    >
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="card-box rounded-xl p-5 w-full max-w-sm space-y-3 shadow-lg">
        <h2 id="chg-pw-title" className="font-semibold text-sm">{forced ? "Wajib Ganti Password" : "Ganti Password"}</h2>
        <label className="block text-xs">
          <span style={{ color: "var(--muted)" }}>{forced ? "Password sementara (dari Sekretaris/Admin)" : "Password lama"}</span>
          <input type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrent(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg text-sm" style={inputStyle} />
        </label>
        <label className="block text-xs">
          <span style={{ color: "var(--muted)" }}>Password baru</span>
          <input type="password" autoComplete="new-password" required value={newPassword} onChange={(e) => setNew(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg text-sm" style={inputStyle} />
          <span className="text-[11px]" style={{ color: newPassword && !strongEnough ? "var(--error)" : "var(--muted)" }}>
            Minimal 8 karakter, mengandung huruf dan angka.
          </span>
        </label>
        <label className="block text-xs">
          <span style={{ color: "var(--muted)" }}>Ulangi password baru</span>
          <input type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirm(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg text-sm" style={inputStyle} />
          {confirmPassword && !matches && (
            <span className="text-[11px]" style={{ color: "var(--error)" }}>Belum sama dengan password baru.</span>
          )}
        </label>
        {msg && (
          <div
            className="text-xs px-3 py-2 rounded-lg font-medium"
            style={{
              backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`,
              color: `var(--${msg.type === "ok" ? "success" : "error"})`,
            }}
          >
            {msg.text}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">
            {forced ? "Keluar" : "Tutup"}
          </button>
          <button
            type="submit"
            disabled={busy || !strongEnough || !matches || !currentPassword}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            {busy ? "Menyimpan..." : "Simpan Password"}
          </button>
        </div>
      </form>
    </div>
  );
}
