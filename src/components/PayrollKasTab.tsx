"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId, getPeriodString } from "@/lib/format";
import type { AppRole } from "@/lib/auth";
import CashAccountSelect, { invalidateCashAccounts, useCashAccounts } from "./CashAccountSelect";
import RekeningTab from "./RekeningTab";

interface PayrollItem {
  id: string;
  mandatorySavingAmount: number;
  voluntarySavingAmount: number;
  cashLoanAmount: number;
  goodsLoanAmount: number;
  adminFeeAmount: number;
  totalAmount: number;
  actualDeductedAmount: number;
  status: string;
  note: string | null;
  member: {
    memberNumber: string;
    employeeId: string;
    fullName: string;
    department: string;
  };
}

interface PayrollBatch {
  id: string;
  period: string;
  cutoffDay: number;
  status: string;
  totalAmount: number;
  needsRecalc?: boolean;
  recalcNote?: string | null;
  items: PayrollItem[];
}

interface CashTx {
  id: string;
  direction: string;
  category: string;
  amount: number;
  description: string;
  occurredAt: string;
  referenceNo: string | null;
  cashAccountCode: string;
  accountCode: string;
  attachments?: Array<{ id: string; originalName: string; mimeType: string }>;
  reversalOfId: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
}

const CASH_CAT_LABEL: Record<string, string> = {
  SALDO_AWAL: "Saldo Awal Kas (3301)",
  BAGI_HASIL_BANK: "Bagi Hasil / Bunga dari Bank",
  PENDAPATAN_LAIN: "Pendapatan Lain - halal (4102)",
  DANA_SOSIAL_MASUK: "Penerimaan Dana Sosial / Infaq (2103)",
  OPERASIONAL: "Biaya Operasional / ATK (5101)",
  ADMIN_BANK: "Biaya Admin Bank (5102)",
  BEBAN_LAIN: "Beban Lain-lain (5101)",
  DANA_SOSIAL_KELUAR: "Penyaluran Dana Sosial / Qardhul Hasan (2103)",
  DANA_PENGURUS_KELUAR: "Penyaluran Dana Pengurus & Pengelola (2105)",
  DANA_PENDIDIKAN_KELUAR: "Penggunaan Dana Pendidikan (2106)",
  DANA_PEMBANGUNAN_KELUAR: "Penggunaan Dana Pembangunan Daerah Kerja (2107)",
  ASET_TETAP_BELI: "Pembelian Aset Tetap / Peralatan (1301)",
  NON_HALAL_KELUAR: "Penyaluran Dana Non-Halal (2108)",
  MUTASI_ANTAR_REKENING: "Mutasi Antar Rekening",
};
const CASH_IN_CATS = ["SALDO_AWAL", "BAGI_HASIL_BANK", "PENDAPATAN_LAIN", "DANA_SOSIAL_MASUK"];
const CASH_OUT_CATS = ["OPERASIONAL", "ADMIN_BANK", "BEBAN_LAIN", "ASET_TETAP_BELI", "MUTASI_ANTAR_REKENING", "DANA_SOSIAL_KELUAR", "NON_HALAL_KELUAR", "DANA_PENGURUS_KELUAR", "DANA_PENDIDIKAN_KELUAR", "DANA_PEMBANGUNAN_KELUAR"];
const CASH_CAT_HINT: Record<string, string> = {
  ASET_TETAP_BELI: "Barang tahan lama (laptop, printer, lemari) dicatat sebagai aset, bukan beban.",
  DANA_PENGURUS_KELUAR: "Mengurangi Dana Pengurus hasil alokasi SHU (bukan beban); tidak boleh melebihi saldonya.",
  DANA_PENDIDIKAN_KELUAR: "Mengurangi Dana Pendidikan hasil alokasi SHU (bukan beban); tidak boleh melebihi saldonya.",
  DANA_PEMBANGUNAN_KELUAR: "Mengurangi Dana Pembangunan hasil alokasi SHU (bukan beban); tidak boleh melebihi saldonya.",
  DANA_SOSIAL_KELUAR: "Mengurangi Dana Sosial titipan (bukan beban); tidak boleh melebihi saldonya.",
  SALDO_AWAL: "Hanya sekali saat mulai memakai aplikasi. Setoran simpanan dicatat di menu Anggota & Simpanan, bukan di sini.",
  PENDAPATAN_LAIN: "Hanya pendapatan halal sungguhan. Setoran simpanan, pelunasan pinjaman, titipan, dan bunga bank konvensional BUKAN pendapatan.",
  BAGI_HASIL_BANK: "Dari bank syariah = pendapatan. Dari bank konvensional = dana non-halal (Dana Kebajikan), otomatis sesuai rekening yang dipilih.",
  NON_HALAL_KELUAR: "Dana non-halal hanya boleh disalurkan untuk kepentingan umum (fasilitas umum, bencana), bukan operasional atau SHU.",
  MUTASI_ANTAR_REKENING: "Memindahkan saldo antar rekening koperasi. Bukan pendapatan/beban.",
};

