"use client";

import { useEffect, useMemo, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import type { AppRole } from "@/lib/roles";
import CashAccountSelect from "./CashAccountSelect";

interface ArrearItem {
  id: string;
  memberRef: string;
  fullName: string;
  amount: number;
  status: "BELUM" | "DIBAYAR" | "DIALIHKAN";
  isExMember: boolean;
  linked: boolean;
  paidAt: string | null;
  paidMethod: string | null;
  paidRef: string | null;
  transferredTo: string | null;
}
interface Batch {
  id: string;
  year: number;
  ratDecisionNo: string;
  ratDecisionDate: string;
  basisType: "RAT" | "BERITA_ACARA";
  approvalStatus: "MENUNGGU_PENGAWAS" | "DISETUJUI";
  supervisorApprovedAt: string | null;
  supervisorNote: string | null;
  hasDocument: boolean;
  documentName: string | null;
  sourceAccount: string;
  claimDeadline: string | null;
  total: number;
  paid: number;
  transferred: number;
  outstanding: number;
  items: ArrearItem[];
}
interface ImportRow { memberRef: string; fullName: string; amount: number }

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)" };
const btn = (primary = true) => (primary ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : { backgroundColor: "var(--surface)", border: "1px solid var(--border)" });
const STATUS: Record<string, { l: string; c: string }> = {
  BELUM: { l: "Belum diambil", c: "warning" },
  DIBAYAR: { l: "Dibayar", c: "success" },
  DIALIHKAN: { l: "Dialihkan", c: "muted" },
};

