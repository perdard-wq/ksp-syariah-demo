"use client";

import { useEffect, useState } from "react";

interface Log {
  id: string;
  role: string;
  action: string;
  entityType: string;
  entityId: string | null;
  detailsJson: string | null;
  createdAt: string;
  user: { username: string; fullName: string } | null;
}
interface Resp {
  logs: Log[];
  total: number;
  page: number;
  pageSize: number;
  actions: Array<{ action: string; count: number }>;
  users: Array<{ id: string; fullName: string }>;
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

/** Jejak audit seluruh aksi pengurus/anggota — filter, halaman, ekspor Excel (hanya baca). */
export default function AuditTrailTab() {
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [userId, setUserId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const params = new URLSearchParams({ ...(q && { q }), ...(action && { action }), ...(userId && { userId }), ...(from && { from }), ...(to && { to }) });

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/audit-logs?${params.toString()}&page=${page}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setData(d))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, action, userId, from, to, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div className="card-box rounded-xl p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block grow min-w-48"><span style={{ color: "var(--muted)" }}>Cari (aksi, objek, rincian, nama)</span>
          <input value={q} onChange={(e) => reset(() => setQ(e.target.value))} placeholder="mis. PT-202609 atau DISBURSE" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
        <label className="block"><span style={{ color: "var(--muted)" }}>Aksi</span>
          <select value={action} onChange={(e) => reset(() => setAction(e.target.value))} className="mt-1 px-2 py-2 rounded-lg" style={inputStyle}>
            <option value="">Semua</option>
            {data?.actions.map((a) => <option key={a.action} value={a.action}>{a.action} ({a.count})</option>)}
          </select></label>
        <label className="block"><span style={{ color: "var(--muted)" }}>Pengguna</span>
          <select value={userId} onChange={(e) => reset(() => setUserId(e.target.value))} className="mt-1 px-2 py-2 rounded-lg" style={inputStyle}>
            <option value="">Semua</option>
            {data?.users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </select></label>
        <label className="block"><span style={{ color: "var(--muted)" }}>Dari</span>
          <input type="date" value={from} onChange={(e) => reset(() => setFrom(e.target.value))} className="mt-1 px-2 py-2 rounded-lg" style={inputStyle} /></label>
        <label className="block"><span style={{ color: "var(--muted)" }}>Sampai</span>
          <input type="date" value={to} onChange={(e) => reset(() => setTo(e.target.value))} className="mt-1 px-2 py-2 rounded-lg" style={inputStyle} /></label>
        <a href={`/api/audit-logs?${params.toString()}&format=xlsx`} className="px-3 py-2 rounded-lg font-medium surface-box">Ekspor Excel</a>
      </div>

      <div className="flex items-center justify-between">
        <span style={{ color: "var(--muted)" }}>{data ? `${data.total.toLocaleString("id-ID")} catatan` : "Memuat…"}</span>
        <div className="flex items-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2 py-1 rounded surface-box cursor-pointer disabled:opacity-40">‹ Sebelumnya</button>
          <span>Hal {page} / {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="px-2 py-1 rounded surface-box cursor-pointer disabled:opacity-40">Berikutnya ›</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="surface-box">
            <tr>
              <th className="py-2 px-2">Waktu</th>
              <th className="py-2 px-2">Pengguna / Peran</th>
              <th className="py-2 px-2">Aksi</th>
              <th className="py-2 px-2">Objek</th>
              <th className="py-2 px-2">Rincian</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {data?.logs.map((l) => (
              <tr key={l.id} className="align-top">
                <td className="py-1.5 px-2 whitespace-nowrap">{new Date(l.createdAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "medium" })}</td>
                <td className="py-1.5 px-2">
                  <div className="font-medium">{l.user?.fullName ?? "Sistem"}</div>
                  <div style={{ color: "var(--muted)" }}>{l.role}</div>
                </td>
                <td className="py-1.5 px-2 font-semibold" style={{ color: "var(--primary)" }}>{l.action}</td>
                <td className="py-1.5 px-2">{l.entityType}</td>
                <td className="py-1.5 px-2 max-w-md">
                  {l.detailsJson ? (
                    <button onClick={() => setOpen(open === l.id ? null : l.id)} className="text-left font-mono break-all cursor-pointer" style={{ color: "var(--muted)" }}>
                      {open === l.id ? l.detailsJson : `${l.detailsJson.slice(0, 90)}${l.detailsJson.length > 90 ? "…" : ""}`}
                    </button>
                  ) : (
                    "-"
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