export default function PayrollKasTab({ userRoles }: { userRoles: AppRole[] }) {
  const [subTab, setSubTab] = useState<"payroll" | "cash" | "rekening">("payroll");
  const [period, setPeriod] = useState(getPeriodString());
  const [batch, setBatch] = useState<PayrollBatch | null>(null);
  const [cashTxs, setCashTxs] = useState<CashTx[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Buku Kas form
  const [cashDir, setCashDir] = useState<"IN" | "OUT">("OUT");
  const [cashCat, setCashCat] = useState("OPERASIONAL");
  const [cashAmt, setCashAmt] = useState<number>(50000);
  const [cashDesc, setCashDesc] = useState("");
  const [cashRef, setCashRef] = useState("");
  const [cashAcc, setCashAcc] = useState("");
  const [cashTarget, setCashTarget] = useState("");
  const [assetLife, setAssetLife] = useState(48);
  const [assetResidual, setAssetResidual] = useState(0);
  const [cashFiles, setCashFiles] = useState<FileList | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [payrollAcc, setPayrollAcc] = useState("");
  const accounts = useCashAccounts();
  const accLabel = (code: string) => accounts.find((a) => a.code === code)?.label ?? code;

  const isBendahara = userRoles.includes("BENDAHARA");


  async function loadCash() {
    const res = await fetch("/api/cash-transactions");
    if (res.ok) {
      const data = await res.json();
      setCashTxs(data.transactions || []);
    }
  }

  useEffect(() => {
    let alive = true;
    fetch(`/api/payroll?period=${period}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setBatch(d.batch || null); })
      .catch(() => { if (alive) setMsg({ type: "err", text: "Tidak dapat terhubung ke server. Periksa jaringan kantor, lalu muat ulang halaman." }); });
    loadCash();
    return () => { alive = false; };
  }, [period]);

  async function generateBatch() {
    setMsg(null);
    const res = await fetch("/api/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "generate", period }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error });
      return;
    }
    setBatch(data.batch);
    setMsg({ type: "ok", text: `Rekap payroll ${period} berhasil dihitung.` });
  }

  async function updateItemStatus(item: PayrollItem, status: "INCLUDED" | "PARTIAL" | "SKIPPED") {
    let actualDeductedAmount = item.totalAmount;
    let note = item.note || "";
    if (status === "SKIPPED") {
      actualDeductedAmount = 0;
      const n = window.prompt("Catatan alasan dilewati (mis. Cuti/Resign):", note);
      if (n === null) return;
      note = n;
    } else if (status === "PARTIAL") {
      const amtStr = window.prompt("Masukkan nominal potongan aktual (Rp):", String(item.actualDeductedAmount));
      if (amtStr === null) return;
      actualDeductedAmount = Math.max(0, Number(amtStr) || 0);
      note = window.prompt("Catatan potongan parsial:", note) || "Potongan parsial";
    }

    const res = await fetch("/api/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "updateItem", itemId: item.id, status, actualDeductedAmount, note }),
    });
    const data = await res.json();
    if (res.ok) setBatch(data.batch);
  }

  async function postPayroll() {
    if (!window.confirm(`Posting pelunasan payroll periode ${period}? Saldo simpanan, status angsuran & jurnal PSAK akan diperbarui.`)) {
      return;
    }
    setMsg(null);
    const res = await fetch("/api/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "post", period, cashAccountCode: payrollAcc || undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error });
      return;
    }
    setBatch(data.batch);
    setMsg({ type: "ok", text: `Payroll ${period} berhasil di-posting ke pembukuan & jurnal PSAK!` });
  }

  async function submitCash(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/cash-transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        direction: cashDir,
        category: cashCat,
        amount: cashAmt,
        description: cashDesc,
        referenceNo: cashRef || undefined,
        cashAccountCode: cashAcc || undefined,
        targetCashAccountCode: cashCat === "MUTASI_ANTAR_REKENING" ? cashTarget || undefined : undefined,
        usefulLifeMonths: cashCat === "ASET_TETAP_BELI" ? assetLife : undefined,
        residualValue: cashCat === "ASET_TETAP_BELI" ? assetResidual : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error });
      return;
    }
    let note = "";
    if (cashFiles && cashFiles.length) {
      const fd = new FormData();
      fd.set("category", "BUKTI_TRANSAKSI");
      fd.set("title", `Bukti: ${cashDesc}`.slice(0, 200));
      fd.set("activityDate", new Date().toISOString().slice(0, 10));
      fd.set("relatedRef", cashRef);
      fd.set("cashTransactionId", data.transaction.id);
      for (const f of Array.from(cashFiles)) fd.append("files", f);
      const up = await fetch("/api/documents", { method: "POST", body: fd });
      note = up.ok ? " Bukti terlampir." : ` Lampiran gagal diunggah: ${(await up.json()).error ?? ""}`;
    }
    setCashDesc("");
    setCashRef("");
    setCashFiles(null);
    setFileKey((k) => k + 1);
    invalidateCashAccounts();
    setMsg({ type: "ok", text: "Transaksi Buku Kas Umum & Jurnal berhasil dicatat." + note });
    await loadCash();
  }

  async function correctCash(c: CashTx) {
    const reason = window.prompt(
      `Koreksi transaksi "${c.description}" (${formatRupiah(c.amount)})?\n\nTransaksi asal TIDAK dihapus; sistem membuat jurnal balik yang tercatat di Audit Trail. Setelah itu catat ulang transaksi yang benar bila perlu.\n\nAlasan koreksi (wajib):`,
      ""
    );
    if (reason === null) return;
    setMsg(null);
    const res = await fetch("/api/corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "CASH", id: c.id, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Gagal mengoreksi transaksi" });
      return;
    }
    setMsg({ type: "ok", text: "Koreksi (jurnal balik) berhasil dicatat. Catat ulang transaksi yang benar bila perlu." });
    await loadCash();
  }

  return (
    <div className="space-y-4">
      <div className="tab-pills">
        <button
          onClick={() => setSubTab("payroll")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={subTab === "payroll" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
        >
          Rekap Potongan Payroll Bulanan
        </button>
        <button
          onClick={() => setSubTab("cash")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={subTab === "cash" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
        >
          Buku Kas Umum (Non-Anggota)
        </button>
        <button
          onClick={() => setSubTab("rekening")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={subTab === "rekening" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
        >
          Rekening &amp; Rekonsiliasi Bank
        </button>
      </div>

      {subTab === "rekening" && <RekeningTab canManage={userRoles.includes("BENDAHARA") || userRoles.includes("KETUA")} />}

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

      {subTab === "payroll" && (
        <div className="card-box rounded-xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-3" style={{ borderBottom: "1px solid var(--border)" }}>
            <div className="flex items-center gap-3">
              <div>
                <h2 className="font-semibold text-sm">Rekap Potongan Payroll Bulanan</h2>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  {batch
                    ? `Status: ${batch.status} • Cut-off tgl ${batch.cutoffDay} • Total Aktual: ${formatRupiah(batch.totalAmount)}`
                    : "Belum ada rekap untuk periode ini"}
                </p>
              </div>
              <input
                type="month"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {isBendahara && batch?.status !== "POSTED" && (
                <button
                  onClick={generateBatch}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box"
                >
                  {batch ? "Hitung Ulang Rekap" : "Generate Rekap Payroll"}
                </button>
              )}
              {batch && (
                <a
                  href={`/api/payroll/export?period=${period}`}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box"
                >
                  Ekspor Excel (.xlsx)
                </a>
              )}
              <a
                href={`/api/reports/deductions?period=${period}&format=xlsx`}
                className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box"
                title="Format untuk dikirim ke bagian penggajian"
              >
                Daftar Potongan utk Penggajian (.xlsx)
              </a>
              {isBendahara && batch?.status === "DRAFT" && accounts.length > 1 && (
                <select
                  value={payrollAcc}
                  onChange={(e) => setPayrollAcc(e.target.value)}
                  aria-label="Rekening penerima potongan payroll"
                  className="px-2.5 py-1.5 rounded-lg text-xs"
                  style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
                >
                  <option value="">Masuk ke rekening utama</option>
                  {accounts.map((a) => (
                    <option key={a.code} value={a.code}>Masuk ke {a.label}</option>
                  ))}
                </select>
              )}
              {isBendahara && batch?.status === "DRAFT" && (
                <button
                  onClick={postPayroll}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
                >
                  Posting Pelunasan Payroll
                </button>
              )}
            </div>
          </div>

          {batch?.status === "DRAFT" && batch.needsRecalc && (
            <div className="text-xs px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)", color: "var(--warning)" }}>
              ⚠ Rekap ini sudah usang: ada pembayaran di luar payroll setelah rekap dibuat ({batch.recalcNote}). Klik <strong>Hitung Ulang Rekap</strong> sebelum
              mengunduh daftar potongan untuk bagian penggajian. Jika daftar lama terlanjur dipakai, kelebihan potongan otomatis masuk Simpanan Sukarela saat posting.
            </div>
          )}

          {batch && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="surface-box">
                  <tr>
                    <th className="py-2 px-3">Anggota</th>
                    <th className="py-2 px-3 text-right">Simp. Wajib</th>
                    <th className="py-2 px-3 text-right">Simp. Sukarela</th>
                    <th className="py-2 px-3 text-right">Cicilan Pinjaman</th>
                    <th className="py-2 px-3 text-right">Cicilan Pembiayaan</th>
                    <th className="py-2 px-3 text-right">Jasa Pembiayaan</th>
                    <th className="py-2 px-3 text-right">Total Tagihan</th>
                    <th className="py-2 px-3 text-right">Potongan Aktual</th>
                    <th className="py-2 px-3 text-right">Status / Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {batch.items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{it.member.fullName}</div>
                        <div style={{ color: "var(--muted)" }}>
                          {it.member.memberNumber} • NIP {it.member.employeeId}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.mandatorySavingAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.voluntarySavingAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.cashLoanAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.goodsLoanAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.adminFeeAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{formatRupiah(it.totalAmount)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        {formatRupiah(it.actualDeductedAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1">
                        <span className="px-2 py-0.5 rounded-full text-[11px] surface-box">{it.status}</span>
                        {isBendahara && batch.status === "DRAFT" && (
                          <>
                            <button
                              onClick={() => updateItemStatus(it, "INCLUDED")}
                              className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                            >
                              Full
                            </button>
                            <button
                              onClick={() => updateItemStatus(it, "PARTIAL")}
                              className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                            >
                              Parsial
                            </button>
                            <button
                              onClick={() => updateItemStatus(it, "SKIPPED")}
                              className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer"
                            >
                              Skip
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === "cash" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 card-box rounded-xl p-5 overflow-x-auto">
            <h3 className="font-semibold text-sm mb-3">Buku Kas Umum (Transaksi Non-Anggota — PSAK 101)</h3>
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-2 px-2.5">Tanggal</th>
                  <th className="py-2 px-2.5">Kategori</th>
                  <th className="py-2 px-2.5">Keterangan</th>
                  <th className="py-2 px-2.5 text-right">Masuk / Keluar</th>
                  {isBendahara && <th className="py-2 px-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {cashTxs.map((c) => (
                  <tr key={c.id} style={c.reversedAt ? { opacity: 0.55 } : undefined}>
                    <td className="py-2.5 px-2.5">{formatDateId(c.occurredAt)}</td>
                    <td className="py-2.5 px-2.5">{CASH_CAT_LABEL[c.category] ?? c.category}</td>
                    <td className="py-2.5 px-2.5">
                      <div style={c.reversedAt ? { textDecoration: "line-through" } : undefined}>{c.description}</div>
                      {c.referenceNo && <div style={{ color: "var(--muted)" }}>Bukti: {c.referenceNo}</div>}
                      {accounts.length > 1 && (
                        <div style={{ color: "var(--muted)" }}>
                          {accLabel(c.cashAccountCode)}
                          {c.category === "MUTASI_ANTAR_REKENING" && ` → ${accLabel(c.accountCode)}`}
                        </div>
                      )}
                      {c.attachments?.map((f) => (
                        <a key={f.id} href={`/api/documents/file/${f.id}`} target="_blank" rel="noopener noreferrer" className="block underline text-[11px]" style={{ color: "var(--primary)" }}>
                          📎 {f.originalName}
                        </a>
                      ))}
                      {c.reversedAt && (
                        <div className="text-[11px] font-medium" style={{ color: "var(--warning)" }}>
                          Dikoreksi {formatDateId(c.reversedAt)}: {c.reversalReason}
                        </div>
                      )}
                      {c.reversalOfId && <div className="text-[11px] font-medium" style={{ color: "var(--info)" }}>↺ Jurnal balik (koreksi)</div>}
                    </td>
                    <td
                      className="py-2.5 px-2.5 text-right tabular-nums font-semibold"
                      style={{ color: c.direction === "IN" ? "var(--success)" : "var(--error)" }}
                    >
                      {c.direction === "IN" ? "+" : "-"} {formatRupiah(c.amount)}
                    </td>
                    {isBendahara && (
                      <td className="py-2.5 px-2.5 text-right">
                        {!c.reversedAt && !c.reversalOfId && (
                          <button onClick={() => correctCash(c)} className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer" title="Batalkan dengan jurnal balik">
                            Koreksi
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isBendahara && (
            <form onSubmit={submitCash} className="card-box rounded-xl p-5 space-y-3 h-fit">
              <h3 className="font-semibold text-sm">Catat Kas Operasional</h3>
              <select
                value={cashDir}
                onChange={(e) => {
                  const dir = e.target.value as "IN" | "OUT";
                  setCashDir(dir);
                  setCashCat(dir === "IN" ? "BAGI_HASIL_BANK" : "OPERASIONAL");
                }}
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              >
                <option value="IN">Kas Masuk</option>
                <option value="OUT">Kas Keluar</option>
              </select>
              <select
                value={cashCat}
                onChange={(e) => setCashCat(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              >
                {(cashDir === "IN" ? CASH_IN_CATS : CASH_OUT_CATS).map((k) => (
                  <option key={k} value={k}>
                    {CASH_CAT_LABEL[k]}
                  </option>
                ))}
              </select>
              {CASH_CAT_HINT[cashCat] && (
                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                  {CASH_CAT_HINT[cashCat]}
                </p>
              )}
              <input
                type="number"
                value={cashAmt}
                onChange={(e) => setCashAmt(Number(e.target.value))}
                min={1000}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <input
                type="text"
                placeholder="Keterangan transaksi"
                value={cashDesc}
                onChange={(e) => setCashDesc(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <CashAccountSelect value={cashAcc} onChange={setCashAcc} label={cashCat === "MUTASI_ANTAR_REKENING" ? "Dari rekening" : "Rekening kas/bank"} />
              {cashCat === "MUTASI_ANTAR_REKENING" && (
                <CashAccountSelect value={cashTarget} onChange={setCashTarget} label="Ke rekening" exclude={cashAcc} showBalance={false} />
              )}
              {cashCat === "ASET_TETAP_BELI" && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label>
                    <span style={{ color: "var(--muted)" }}>Masa manfaat (bulan)</span>
                    <input type="number" min={12} max={600} value={assetLife} onChange={(e) => setAssetLife(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                  </label>
                  <label>
                    <span style={{ color: "var(--muted)" }}>Nilai sisa (Rp)</span>
                    <input type="number" min={0} value={assetResidual} onChange={(e) => setAssetResidual(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                  </label>
                  <span className="col-span-2 text-[11px]" style={{ color: "var(--muted)" }}>Keterangan = nama aset. Laptop/printer umumnya 48 bulan, mebel 96 bulan.</span>
                </div>
              )}
              <input
                type="text"
                placeholder="No. bukti / kuitansi / nota (disarankan)"
                value={cashRef}
                onChange={(e) => setCashRef(e.target.value)}
                maxLength={100}
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <label className="block text-xs">
                <span style={{ color: "var(--muted)" }}>Lampiran bukti (foto nota/kuitansi atau PDF, opsional)</span>
                <input key={fileKey} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setCashFiles(e.target.files)} className="mt-1 w-full text-xs" />
              </label>
              <button
                type="submit"
                className="w-full py-2 rounded-lg text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
              >
                Simpan Kas &amp; Posting Jurnal
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