/** Ambil nilai kolom berdasarkan beberapa kemungkinan judul (tidak peka huruf besar/kecil). */
function pick(row: Record<string, unknown>, names: string[]) {
  const key = Object.keys(row).find((k) => names.includes(k.trim().toLowerCase()));
  return key ? row[key] : "";
}
function toAmount(v: unknown) {
  if (typeof v === "number") return Math.round(v);
  const n = Number(String(v).replace(/[^\d-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/**
 * SHU Tertunda — SHU tahun buku lama (sebelum aplikasi) hasil penetapan RAT, termasuk anggota yang sudah keluar/pensiun.
 * Dicatat per orang sebagai Utang SHU, dibayar bertahap, dan yang tidak diambil dapat dialihkan atas keputusan RAT.
 */
export default function ShuTertundaTab({ userRoles }: { userRoles: AppRole[] }) {
  const isKetua = userRoles.includes("KETUA") || userRoles.includes("ADMIN");
  const isBendahara = userRoles.includes("BENDAHARA") || userRoles.includes("ADMIN");
  const isPengawas = userRoles.includes("PENGAWAS");
  const canUpload = isKetua || isBendahara || userRoles.includes("SEKRETARIS");
  const canImport = isKetua || isBendahara;

  const [batches, setBatches] = useState<Batch[]>([]);
  const [sources, setSources] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // form impor
  const [showImport, setShowImport] = useState(false);
  const [fYear, setFYear] = useState(new Date().getFullYear() - 1);
  const [fRatNo, setFRatNo] = useState("");
  const [fRatDate, setFRatDate] = useState("");
  const [fSource, setFSource] = useState("3301");
  const [fDeadline, setFDeadline] = useState("");
  const [fBasis, setFBasis] = useState<"RAT" | "BERITA_ACARA">("RAT");
  const [fDoc, setFDoc] = useState<File | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState("");

  // pembayaran
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [payMethod, setPayMethod] = useState<"KAS" | "SUKARELA">("KAS");
  const [payRef, setPayRef] = useState("");
  const [payAcc, setPayAcc] = useState("");
  const [filter, setFilter] = useState("");

  async function load() {
    const r = await fetch("/api/reports/shu-arrears");
    if (!r.ok) return;
    const j = await r.json();
    setBatches(j.batches);
    setSources(j.sources);
    setTargets(j.targets);
    setSel((s) => (s && j.batches.some((b: Batch) => b.year === s) ? s : j.batches[0]?.year ?? null));
  }
  useEffect(() => {
    load();
  }, []);

  const batch = batches.find((b) => b.year === sel) ?? null;
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (batch?.items ?? []).filter((i) => !q || i.fullName.toLowerCase().includes(q) || i.memberRef.toLowerCase().includes(q));
  }, [batch, filter]);
  const checkedItems = (batch?.items ?? []).filter((i) => checked.has(i.id));
  const checkedTotal = checkedItems.reduce((s, i) => s + i.amount, 0);
  const allTotals = batches.reduce((a, b) => ({ total: a.total + b.total, paid: a.paid + b.paid, transferred: a.transferred + b.transferred, outstanding: a.outstanding + b.outstanding }), { total: 0, paid: 0, transferred: 0, outstanding: 0 });

  async function post(body: Record<string, unknown>, ok: (r: Record<string, unknown>) => string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/reports/shu-arrears", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) {
        setMsg({ type: "err", text: j.error || "Gagal" });
        return false;
      }
      setBatches(j.batches);
      setMsg({ type: "ok", text: ok(j.result) });
      setChecked(new Set());
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function uploadDoc(year: number, file: File) {
    const fd = new FormData();
    fd.append("year", String(year));
    fd.append("file", file);
    const r = await fetch("/api/reports/shu-arrears/document", { method: "POST", body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg({ type: "err", text: `Data tersimpan, tetapi dokumen gagal diunggah: ${j.error || "Gagal"}` });
      return false;
    }
    await load();
    return true;
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = wb.Sheets["SHU_Tertunda"] ?? wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const parsed = raw
        .map((r) => ({
          memberRef: String(pick(r, ["no anggota/nip", "no anggota", "nip", "no. anggota"])).trim(),
          fullName: String(pick(r, ["nama", "nama anggota"])).trim(),
          amount: toAmount(pick(r, ["shu", "nominal", "jumlah", "shu anggota"])),
        }))
        .filter((r) => r.memberRef && !r.memberRef.startsWith("(") && r.amount > 0);
      if (!parsed.length) {
        setMsg({ type: "err", text: "Tidak ada baris terbaca. Pastikan kolom: No Anggota/NIP, Nama, SHU (gunakan template)." });
        return;
      }
      setRows(parsed);
      setFileName(file.name);
    } catch {
      setMsg({ type: "err", text: "File Excel tidak dapat dibaca." });
    }
  }

  async function submitImport() {
    if (!rows.length || !fRatNo.trim() || !fRatDate) {
      setMsg({ type: "err", text: "Lengkapi tahun buku, No. & tanggal keputusan/berita acara, dan file daftar SHU." });
      return;
    }
    if (fBasis === "BERITA_ACARA" && !fDoc) {
      setMsg({ type: "err", text: "Lampirkan PDF notulen/berita acara yang akan diperiksa Pengawas." });
      return;
    }
    const total = rows.reduce((s, r) => s + r.amount, 0);
    if (!confirm(`Catat SHU tertunda tahun buku ${fYear}: ${rows.length} orang, total ${formatRupiah(total)}.\nAkun asal: ${sources[fSource]}.${fBasis === "BERITA_ACARA" ? "\nDasar berita acara: menunggu persetujuan Pengawas sebelum dibukukan." : ""}\n\nLanjutkan?`)) return;
    const ok = await post(
      { action: "import", year: fYear, ratDecisionNo: fRatNo, ratDecisionDate: fRatDate, sourceAccount: fSource, basisType: fBasis, claimDeadline: fDeadline || null, items: rows },
      (r) => `SHU tertunda ${r.year} tercatat: ${r.rows} orang (${r.matched} cocok dengan data anggota, ${r.exMembers} eks-anggota), total ${formatRupiah(Number(r.total))}${r.journal ? ` • jurnal ${r.journal}` : ""}${r.awaitingSupervisor ? " • menunggu persetujuan Pengawas" : ""}.`
    );
    if (ok && fDoc) await uploadDoc(fYear, fDoc);
    if (ok) {
      setFDoc(null);
      setShowImport(false);
      setRows([]);
      setFileName("");
      setSel(fYear);
    }
  }

  async function pay() {
    if (!checkedItems.length) return;
    if (payMethod === "KAS" && !payRef.trim()) {
      setMsg({ type: "err", text: "Isi No. bukti transfer/kuitansi." });
      return;
    }
    if (!confirm(`Bayar SHU tertunda ke ${checkedItems.length} orang, total ${formatRupiah(checkedTotal)} (${payMethod === "KAS" ? "tunai/transfer" : "ke Simpanan Sukarela"})?`)) return;
    await post({ action: "pay", ids: checkedItems.map((i) => i.id), method: payMethod, referenceNo: payRef || undefined, cashAccountCode: payAcc || undefined }, (r) => `Pembayaran ${r.count} orang sebesar ${formatRupiah(Number(r.total))} tercatat (jurnal ${r.journal}).`);
    setPayRef("");
  }

  async function transfer() {
    if (!batch) return;
    const target = prompt(`Alihkan SHU ${batch.year} yang belum diambil (${formatRupiah(batch.outstanding)}) ke:\n2103 = ${targets["2103"]}\n3202 = ${targets["3202"]}\n\nKetik kode akun:`, "2103");
    if (!target) return;
    if (!(target in targets)) {
      setMsg({ type: "err", text: "Kode tujuan harus 2103 atau 3202." });
      return;
    }
    const decisionNo = prompt("No. keputusan RAT / berita acara yang disetujui Pengawas, yang memutuskan pengalihan:");
    if (!decisionNo) return;
    await post({ action: "transfer", year: batch.year, target, decisionNo }, (r) => `${r.count} orang (${formatRupiah(Number(r.total))}) dialihkan ke ${targets[target]} (jurnal ${r.journal}).`);
  }

  async function approve() {
    if (!batch) return;
    const note = prompt(`Setujui berita acara No. ${batch.ratDecisionNo} untuk SHU tertunda ${batch.year} (${formatRupiah(batch.total)}, ${batch.items.length} orang)?\nSetelah disetujui, utang SHU dibukukan dan pembayaran bisa dilakukan.\n\nCatatan Pengawas (opsional):`, "");
    if (note === null) return;
    await post({ action: "approve", year: batch.year, note: note || undefined }, (r) => `Berita acara SHU ${r.year} disetujui Pengawas${r.journal ? ` • jurnal ${r.journal}` : ""}.`);
  }
  async function reject() {
    if (!batch) return;
    const reason = prompt(`Tolak berita acara SHU tertunda ${batch.year}? Pencatatan akan dihapus.\nAlasan (min. 10 karakter):`);
    if (!reason) return;
    await post({ action: "reject", year: batch.year, reason }, (r) => `Berita acara SHU ${r.year} ditolak Pengawas; pencatatan dihapus.`);
  }

  async function cancel() {
    if (!batch) return;
    const reason = prompt(`Batalkan pencatatan SHU tertunda ${batch.year}? Jurnalnya akan dibalik.\nAlasan (min. 10 karakter):`);
    if (!reason) return;
    await post({ action: "cancel", year: batch.year, reason }, (r) => `Pencatatan SHU tertunda ${r.year} dibatalkan${r.reversed ? ` (jurnal ${r.reversed} dibalik)` : ""}.`);
  }

  const toggle = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const openVisible = visible.filter((i) => i.status === "BELUM");
  const deadlinePassed = !!batch?.claimDeadline && new Date(batch.claimDeadline) <= new Date();

  return (
    <div className="space-y-4 text-xs">
      <div className="card-box rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <h2 className="font-semibold text-sm">SHU Tertunda (Tahun Buku Lalu)</h2>
            <p style={{ color: "var(--muted)" }}>
              Untuk SHU tahun-tahun sebelum aplikasi dipakai yang belum dibagikan. SHU adalah hak per tahun buku (UU 25/1992 Ps 45), jadi anggota yang sudah keluar/pensiun tetap
              berhak atas SHU tahun ketika ia masih anggota, kecuali AD/ART mengatur lain. Aplikasi mencatat <strong>hasil penetapan RAT per orang</strong> sebagai Utang SHU, lalu
              melacak pembayaran dan sisa yang belum diambil.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/api/reports/shu-arrears?format=template" className="px-3 py-1.5 rounded-lg font-medium" style={btn(false)}>Unduh Template</a>
            {batches.length > 0 && <a href="/api/reports/shu-arrears?format=xlsx" className="px-3 py-1.5 rounded-lg font-medium" style={btn(false)}>Ekspor Rekap (Excel)</a>}
            {canImport && (
              <button onClick={() => setShowImport((v) => !v)} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer" style={btn()}>
                {showImport ? "Tutup Form" : "+ Catat SHU Tertunda"}
              </button>
            )}
          </div>
        </div>

        {msg && (
          <div className="px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
            {msg.text}
          </div>
        )}

        {showImport && (
          <div className="surface-box rounded-lg p-4 space-y-3">
            <div className="font-semibold">Catat dari daftar hasil RAT (satu tahun buku per impor)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span>Tahun buku</span>
                <input type="number" value={fYear} onChange={(e) => setFYear(Number(e.target.value))} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>Dasar penetapan</span>
                <select value={fBasis} onChange={(e) => setFBasis(e.target.value as "RAT" | "BERITA_ACARA")} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle}>
                  <option value="RAT">Keputusan RAT</option>
                  <option value="BERITA_ACARA">Notulen/Berita Acara, disetujui Pengawas</option>
                </select>
              </label>
              <label className="space-y-1">
                <span>{fBasis === "RAT" ? "No. keputusan RAT" : "No. notulen/berita acara"}</span>
                <input value={fRatNo} onChange={(e) => setFRatNo(e.target.value)} placeholder={fBasis === "RAT" ? "mis. 03/RAT/KSP/2027" : "mis. BA-02/PENGURUS/2026"} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1">
                <span>{fBasis === "RAT" ? "Tanggal keputusan RAT" : "Tanggal berita acara"}</span>
                <input type="date" value={fRatDate} onChange={(e) => setFRatDate(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span>Saldo SHU lama saat ini tercatat di akun</span>
                <select value={fSource} onChange={(e) => setFSource(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle}>
                  {Object.entries(sources).map(([k, v]) => (
                    <option key={k} value={k}>{k} — {v}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span>Batas waktu pengambilan (opsional)</span>
                <input type="date" value={fDeadline} onChange={(e) => setFDeadline(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={btn(false)}>
                Pilih file Excel
                <input type="file" accept=".xlsx" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              {fileName && <span>{fileName}: <strong>{rows.length}</strong> orang, total <strong>{formatRupiah(rows.reduce((s, r) => s + r.amount, 0))}</strong></span>}
            </div>
            <label className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={btn(false)}>
                {fBasis === "RAT" ? "Lampiran PDF keputusan RAT (opsional)" : "Lampiran PDF notulen/berita acara (wajib)"}
              </span>
              <input type="file" accept="application/pdf" className="hidden" onChange={(e) => setFDoc(e.target.files?.[0] ?? null)} />
              {fDoc && <span>{fDoc.name}</span>}
            </label>
            {fBasis === "BERITA_ACARA" && (
              <p className="px-3 py-2 rounded-lg" style={{ backgroundColor: "color-mix(in srgb, var(--warning) 12%, transparent)" }}>
                Dasar berita acara tidak langsung dibukukan: Pengawas memeriksa dan menyetujui dulu di menu ini. Pembagian SHU tetap wewenang Rapat Anggota (UU 25/1992 Ps 23),
                jadi berita acara ini sebaiknya dimintakan pengesahan pada RAT berikutnya.
              </p>
            )}
            <p style={{ color: "var(--muted)" }}>
              No. anggota/NIP yang tidak ditemukan di aplikasi dicatat sebagai <em>eks-anggota</em> (tanpa akun login). Jurnal: Dr akun asal / Cr Utang SHU (2104) per orang, tanggal = tanggal keputusan RAT, atau tanggal persetujuan Pengawas untuk berita acara.
            </p>
            <button disabled={busy || !rows.length} onClick={submitImport} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={btn()}>
              Simpan &amp; Bukukan
            </button>
          </div>
        )}

        {batches.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ["Total SHU tertunda", allTotals.total, "text"],
              ["Sudah dibayar", allTotals.paid, "success"],
              ["Belum diambil", allTotals.outstanding, "warning"],
              ["Dialihkan (keputusan RAT)", allTotals.transferred, "muted"],
            ].map(([l, v, c]) => (
              <div key={String(l)} className="surface-box rounded-lg p-3">
                <div style={{ color: "var(--muted)" }}>{l}</div>
                <div className="text-base font-semibold" style={{ color: `var(--${c})` }}>{formatRupiah(Number(v))}</div>
              </div>
            ))}
          </div>
        )}
        {!batches.length && !showImport && <p style={{ color: "var(--muted)" }}>Belum ada SHU tertunda yang dicatat.</p>}
      </div>

      {batches.length > 0 && (
        <div className="card-box rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {batches.map((b) => (
              <button key={b.year} onClick={() => { setSel(b.year); setChecked(new Set()); }} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={b.year === sel ? btn() : btn(false)}>
                Tahun buku {b.year}
              </button>
            ))}
          </div>

          {batch && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div>
                    {batch.basisType === "RAT" ? "Keputusan RAT" : "Berita acara"} No. <strong>{batch.ratDecisionNo}</strong> tanggal {formatDateId(batch.ratDecisionDate)} • akun asal {batch.sourceAccount}
                    {batch.hasDocument && (
                      <> • <a href={`/api/reports/shu-arrears/document?year=${batch.year}`} target="_blank" rel="noreferrer" className="underline">lihat dokumen</a></>
                    )}
                  </div>
                  {batch.basisType === "BERITA_ACARA" && (
                    <div style={{ color: `var(--${batch.approvalStatus === "DISETUJUI" ? "success" : "warning"})` }}>
                      {batch.approvalStatus === "DISETUJUI"
                        ? `Disetujui Pengawas ${batch.supervisorApprovedAt ? formatDateId(batch.supervisorApprovedAt) : ""}${batch.supervisorNote ? ` — "${batch.supervisorNote}"` : ""}`
                        : "Menunggu persetujuan Pengawas — belum dibukukan, belum dapat dibayarkan"}
                    </div>
                  )}
                  <div>
                    Total {formatRupiah(batch.total)} • dibayar {formatRupiah(batch.paid)} • <span style={{ color: "var(--warning)" }}>belum diambil {formatRupiah(batch.outstanding)}</span>
                    {batch.transferred > 0 && <> • dialihkan {formatRupiah(batch.transferred)}</>}
                  </div>
                  <div style={{ color: "var(--muted)" }}>Batas pengambilan: {batch.claimDeadline ? `${formatDateId(batch.claimDeadline)}${deadlinePassed ? " (sudah lewat)" : ""}` : "belum ditetapkan"}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {isPengawas && batch.approvalStatus === "MENUNGGU_PENGAWAS" && (
                    <>
                      <button disabled={busy} onClick={approve} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={btn()}>
                        Setujui Berita Acara
                      </button>
                      <button disabled={busy} onClick={reject} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50" style={{ ...btn(false), color: "var(--error)" }}>
                        Tolak
                      </button>
                    </>
                  )}
                  {canUpload && !(batch.basisType === "BERITA_ACARA" && batch.approvalStatus === "DISETUJUI" && batch.hasDocument) && (
                    <label className="px-3 py-1.5 rounded-lg font-medium cursor-pointer" style={btn(false)}>
                      {batch.hasDocument ? "Ganti Dokumen" : "Unggah Dokumen"}
                      <input type="file" accept="application/pdf" className="hidden" onChange={async (e) => { const fl = e.target.files?.[0]; if (fl && (await uploadDoc(batch.year, fl))) setMsg({ type: "ok", text: "Dokumen tersimpan." }); }} />
                    </label>
                  )}
                  {isKetua && batch.approvalStatus === "DISETUJUI" && deadlinePassed && batch.outstanding > 0 && (
                    <button disabled={busy} onClick={transfer} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50" style={btn(false)}>
                      Alihkan yang Tidak Diambil
                    </button>
                  )}
                  {isKetua && batch.paid === 0 && batch.transferred === 0 && (
                    <button disabled={busy} onClick={cancel} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50" style={{ ...btn(false), color: "var(--error)" }}>
                      Batalkan Pencatatan
                    </button>
                  )}
                </div>
              </div>

              {isBendahara && batch.approvalStatus === "DISETUJUI" && batch.outstanding > 0 && (
                <div className="surface-box rounded-lg p-3 flex flex-wrap items-end gap-3">
                  <div>
                    <div className="font-semibold">Bayar yang dicentang</div>
                    <div>{checkedItems.length} orang • {formatRupiah(checkedTotal)}</div>
                  </div>
                  <label className="space-y-1">
                    <span>Cara</span>
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as "KAS" | "SUKARELA")} className="block px-2.5 py-1.5 rounded-lg" style={inputStyle}>
                      <option value="KAS">Tunai/Transfer</option>
                      <option value="SUKARELA">Ke Simpanan Sukarela (anggota aktif)</option>
                    </select>
                  </label>
                  {payMethod === "KAS" && (
                    <>
                      <div className="w-56"><CashAccountSelect value={payAcc} onChange={setPayAcc} label="Dari rekening" /></div>
                      <label className="space-y-1">
                        <span>No. bukti</span>
                        <input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="block px-2.5 py-1.5 rounded-lg" style={inputStyle} />
                      </label>
                    </>
                  )}
                  <button disabled={busy || !checkedItems.length} onClick={pay} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={btn()}>
                    Bayar
                  </button>
                </div>
              )}

              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Cari nama / No. anggota / NIP" className="w-full sm:w-72 px-2.5 py-1.5 rounded-lg" style={inputStyle} />
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr style={{ color: "var(--muted)", borderBottom: "1px solid var(--border)" }}>
                      {isBendahara && batch.approvalStatus === "DISETUJUI" && (
                        <th className="py-2 pr-2 text-left">
                          <input
                            type="checkbox"
                            checked={openVisible.length > 0 && openVisible.every((i) => checked.has(i.id))}
                            onChange={(e) => setChecked(e.target.checked ? new Set(openVisible.map((i) => i.id)) : new Set())}
                          />
                        </th>
                      )}
                      <th className="py-2 pr-2 text-left">No. Anggota/NIP</th>
                      <th className="py-2 pr-2 text-left">Nama</th>
                      <th className="py-2 pr-2 text-left">Keterangan</th>
                      <th className="py-2 pr-2 text-right">SHU</th>
                      <th className="py-2 pr-2 text-left">Status</th>
                      <th className="py-2 text-left">Tanggal / Bukti</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((i) => (
                      <tr key={i.id} style={{ borderBottom: "1px solid var(--border)" }}>
                        {isBendahara && batch.approvalStatus === "DISETUJUI" && (
                          <td className="py-1.5 pr-2">{i.status === "BELUM" && <input type="checkbox" checked={checked.has(i.id)} onChange={() => toggle(i.id)} />}</td>
                        )}
                        <td className="py-1.5 pr-2">{i.memberRef}</td>
                        <td className="py-1.5 pr-2">{i.fullName}</td>
                        <td className="py-1.5 pr-2">{i.isExMember ? <span style={{ color: "var(--muted)" }}>Eks-anggota</span> : "Anggota aktif"}</td>
                        <td className="py-1.5 pr-2 text-right">{formatRupiah(i.amount)}</td>
                        <td className="py-1.5 pr-2" style={{ color: `var(--${STATUS[i.status].c})` }}>{STATUS[i.status].l}</td>
                        <td className="py-1.5">
                          {i.paidAt ? formatDateId(i.paidAt) : "-"}
                          {i.status === "DIBAYAR" && <> • {i.paidMethod === "SUKARELA" ? "Simpanan Sukarela" : i.paidRef}</>}
                          {i.status === "DIALIHKAN" && i.transferredTo && <> • {targets[i.transferredTo]}</>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
