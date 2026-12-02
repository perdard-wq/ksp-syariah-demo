"use client";

import { useEffect, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import type { AppRole } from "@/lib/roles";

interface Decision { id: string; decidedByRole: string; decidedByName: string; decisionNo: string; decisionDate: string; note: string | null; isActive: boolean; createdAt: string }
interface Row {
  type: string;
  label: string;
  due: string;
  status: "DISAMPAIKAN" | "DISAMPAIKAN_TERLAMBAT" | "TERLAMBAT" | "SIAP_DISAMPAIKAN" | "PERIODE_BERJALAN";
  submission: { submittedAt: string; receiptNo: string | null; channel: string; note: string | null } | null;
}
interface Status { year: number; kuk: number; nomorIndukKoperasi: string; decision: Decision | null; history: Decision[]; schedule: Row[]; deciders: Record<string, string> }
interface Preview {
  periode: { label: string; tahun: number; dari: string; sampai: string; batasPenyampaian: string | null };
  kelembagaan: { jumlahAnggota: number; anggotaAktif: number; jumlahPengurus: number; jumlahPengawas: number; ratTerakhir: { nomor: string | null; tanggal: string } | null };
  keuangan: { totalAset: number; totalLiabilitas: number; totalEkuitas: number; volumeUsaha: number; pendapatan: number; beban: number; shu: number };
  kelengkapan: Array<{ item: string; ok: boolean }>;
  siapDisampaikan: boolean;
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)" };
const btn = (primary = true) => (primary ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : { backgroundColor: "var(--surface)", border: "1px solid var(--border)" });
const STATUS: Record<Row["status"], { l: string; c: string }> = {
  DISAMPAIKAN: { l: "Sudah disampaikan", c: "success" },
  DISAMPAIKAN_TERLAMBAT: { l: "Disampaikan (terlambat)", c: "warning" },
  TERLAMBAT: { l: "Terlambat — belum disampaikan", c: "error" },
  SIAP_DISAMPAIKAN: { l: "Siap disampaikan", c: "info" },
  PERIODE_BERJALAN: { l: "Periode berjalan", c: "muted" },
};
const today = () => new Date().toISOString().slice(0, 10);

/** Pelaporan ODS Mandiri: keputusan pelaporan, jadwal & status, paket siap unggah (Excel/JSON), dan bukti penyampaian. */
export default function OdsTab({ userRoles }: { userRoles: AppRole[] }) {
  const has = (r: string) => userRoles.includes(r as AppRole) || userRoles.includes("ADMIN");
  const canDecide = has("KETUA") || has("SEKRETARIS") || has("PENGAWAS");
  const canSubmit = has("KETUA") || has("BENDAHARA") || has("SEKRETARIS");
  const isKetua = has("KETUA");

  const [year, setYear] = useState(new Date().getFullYear());
  const [st, setSt] = useState<Status | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ type: string; data: Preview } | null>(null);

  const [showDecide, setShowDecide] = useState(false);
  const [dRole, setDRole] = useState("KEPALA_UNIT_KERJA");
  const [dName, setDName] = useState("");
  const [dNo, setDNo] = useState("");
  const [dDate, setDDate] = useState(today());
  const [dNote, setDNote] = useState("");

  const [subFor, setSubFor] = useState<string | null>(null);
  const [sDate, setSDate] = useState(today());
  const [sChannel, setSChannel] = useState<"ODS_MANDIRI" | "MANUAL">("ODS_MANDIRI");
  const [sReceipt, setSReceipt] = useState("");
  const [sNote, setSNote] = useState("");

  async function load() {
    const r = await fetch(`/api/ods?year=${year}`);
    if (r.ok) setSt(await r.json());
  }
  useEffect(() => {
    load();
    setPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  async function post(body: Record<string, unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/ods", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) {
        setMsg({ type: "err", text: j.error || "Gagal" });
        return false;
      }
      setMsg({ type: "ok", text: ok });
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function openPreview(type: string) {
    setMsg(null);
    const r = await fetch(`/api/ods?package=${type}&year=${year}`);
    const j = await r.json();
    if (!r.ok) setMsg({ type: "err", text: j.error || "Gagal menyiapkan paket" });
    else setPreview({ type, data: j });
  }

  const dec = st?.decision;

  return (
    <div className="space-y-4 text-xs">
      <div className="card-box rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-semibold text-sm">Pelaporan ODS Mandiri (Kemenkop)</h2>
            <p style={{ color: "var(--muted)" }}>
              Permenkop UKM 2/2024 Pasal 10: laporan keuangan koperasi disampaikan lewat sistem elektronik (ODS Mandiri, akses dengan Nomor Induk Koperasi). Menu ini menyiapkan
              <strong> paket data siap unggah</strong> per periode, lalu mencatat tanda terimanya. Kemenkop belum membuka API, jadi pengunggahan tetap dilakukan petugas di portal ODS.
            </p>
          </div>
          <label className="flex items-center gap-2">
            Tahun
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 px-2.5 py-1.5 rounded-lg" style={inputStyle} />
          </label>
        </div>
        {msg && (
          <div className="px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
            {msg.text}
          </div>
        )}

        {/* Keputusan */}
        <div className="surface-box rounded-lg p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold">Keputusan memenuhi kewajiban pelaporan</div>
            <div className="flex gap-2">
              {canDecide && (
                <button onClick={() => setShowDecide((v) => !v)} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={btn(!dec)}>
                  {dec ? "Ganti Keputusan" : "+ Catat Keputusan"}
                </button>
              )}
              {isKetua && dec && (
                <button
                  disabled={busy}
                  onClick={() => {
                    const reason = prompt("Hentikan keputusan pelaporan ODS? Alasan (min. 10 karakter):");
                    if (reason) post({ action: "stop", reason }, "Keputusan pelaporan dihentikan.");
                  }}
                  className="px-3 py-1.5 rounded-lg font-medium cursor-pointer"
                  style={{ ...btn(false), color: "var(--error)" }}
                >
                  Hentikan
                </button>
              )}
            </div>
          </div>
          {dec ? (
            <div>
              <span style={{ color: "var(--success)" }}>Aktif</span> — diputuskan <strong>{st?.deciders[dec.decidedByRole] ?? dec.decidedByRole}</strong> ({dec.decidedByName}), No. {dec.decisionNo} tanggal {formatDateId(dec.decisionDate)}
              {dec.note ? ` • ${dec.note}` : ""}
            </div>
          ) : (
            <div style={{ color: "var(--warning)" }}>Belum ada keputusan. Penyampaian laporan baru bisa dicatat setelah Kepala Unit Kerja, Pengawas, atau Ketua Koperasi memutuskan.</div>
          )}
          <div style={{ color: st?.nomorIndukKoperasi ? "var(--muted)" : "var(--warning)" }}>
            Nomor Induk Koperasi: {st?.nomorIndukKoperasi || "belum diisi (Pengaturan → Umum)"} • KUK {st?.kuk ?? "-"} → {st && st.kuk >= 3 ? "laporan triwulanan, semesteran & tahunan" : "laporan semesteran & tahunan"}
          </div>
          {showDecide && canDecide && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              <label className="space-y-1">
                <span>Diputuskan oleh</span>
                <select value={dRole} onChange={(e) => setDRole(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle}>
                  {Object.entries(st?.deciders ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span>Nama pejabat</span>
                <input value={dName} onChange={(e) => setDName(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>No. surat/notulen keputusan</span>
                <input value={dNo} onChange={(e) => setDNo(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>Tanggal keputusan</span>
                <input type="date" value={dDate} onChange={(e) => setDDate(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span>Catatan (opsional)</span>
                <input value={dNote} onChange={(e) => setDNote(e.target.value)} placeholder="mis. pelaporan mulai tahun buku 2026" className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <div>
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (await post({ action: "decide", decidedByRole: dRole, decidedByName: dName, decisionNo: dNo, decisionDate: dDate, note: dNote || undefined }, "Keputusan pelaporan ODS dicatat.")) setShowDecide(false);
                  }}
                  className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                  style={btn()}
                >
                  Simpan Keputusan
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Jadwal & status */}
      <div className="card-box rounded-xl p-5 space-y-3">
        <div className="font-semibold text-sm">Jadwal & status penyampaian {year}</div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr style={{ color: "var(--muted)", borderBottom: "1px solid var(--border)" }}>
                <th className="py-2 pr-2 text-left">Laporan</th>
                <th className="py-2 pr-2 text-left">Batas</th>
                <th className="py-2 pr-2 text-left">Status</th>
                <th className="py-2 pr-2 text-left">Bukti</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {st?.schedule.map((s) => (
                <tr key={s.type} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td className="py-2 pr-2">{s.label}</td>
                  <td className="py-2 pr-2">{formatDateId(s.due)}</td>
                  <td className="py-2 pr-2" style={{ color: `var(--${STATUS[s.status].c})` }}>{STATUS[s.status].l}</td>
                  <td className="py-2 pr-2">
                    {s.submission
                      ? `${formatDateId(s.submission.submittedAt)} • ${s.submission.channel === "MANUAL" ? "Manual" : "ODS"}${s.submission.receiptNo ? ` • ${s.submission.receiptNo}` : ""}`
                      : "-"}
                  </td>
                  <td className="py-2 text-right space-x-1 whitespace-nowrap">
                    {s.status !== "PERIODE_BERJALAN" && (
                      <>
                        <button onClick={() => openPreview(s.type)} className="px-2 py-1 rounded-md cursor-pointer" style={btn(false)}>Periksa</button>
                        <a href={`/api/ods?package=${s.type}&year=${year}&format=xlsx`} className="px-2 py-1 rounded-md inline-block" style={btn(false)}>Excel</a>
                        <a href={`/api/ods?package=${s.type}&year=${year}&format=json`} className="px-2 py-1 rounded-md inline-block" style={btn(false)}>JSON</a>
                        {canSubmit && dec && (
                          <button onClick={() => { setSubFor(s.type); setSReceipt(s.submission?.receiptNo ?? ""); }} className="px-2 py-1 rounded-md cursor-pointer" style={btn()}>
                            {s.submission ? "Ubah Bukti" : "Catat Penyampaian"}
                          </button>
                        )}
                        {isKetua && s.submission && (
                          <button
                            onClick={() => {
                              const reason = prompt("Hapus catatan penyampaian ini? Alasan (min. 10 karakter):");
                              if (reason) post({ action: "deleteSubmission", type: s.type, year, reason }, "Catatan penyampaian dihapus.");
                            }}
                            className="px-2 py-1 rounded-md cursor-pointer"
                            style={{ ...btn(false), color: "var(--error)" }}
                          >
                            Hapus
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {subFor && (
          <div className="surface-box rounded-lg p-3 space-y-3">
            <div className="font-semibold">Catat penyampaian — {st?.schedule.find((s) => s.type === subFor)?.label} {year}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span>Cara</span>
                <select value={sChannel} onChange={(e) => setSChannel(e.target.value as "ODS_MANDIRI" | "MANUAL")} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle}>
                  <option value="ODS_MANDIRI">Diunggah ke ODS Mandiri</option>
                  <option value="MANUAL">Manual (pengecualian Ps 10)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span>Tanggal disampaikan</span>
                <input type="date" value={sDate} onChange={(e) => setSDate(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>{sChannel === "ODS_MANDIRI" ? "No./kode tanda terima ODS" : "No. surat pengantar (opsional)"}</span>
                <input value={sReceipt} onChange={(e) => setSReceipt(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>{sChannel === "MANUAL" ? "Alasan pengecualian (wajib)" : "Catatan (opsional)"}</span>
                <input value={sNote} onChange={(e) => setSNote(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
            </div>
            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={async () => {
                  if (await post({ action: "submit", type: subFor, year, submittedAt: sDate, channel: sChannel, receiptNo: sReceipt || undefined, note: sNote || undefined }, "Penyampaian laporan dicatat.")) {
                    setSubFor(null);
                    setSNote("");
                  }
                }}
                className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                style={btn()}
              >
                Simpan
              </button>
              <button onClick={() => setSubFor(null)} className="px-3 py-1.5 rounded-lg cursor-pointer" style={btn(false)}>Batal</button>
            </div>
          </div>
        )}
      </div>

      {/* Pratinjau paket */}
      {preview && (
        <div className="card-box rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-sm">
              Paket {preview.data.periode.label} {preview.data.periode.tahun} ({formatDateId(preview.data.periode.dari)} – {formatDateId(preview.data.periode.sampai)})
            </div>
            <span className="px-2 py-1 rounded-md font-semibold" style={{ color: `var(--${preview.data.siapDisampaikan ? "success" : "warning"})`, backgroundColor: "var(--surface)" }}>
              {preview.data.siapDisampaikan ? "Siap diunggah" : "Belum lengkap"}
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["Total aset", formatRupiah(preview.data.keuangan.totalAset)],
              ["Modal sendiri / luar", `${formatRupiah(preview.data.keuangan.totalEkuitas)} / ${formatRupiah(preview.data.keuangan.totalLiabilitas)}`],
              ["Volume usaha", formatRupiah(preview.data.keuangan.volumeUsaha)],
              ["SHU periode", formatRupiah(preview.data.keuangan.shu)],
              ["Anggota (aktif)", `${preview.data.kelembagaan.jumlahAnggota} (${preview.data.kelembagaan.anggotaAktif})`],
              ["Pengurus / pengawas", `${preview.data.kelembagaan.jumlahPengurus} / ${preview.data.kelembagaan.jumlahPengawas}`],
              ["RAT terakhir", preview.data.kelembagaan.ratTerakhir ? `${preview.data.kelembagaan.ratTerakhir.nomor ?? "-"} (${formatDateId(preview.data.kelembagaan.ratTerakhir.tanggal)})` : "-"],
              ["Pendapatan / beban", `${formatRupiah(preview.data.keuangan.pendapatan)} / ${formatRupiah(preview.data.keuangan.beban)}`],
            ].map(([l, v]) => (
              <div key={l} className="surface-box rounded-lg p-3">
                <div style={{ color: "var(--muted)" }}>{l}</div>
                <div className="font-semibold">{v}</div>
              </div>
            ))}
          </div>
          <div>
            <div className="font-semibold mb-1">Daftar kelengkapan sebelum diunggah</div>
            <ul className="space-y-1">
              {preview.data.kelengkapan.map((k) => (
                <li key={k.item} style={{ color: `var(--${k.ok ? "success" : "warning"})` }}>{k.ok ? "✓" : "✗"} {k.item}</li>
              ))}
            </ul>
          </div>
          <p style={{ color: "var(--muted)" }}>
            Excel berisi sheet Identitas, Kelembagaan, Ringkasan Keuangan, 6 laporan keuangan lengkap, dan Kelengkapan. JSON (skema ksp-syariah/ods-paket@1) disiapkan untuk integrasi
            otomatis bila Kemenkop membuka API.
          </p>
        </div>
      )}

      {st && st.history.length > 1 && (
        <div className="card-box rounded-xl p-5 space-y-2">
          <div className="font-semibold text-sm">Riwayat keputusan</div>
          {st.history.map((h) => (
            <div key={h.id} style={{ color: h.isActive ? "var(--text)" : "var(--muted)" }}>
              {formatDateId(h.decisionDate)} — {st.deciders[h.decidedByRole] ?? h.decidedByRole} ({h.decidedByName}), No. {h.decisionNo} {h.isActive ? "• aktif" : "• tidak aktif"}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
