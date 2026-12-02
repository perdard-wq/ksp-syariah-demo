"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDateId } from "@/lib/format";

interface Account {
  id: string;
  username: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  roles: Array<{ role: string }>;
}
interface MemberRow {
  id: string;
  memberNumber: string;
  fullName: string;
  employeeId: string;
  status: string;
  user: Account | null;
}
interface Created {
  memberNumber: string;
  fullName: string;
  username: string;
  tempPassword: string;
}

const ROLE_OPTS = ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR", "PENGAWAS", "ADMIN"];
const ROLE_LABEL: Record<string, string> = { KETUA: "Ketua", WAKIL_KETUA: "Wakil Ketua", SEKRETARIS: "Sekretaris", BENDAHARA: "Bendahara", VERIFIKATUR: "Verifikatur", PENGAWAS: "Pengawas", ADMIN: "Admin", ANGGOTA: "Anggota" };
const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

/** Manajemen akun login: buat akun massal, reset password, buka kunci, aktif/nonaktif, atur peran (Admin). */
export default function AkunPenggunaTab() {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"ALL" | "NONE" | "PENGURUS" | "LOCKED">("ALL");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [secrets, setSecrets] = useState<Created[] | null>(null);
  const [editRoles, setEditRoles] = useState<MemberRow | null>(null);
  const [roleDraft, setRoleDraft] = useState<string[]>([]);

  async function load() {
    const r = await fetch("/api/users");
    if (r.ok) {
      const d = await r.json();
      setMembers(d.members);
      setIsAdmin(d.isAdmin);
    }
  }
  useEffect(() => {
    load();
  }, []);

  const now = Date.now();
  const isLocked = (a: Account | null) => !!a?.lockedUntil && new Date(a.lockedUntil).getTime() > now;
  const eligible = members.filter((m) => !m.user && !m.employeeId.startsWith("BELUM-NIP"));
  const noNip = members.filter((m) => !m.user && m.employeeId.startsWith("BELUM-NIP"));

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return members.filter((m) => {
      if (s && !`${m.fullName} ${m.employeeId} ${m.memberNumber}`.toLowerCase().includes(s)) return false;
      if (filter === "NONE") return !m.user;
      if (filter === "PENGURUS") return !!m.user?.roles.some((r) => r.role !== "ANGGOTA");
      if (filter === "LOCKED") return isLocked(m.user);
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, q, filter]);

  async function bulkCreate() {
    if (!window.confirm(`Buat akun untuk ${eligible.length} anggota (username = NIP, password sementara acak)? Daftar password hanya ditampilkan SEKALI.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      setSecrets(d.created);
      setMsg({ type: "ok", text: `${d.created.length} akun dibuat.${d.skipped.length ? ` Dilewati: ${d.skipped.join("; ")}` : ""}` });
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function act(m: MemberRow, action: "RESET_PASSWORD" | "UNLOCK" | "DEACTIVATE" | "ACTIVATE" | "SET_ROLES", roles?: string[]) {
    if (!m.user) return;
    if (action === "RESET_PASSWORD" && !window.confirm(`Reset password ${m.fullName}? Password lama langsung tidak berlaku dan semua sesinya keluar.`)) return;
    if (action === "DEACTIVATE" && !window.confirm(`Nonaktifkan akun ${m.fullName}? Ia tidak bisa login sampai diaktifkan lagi.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`/api/users/${m.user.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, roles }) });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      if (action === "RESET_PASSWORD") setSecrets([{ memberNumber: m.memberNumber, fullName: m.fullName, username: m.user.username, tempPassword: d.tempPassword }]);
      else setMsg({ type: "ok", text: `Akun ${m.fullName} diperbarui.` });
      setEditRoles(null);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function downloadSecrets() {
    if (!secrets) return;
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(secrets.map((s) => ({ "No Anggota": s.memberNumber, Nama: s.fullName, "Username (NIP)": s.username, "Password Sementara": s.tempPassword })));
    ws["!cols"] = [{ wch: 12 }, { wch: 34 }, { wch: 22 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Akun_Baru");
    XLSX.writeFile(wb, `Password_Sementara_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const badge = (text: string, tone: string) => (
    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold" style={{ backgroundColor: `color-mix(in srgb, var(--${tone}) 14%, transparent)`, color: `var(--${tone})` }}>{text}</span>
  );

  return (
    <div className="space-y-4 text-xs">
      {msg && (
        <div className="px-3 py-2 rounded-lg font-medium" role="status" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}

      <div className="card-box rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-sm">Akun anggota</div>
          <div style={{ color: "var(--muted)" }}>
            {members.filter((m) => m.user).length} dari {members.length} anggota aktif sudah punya akun • {eligible.length} siap dibuatkan • {noNip.length} belum ber-NIP
          </div>
        </div>
        <button disabled={busy || eligible.length === 0} onClick={bulkCreate} className="px-3 py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
          Buat Akun untuk {eligible.length} Anggota
        </button>
      </div>

      <div className="card-box rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / NIP / no anggota" aria-label="Cari" className="grow min-w-48 px-3 py-2 rounded-lg" style={inputStyle} />
          <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter" className="px-2 py-2 rounded-lg" style={inputStyle}>
            <option value="ALL">Semua</option>
            <option value="NONE">Belum punya akun</option>
            <option value="PENGURUS">Pengurus / Pengawas</option>
            <option value="LOCKED">Terkunci</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="surface-box">
              <tr>
                <th className="py-2 px-2">Anggota</th>
                <th className="py-2 px-2">Username</th>
                <th className="py-2 px-2">Peran</th>
                <th className="py-2 px-2">Status</th>
                <th className="py-2 px-2">Login terakhir</th>
                <th className="py-2 px-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {list.map((m) => (
                <tr key={m.id}>
                  <td className="py-1.5 px-2">
                    <div className="font-medium">{m.fullName}</div>
                    <div style={{ color: "var(--muted)" }}>{m.memberNumber} • {m.employeeId.startsWith("BELUM-NIP") ? "NIP belum ada" : m.employeeId}</div>
                  </td>
                  <td className="py-1.5 px-2 font-mono">{m.user?.username ?? "—"}</td>
                  <td className="py-1.5 px-2">{m.user ? m.user.roles.map((r) => ROLE_LABEL[r.role] ?? r.role).join(", ") : "—"}</td>
                  <td className="py-1.5 px-2 space-x-1">
                    {!m.user
                      ? badge("Belum ada akun", "muted")
                      : !m.user.isActive
                        ? badge("Nonaktif", "error")
                        : isLocked(m.user)
                          ? badge("Terkunci", "error")
                          : m.user.mustChangePassword
                            ? badge("Menunggu ganti password", "warning")
                            : badge("Aktif", "success")}
                  </td>
                  <td className="py-1.5 px-2">{m.user?.lastLoginAt ? formatDateId(m.user.lastLoginAt) : "—"}</td>
                  <td className="py-1.5 px-2 text-right">
                    {m.user && (
                      <div className="flex flex-wrap justify-end gap-1">
                        <button disabled={busy} onClick={() => act(m, "RESET_PASSWORD")} className="px-1.5 py-0.5 rounded surface-box cursor-pointer">Reset password</button>
                        {isLocked(m.user) && <button disabled={busy} onClick={() => act(m, "UNLOCK")} className="px-1.5 py-0.5 rounded surface-box cursor-pointer">Buka kunci</button>}
                        {isAdmin && (
                          <button disabled={busy} onClick={() => { setEditRoles(m); setRoleDraft(m.user!.roles.map((r) => r.role)); }} className="px-1.5 py-0.5 rounded surface-box cursor-pointer">Peran</button>
                        )}
                        {m.user.isActive ? (
                          <button disabled={busy} onClick={() => act(m, "DEACTIVATE")} className="px-1.5 py-0.5 rounded cursor-pointer" style={{ color: "var(--error)", border: "1px solid var(--border)" }}>Nonaktifkan</button>
                        ) : (
                          <button disabled={busy} onClick={() => act(m, "ACTIVATE")} className="px-1.5 py-0.5 rounded surface-box cursor-pointer">Aktifkan</button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {secrets && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(0,0,0,0.5)" }} role="dialog" aria-modal="true" aria-labelledby="sec-title">
          <div className="card-box rounded-xl p-5 w-full max-w-2xl space-y-3 max-h-[90vh] flex flex-col">
            <h2 id="sec-title" className="font-semibold text-sm">Password Sementara — hanya ditampilkan sekali</h2>
            <p style={{ color: "var(--error)" }}>
              Unduh atau catat sekarang, lalu bagikan secara pribadi ke masing-masing anggota (bukan di grup). Setelah jendela ini ditutup, password tidak bisa dilihat lagi. Anggota wajib menggantinya saat login pertama.
            </p>
            <div className="overflow-y-auto grow">
              <table className="w-full text-left">
                <thead className="surface-box"><tr><th className="py-1.5 px-2">Nama</th><th className="py-1.5 px-2">Username</th><th className="py-1.5 px-2">Password sementara</th></tr></thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {secrets.map((s) => (
                    <tr key={s.username}><td className="py-1 px-2">{s.fullName}</td><td className="py-1 px-2 font-mono">{s.username}</td><td className="py-1 px-2 font-mono font-bold">{s.tempPassword}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={downloadSecrets} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Unduh Excel</button>
              <button onClick={() => window.confirm("Sudah dicatat/diunduh? Password tidak bisa ditampilkan lagi.") && setSecrets(null)} className="px-3 py-1.5 rounded-lg cursor-pointer surface-box">Tutup</button>
            </div>
          </div>
        </div>
      )}

      {editRoles && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} role="dialog" aria-modal="true" aria-labelledby="role-title" onClick={() => setEditRoles(null)}>
          <div className="card-box rounded-xl p-5 w-full max-w-sm space-y-3" onClick={(e) => e.stopPropagation()}>
            <h2 id="role-title" className="font-semibold text-sm">Peran {editRoles.fullName}</h2>
            <p style={{ color: "var(--muted)" }}>Peran Anggota selalu melekat. Pengurus sebaiknya sesuai hasil RAT/SK. Perubahan berlaku setelah yang bersangkutan login ulang.</p>
            <div className="grid grid-cols-2 gap-1.5">
              {ROLE_OPTS.map((r) => (
                <label key={r} className="flex items-center gap-2">
                  <input type="checkbox" checked={roleDraft.includes(r)} onChange={(e) => setRoleDraft((p) => (e.target.checked ? [...p, r] : p.filter((x) => x !== r)))} />
                  {ROLE_LABEL[r]}
                </label>
              ))}
            </div>
            {roleDraft.includes("PENGAWAS") && roleDraft.some((r) => ["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR"].includes(r)) && (
              <p role="alert" style={{ color: "var(--warning)" }}>Pengawas sebaiknya tidak merangkap pengurus (pemisahan tugas).</p>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditRoles(null)} className="px-3 py-1.5 rounded-lg surface-box cursor-pointer">Batal</button>
              <button disabled={busy} onClick={() => act(editRoles, "SET_ROLES", [...new Set(["ANGGOTA", ...roleDraft])])} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Simpan</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
