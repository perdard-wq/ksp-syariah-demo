"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import type { AppRole } from "@/lib/roles";

interface ClosingData {
  period: string;
  asOf: string;
  lockedThrough: string | null;
  locks: Array<{ period: string; lockedAt: string; note: string | null }>;
  allowanceBooked: number;
  allowance: {
    required: number;
    summary: Array<{ key: string; label: string; rate: number; count: number; outstanding: number; allowance: number }>;
    rows: Array<{ kind: string; id: string; loanNumber: string; borrower: string; type: string; remaining: number; daysOverdue: number; kol: string; kolLabel: string; rate: number; allowance: number }>;
  };
  assets: Array<{ id: string; name: string; acquiredAt: string; cost: number; usefulLifeMonths: number; accumulated: number; bookValue: number; monthly: number; pendingForPeriod: number }>;
  writtenOff: Array<{ id: string; loanNumber: string; type: string; writtenOffAt: string; writtenOffAmount: number; recoveredAmount: number; member: { memberNumber: string; fullName: string } }>;
}

const prevPeriod = () => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const label = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
};

/** Proses akhir bulan (penyusutan + penyisihan), kolektibilitas, hapus buku, dan kunci periode. */
export default function TutupBukuTab({ userRoles }: { userRoles: AppRole[] }) {
  const [period, setPeriod] = useState(prevPeriod());
  const [d, setD] = useState<ClosingData | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isBendahara = userRoles.includes("BENDAHARA") || userRoles.includes("ADMIN");
  const isKetua = userRoles.includes("KETUA") || userRoles.includes("ADMIN");

  async function load() {
    const r = await fetch(`/api/closing?period=${period}`);
    if (r.ok) setD(await r.json());
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  async function act(body: Record<string, unknown>, ok: (res: Record<string, unknown>) => string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/closing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) setMsg({ type: "err", text: j.error || "Gagal" });
      else setMsg({ type: "ok", text: ok(j.result) });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const pendingDep = d?.assets.reduce((s, a) => s + a.pendingForPeriod, 0) ?? 0;
  const allowGap = d ? d.allowance.required - d.allowanceBooked : 0;
  const isLocked = !!(d?.lockedThrough && d.lockedThrough >= period);

  return (
    <div className="space-y-4">
      <div className="card-box rounded-xl p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-sm">Tutup Buku Bulanan</h2>
            <p style={{ color: "var(--muted)" }}>
              Urutan: (1) catat semua transaksi &amp; rekonsiliasi bank → (2) Proses Akhir Bulan (penyusutan &amp; penyisihan) → (3) cetak laporan → (4) kunci periode.
            </p>
          </div>
          <label className="flex items-center gap-2">
            Periode
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
          </label>
        </div>
        {msg && (
          <div className="px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
            {msg.text}
          </div>
        )}
        {d && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="surface-box rounded-lg p-3 space-y-1">
              <div className="font-semibold">Penyusutan {label(period)}</div>
              <div>{pendingDep > 0 ? <span style={{ color: "var(--warning)" }}>Belum dibukukan {formatRupiah(pendingDep)}</span> : <span style={{ color: "var(--success)" }}>Sudah/ tidak ada</span>}</div>
            </div>
            <div className="surface-box rounded-lg p-3 space-y-1">
              <div className="font-semibold">Penyisihan piutang</div>
              <div>Dibutuhkan {formatRupiah(d.allowance.required)} • tercatat {formatRupiah(d.allowanceBooked)}</div>
              {allowGap !== 0 && <div style={{ color: "var(--warning)" }}>Perlu penyesuaian {formatRupiah(allowGap)}</div>}
            </div>
            <div className="surface-box rounded-lg p-3 space-y-1">
              <div className="font-semibold">Status kunci</div>
              <div>Terkunci sampai: <strong>{d.lockedThrough ? label(d.lockedThrough) : "belum pernah"}</strong></div>
              {isLocked && <div style={{ color: "var(--success)" }}>{label(period)} sudah terkunci</div>}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {isBendahara && !isLocked && (
            <button
              disabled={busy}
              onClick={() => act({ action: "monthEnd", period }, (r) => `Proses akhir bulan ${period} selesai: penyusutan ${formatRupiah(Number(r.depreciation))}, penyesuaian penyisihan ${formatRupiah(Number(r.allowanceAdjustment))}.`)}
              className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
            >
              Jalankan Proses Akhir Bulan
            </button>
          )}
          {(isBendahara || isKetua) && !isLocked && (
            <button
              disabled={busy}
              onClick={() => {
                if (!confirm(`Kunci buku sampai ${label(period)}? Setelah dikunci, transaksi bertanggal bulan itu atau sebelumnya tidak dapat dicatat/dikoreksi. Hanya Ketua yang dapat membuka kunci.`)) return;
                act({ action: "lock", period }, () => `Buku dikunci sampai ${label(period)}.`);
              }}
              className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box disabled:opacity-50"
            >
              Kunci Periode {label(period)}
            </button>
          )}
          {isKetua && d?.lockedThrough && (
            <button
              disabled={busy}
              onClick={() => {
                const reason = prompt(`Buka kunci ${label(d.lockedThrough!)}? Tindakan ini tercatat di Audit Trail.\n\nAlasan (min. 10 karakter):`, "");
                if (reason) act({ action: "unlock", reason }, (r) => `Kunci ${String(r.unlocked)} dibuka.`);
              }}
              className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box disabled:opacity-50"
              style={{ color: "var(--error)" }}
            >
              Buka Kunci {label(d.lockedThrough)}
            </button>
          )}
        </div>
      </div>

      {d && (
        <div className="card-box rounded-xl p-5 space-y-3 text-xs overflow-x-auto">
          <h3 className="font-semibold text-sm">Kolektibilitas Pinjaman per {formatDateId(d.asOf)}</h3>
          <table className="w-full">
            <thead className="surface-box">
              <tr><th className="py-2 px-2.5 text-left">Kolektibilitas</th><th className="text-right px-2.5">Tarif</th><th className="text-right px-2.5">Jumlah</th><th className="text-right px-2.5">Sisa pinjaman</th><th className="text-right px-2.5">Penyisihan</th></tr>
            </thead>
            <tbody>
              {d.allowance.summary.map((k) => (
                <tr key={k.key}><td className="py-1.5 px-2.5">{k.label}</td><td className="text-right px-2.5">{k.rate}%</td><td className="text-right px-2.5">{k.count}</td><td className="text-right px-2.5 tabular-nums">{formatRupiah(k.outstanding)}</td><td className="text-right px-2.5 tabular-nums">{formatRupiah(k.allowance)}</td></tr>
              ))}
            </tbody>
          </table>
          <p style={{ color: "var(--muted)" }}>Tarif penyisihan diatur di menu Pengaturan (kelompok Penyisihan). Kolektibilitas dihitung dari umur tunggakan cicilan tertua.</p>
          {d.allowance.rows.filter((x) => x.kol !== "LANCAR").length > 0 && (
            <table className="w-full">
              <thead className="surface-box">
                <tr><th className="py-2 px-2.5 text-left">Pinjaman bermasalah</th><th className="text-left px-2.5">Peminjam</th><th className="text-right px-2.5">Tunggakan</th><th className="text-right px-2.5">Sisa</th><th className="text-left px-2.5">Kolektibilitas</th><th className="text-right px-2.5">Aksi</th></tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {d.allowance.rows.filter((x) => x.kol !== "LANCAR").sort((a, b) => b.daysOverdue - a.daysOverdue).map((x) => (
                  <tr key={x.id}>
                    <td className="py-1.5 px-2.5">{x.loanNumber} • {x.type}</td>
                    <td className="px-2.5">{x.borrower}</td>
                    <td className="text-right px-2.5">{x.daysOverdue} hari</td>
                    <td className="text-right px-2.5 tabular-nums">{formatRupiah(x.remaining)}</td>
                    <td className="px-2.5" style={{ color: x.kol === "MACET" ? "var(--error)" : "var(--warning)" }}>{x.kolLabel}</td>
                    <td className="text-right px-2.5">
                      {isKetua && x.kol === "MACET" && x.kind === "ANGGOTA" && (
                        <button
                          disabled={busy}
                          onClick={() => {
                            const reason = prompt(`Hapus buku ${x.loanNumber} (${formatRupiah(x.remaining)})?\nPiutang dikeluarkan dari neraca dan dibebankan ke penyisihan. Hak tagih tetap ada.\n\nDasar keputusan (mis. nomor keputusan rapat pengurus, min. 10 karakter):`, "");
                            if (reason) act({ action: "writeOff", loanId: x.id, reason }, (r) => String(r.note ?? "Pinjaman dihapus buku."));
                          }}
                          className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                          style={{ color: "var(--error)" }}
                        >
                          Hapus buku
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {d && (
        <div className="card-box rounded-xl p-5 space-y-3 text-xs overflow-x-auto">
          <h3 className="font-semibold text-sm">Daftar Aset Tetap &amp; Penyusutan (garis lurus)</h3>
          {d.assets.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>Belum ada aset. Pembelian aset dicatat di Buku Kas → Kas Keluar → Pembelian Aset Tetap.</p>
          ) : (
            <table className="w-full">
              <thead className="surface-box">
                <tr><th className="py-2 px-2.5 text-left">Aset</th><th className="text-left px-2.5">Perolehan</th><th className="text-right px-2.5">Harga</th><th className="text-right px-2.5">Masa manfaat</th><th className="text-right px-2.5">Per bulan</th><th className="text-right px-2.5">Akum. penyusutan</th><th className="text-right px-2.5">Nilai buku</th>{isBendahara && <th className="text-right px-2.5">Aksi</th>}</tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {d.assets.map((a) => (
                  <tr key={a.id}>
                    <td className="py-1.5 px-2.5">{a.name}</td>
                    <td className="px-2.5">{formatDateId(a.acquiredAt)}</td>
                    <td className="text-right px-2.5 tabular-nums">{formatRupiah(a.cost)}</td>
                    <td className="text-right px-2.5">{a.usefulLifeMonths} bln</td>
                    <td className="text-right px-2.5 tabular-nums">{formatRupiah(a.monthly)}</td>
                    <td className="text-right px-2.5 tabular-nums">{formatRupiah(a.accumulated)}</td>
                    <td className="text-right px-2.5 tabular-nums font-semibold">{formatRupiah(a.bookValue)}</td>
                    {isBendahara && (
                      <td className="text-right px-2.5">
                        <button
                          disabled={busy}
                          onClick={() => {
                            const price = prompt(`Jual / lepas aset "${a.name}" (nilai buku ${formatRupiah(a.bookValue)}).\n\nHarga jual (Rp). Isi 0 bila dihapus karena rusak/hilang:`, "0");
                            if (price === null) return;
                            const n = Number(price.replace(/[^\d]/g, ""));
                            const note = prompt("Keterangan (mis. dijual kepada siapa, atau rusak/hilang & berita acaranya):", "");
                            if (!note) return;
                            act({ action: "disposeAsset", assetId: a.id, price: n, note }, (r) => {
                              const g = Number(r.gain);
                              return `Aset dilepas. ${g > 0 ? `Keuntungan ${formatRupiah(g)}` : g < 0 ? `Kerugian ${formatRupiah(-g)}` : "Tanpa laba/rugi"} dibandingkan nilai buku ${formatRupiah(Number(r.bookValue))}.`;
                            });
                          }}
                          className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                        >
                          Jual/Lepas
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {d && d.writtenOff.length > 0 && (
        <div className="card-box rounded-xl p-5 space-y-3 text-xs overflow-x-auto">
          <h3 className="font-semibold text-sm">Pinjaman Dihapus Buku &amp; Pemulihan</h3>
          <p style={{ color: "var(--muted)" }}>Hak tagih tetap ada. Bila peminjam membayar, catat di sini sebagai pendapatan pemulihan (akun 4105); piutang tidak dihidupkan kembali.</p>
          <table className="w-full">
            <thead className="surface-box">
              <tr><th className="py-2 px-2.5 text-left">Pinjaman</th><th className="text-left px-2.5">Peminjam</th><th className="text-left px-2.5">Dihapus</th><th className="text-right px-2.5">Dihapus buku</th><th className="text-right px-2.5">Sudah pulih</th><th className="text-right px-2.5">Sisa tagihan</th>{isBendahara && <th className="text-right px-2.5">Aksi</th>}</tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {d.writtenOff.map((w) => {
                const sisa = w.writtenOffAmount - w.recoveredAmount;
                return (
                  <tr key={w.id}>
                    <td className="py-1.5 px-2.5">{w.loanNumber} • {w.type === "CASH" ? "Pinjaman" : "Pembiayaan"}</td>
                    <td className="px-2.5">{w.member.memberNumber} — {w.member.fullName}</td>
                    <td className="px-2.5">{formatDateId(w.writtenOffAt)}</td>
                    <td className="text-right px-2.5 tabular-nums">{formatRupiah(w.writtenOffAmount)}</td>
                    <td className="text-right px-2.5 tabular-nums" style={{ color: "var(--success)" }}>{formatRupiah(w.recoveredAmount)}</td>
                    <td className="text-right px-2.5 tabular-nums font-semibold">{formatRupiah(sisa)}</td>
                    {isBendahara && (
                      <td className="text-right px-2.5">
                        {sisa > 0 ? (
                          <button
                            disabled={busy}
                            onClick={() => {
                              const amt = prompt(`Terima pembayaran atas ${w.loanNumber} (sisa tagihan ${formatRupiah(sisa)}).\n\nNominal diterima (Rp):`, String(sisa));
                              if (amt === null) return;
                              const amount = Number(amt.replace(/[^\d]/g, ""));
                              const tunai = confirm("Diterima TUNAI? (OK = tunai, Batal = transfer)");
                              const referenceNo = prompt(tunai ? "No. kuitansi (opsional):" : "No. bukti transfer (wajib):", "") ?? "";
                              act({ action: "recover", loanId: w.id, amount, method: tunai ? "TUNAI" : "TRANSFER", referenceNo }, (r) => `Pemulihan ${formatRupiah(amount)} dicatat. Sisa tagihan ${formatRupiah(Number(r.remaining))}.`);
                            }}
                            className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                          >
                            Terima Pemulihan
                          </button>
                        ) : (
                          <span style={{ color: "var(--success)" }}>Lunas dipulihkan</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {d && d.locks.length > 0 && (
        <div className="card-box rounded-xl p-5 text-xs space-y-1">
          <h3 className="font-semibold text-sm">Riwayat Kunci Periode</h3>
          {d.locks.map((l) => <div key={l.period}>{label(l.period)} — dikunci {formatDateId(l.lockedAt)}{l.note ? ` (${l.note})` : ""}</div>)}
        </div>
      )}
    </div>
  );
}
