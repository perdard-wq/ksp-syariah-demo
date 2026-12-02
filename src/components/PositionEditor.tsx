"use client";

import { useEffect, useState } from "react";
import { formatRupiah } from "@/lib/format";

interface Position {
  code: string;
  name: string;
  mandatorySaving: number;
  sortOrder: number;
  isActive: boolean;
  _count?: { members: number };
  isNew?: boolean;
}

const cell = { backgroundColor: "var(--bg)", border: "1px solid var(--border)" };

/** Tabel jabatan & nominal simpanan wajib bulanan. */
export default function PositionEditor({ canEdit }: { canEdit: boolean }) {
  const [rows, setRows] = useState<Position[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await fetch("/api/positions");
    if (r.ok) setRows((await r.json()).positions);
  }
  useEffect(() => {
    load();
  }, []);

  const update = (i: number, patch: Partial<Position>) => setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/positions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          positions: rows.map((r, i) => ({ code: r.code.trim().toUpperCase(), name: r.name.trim(), mandatorySaving: r.mandatorySaving, sortOrder: i + 1, isActive: r.isActive })),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: d.error || "Gagal menyimpan jabatan" });
        return;
      }
      setMsg({ type: "ok", text: "Tabel jabatan disimpan. Nominal baru berlaku saat rekap payroll berikutnya dibuat/dihitung ulang." });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-box rounded-xl p-5 space-y-3">
      <div>
        <h3 className="font-semibold text-sm">Jabatan &amp; Simpanan Wajib Bulanan</h3>
        <p className="text-xs" style={{ color: "var(--muted)" }}>
          Simpanan wajib dipotong dari gaji sesuai jabatan pegawai. Jabatan yang sudah dipakai tidak bisa dihapus, tetapi bisa dinonaktifkan.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="surface-box">
            <tr>
              <th className="py-2 px-2">Kode</th>
              <th className="py-2 px-2">Nama Jabatan</th>
              <th className="py-2 px-2 text-right">Simpanan Wajib (Rp)</th>
              <th className="py-2 px-2 text-center">Pegawai</th>
              <th className="py-2 px-2 text-center">Aktif</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="py-1.5 px-2">
                  {r.isNew ? (
                    <input aria-label="Kode jabatan" value={r.code} onChange={(e) => update(i, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })} placeholder="MIS. GOL_III" className="w-28 px-2 py-1 rounded" style={cell} />
                  ) : (
                    <span className="font-mono">{r.code}</span>
                  )}
                </td>
                <td className="py-1.5 px-2">
                  <input aria-label="Nama jabatan" disabled={!canEdit} value={r.name} onChange={(e) => update(i, { name: e.target.value })} className="w-full min-w-40 px-2 py-1 rounded" style={cell} />
                </td>
                <td className="py-1.5 px-2 text-right">
                  <input aria-label="Simpanan wajib" type="number" min={0} step={5000} disabled={!canEdit} value={r.mandatorySaving} onChange={(e) => update(i, { mandatorySaving: Math.max(0, Number(e.target.value) || 0) })} className="w-28 px-2 py-1 rounded text-right tabular-nums" style={cell} />
                  <div className="text-[10px]" style={{ color: "var(--muted)" }}>{formatRupiah(r.mandatorySaving)}</div>
                </td>
                <td className="py-1.5 px-2 text-center tabular-nums">{r._count?.members ?? 0}</td>
                <td className="py-1.5 px-2 text-center">
                  <input type="checkbox" aria-label="Aktif" disabled={!canEdit} checked={r.isActive} onChange={(e) => update(i, { isActive: e.target.checked })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && (
        <div className="text-xs px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}
      {canEdit && (
        <div className="flex justify-between gap-2">
          <button
            type="button"
            onClick={() => setRows((p) => [...p, { code: "", name: "", mandatorySaving: 150000, sortOrder: p.length + 1, isActive: true, isNew: true }])}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box"
          >
            + Tambah Jabatan
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy || rows.some((r) => r.code.length < 2 || r.name.trim().length < 2)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            {busy ? "Menyimpan..." : "Simpan Tabel Jabatan"}
          </button>
        </div>
      )}
    </div>
  );
}
