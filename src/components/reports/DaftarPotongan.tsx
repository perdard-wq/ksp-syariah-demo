"use client";

import { Fragment, useEffect, useState } from "react";
import { formatRupiah } from "@/lib/format";
import KopSurat, { TandaTangan } from "../KopSurat";

interface Row {
  group: string;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  employmentType: string;
  positionName: string;
  wajib: number;
  sukarela: number;
  cicilanPribadi: number;
  cicilanBarang: number;
  adminBarang: number;
  total: number;
  actual: number | null;
  status: string | null;
}
interface Data {
  period: string;
  source: "PRATINJAU" | "DRAFT" | "POSTED";
  rows: Row[];
  totals: { wajib: number; sukarela: number; cicilanPribadi: number; cicilanBarang: number; adminBarang: number; total: number };
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const SOURCE_LABEL = {
  PRATINJAU: "Pratinjau — rekap payroll periode ini belum dibuat",
  DRAFT: "Draft rekap payroll (belum diposting)",
  POSTED: "Sudah diposting",
};

/** Daftar perhitungan potongan gaji seluruh pegawai per bulan (untuk bagian penggajian). */
export default function DaftarPotongan({ settings, defaultPeriod }: { settings: Record<string, string>; defaultPeriod: string }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setData(null);
    fetch(`/api/reports/deductions?period=${period}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(setData)
      .catch(() => {});
    return () => ctrl.abort();
  }, [period]);

  const [y, m] = period.split("-").map(Number);
  const label = `${MONTHS[m - 1] ?? ""} ${y}`;
  const th = "py-2 px-2 text-right whitespace-nowrap";
  const td = "py-1.5 px-2 text-right tabular-nums whitespace-nowrap";

  return (
    <div className="card-box rounded-xl p-5 space-y-4">
      <KopSurat settings={settings} title="Daftar Potongan Gaji Koperasi" subtitle={`Periode ${label}`} />
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 no-print" style={{ borderBottom: "1px solid var(--border)" }}>
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-sm">Daftar Potongan Gaji</h2>
          <input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} aria-label="Periode" className="px-2.5 py-1.5 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
        </div>
        <div className="flex gap-2">
          <a href={`/api/reports/deductions?period=${period}&format=xlsx`} className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
            Ekspor Excel (kirim ke penggajian)
          </a>
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            Cetak / PDF
          </button>
        </div>
      </div>

      {!data && <p className="text-xs" style={{ color: "var(--muted)" }}>Memuat…</p>}
      {data && (
        <>
          <div className="text-xs px-3 py-2 rounded-lg surface-box">
            <strong>Status:</strong> {SOURCE_LABEL[data.source]} • {data.rows.length} pegawai • Total potongan <strong>{formatRupiah(data.totals.total)}</strong>
            {data.source === "PRATINJAU" && (
              <span style={{ color: "var(--muted)" }}> — angka bisa berubah bila ada pencairan/pembayaran sebelum rekap dibuat.</span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-2 px-2">No</th>
                  <th className="py-2 px-2">NIP / Nama</th>
                  <th className="py-2 px-2">Unit / Jabatan</th>
                  <th className={th}>Simp. Wajib</th>
                  <th className={th}>Simp. Sukarela</th>
                  <th className={th}>Cicilan Pinjaman</th>
                  <th className={th}>Cicilan Pembiayaan</th>
                  <th className={th}>Jasa Pembiayaan</th>
                  <th className={th}>Total Potongan</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {data.rows.map((r, i) => (
                  <Fragment key={r.memberNumber}>
                  {(i === 0 || data.rows[i - 1].group !== r.group) && (
                    <tr className="surface-box">
                      <td colSpan={9} className="py-1.5 px-2 font-semibold">
                        {r.group} — {data.rows.filter((x) => x.group === r.group).length} pegawai • subtotal{" "}
                        {formatRupiah(data.rows.filter((x) => x.group === r.group).reduce((s, x) => s + x.total, 0))}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-1.5 px-2">{i + 1}</td>
                    <td className="py-1.5 px-2">
                      <div className="font-medium">{r.fullName}</div>
                      <div style={{ color: "var(--muted)" }}>{r.employeeId} • {r.memberNumber}</div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div>{r.department}</div>
                      <div style={{ color: "var(--muted)" }}>{r.positionName}{r.employmentType === "OUTSOURCING" ? " (OS)" : ""}</div>
                    </td>
                    <td className={td}>{formatRupiah(r.wajib)}</td>
                    <td className={td}>{formatRupiah(r.sukarela)}</td>
                    <td className={td}>{r.cicilanPribadi ? formatRupiah(r.cicilanPribadi) : "-"}</td>
                    <td className={td}>{r.cicilanBarang ? formatRupiah(r.cicilanBarang) : "-"}</td>
                    <td className={td}>{r.adminBarang ? formatRupiah(r.adminBarang) : "-"}</td>
                    <td className={`${td} font-bold`}>
                      {formatRupiah(r.total)}
                      {r.actual !== null && r.actual !== r.total && (
                        <div className="text-[10px] font-normal" style={{ color: "var(--warning)" }}>aktual {formatRupiah(r.actual)} ({r.status})</div>
                      )}
                    </td>
                  </tr>
                  </Fragment>
                ))}
                <tr className="font-bold surface-box">
                  <td className="py-2 px-2" colSpan={3}>TOTAL</td>
                  <td className={td}>{formatRupiah(data.totals.wajib)}</td>
                  <td className={td}>{formatRupiah(data.totals.sukarela)}</td>
                  <td className={td}>{formatRupiah(data.totals.cicilanPribadi)}</td>
                  <td className={td}>{formatRupiah(data.totals.cicilanBarang)}</td>
                  <td className={td}>{formatRupiah(data.totals.adminBarang)}</td>
                  <td className={td}>{formatRupiah(data.totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <TandaTangan leftRole="Bendahara" rightRole="Mengetahui, Ketua" />
        </>
      )}
    </div>
  );
}
