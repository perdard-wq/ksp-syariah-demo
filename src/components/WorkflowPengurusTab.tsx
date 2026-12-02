"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import { normalizeProductUrl, productUrlHost } from "@/lib/url";
import type { AppRole } from "@/lib/auth";
import CashAccountSelect, { useCashAccounts } from "./CashAccountSelect";
import PerjanjianPinjaman from "./PerjanjianPinjaman";

interface LoanRow {
  id: string;
  loanNumber: string;
  memberId: string;
  type: string;
  goodsName: string | null;
  productUrl: string | null;
  principalAmount: number;
  retainedProfitAmount: number;
  adminFeeAmount: number;
  adminFeePercent: number;
  adminFeePaidAt: string | null;
  payoffAmount: number;
  renewsLoanId: string | null;
  disbursedAmount: number;
  marginAmount: number;
  tenorMonths: number;
  remainingPrincipal: number;
  status: string;
  appliedAt: string;
  payoffRequestedAt: string | null;
  payoffRequestNote: string | null;
  paidOffAt: string | null;
  paidOffRef: string | null;
  goodsPrice: number;
  downPayment: number;
  disbursedAt: string | null;
  supplierName: string | null;
  verificationNote: string | null;
  installments?: Array<{ installmentNo: number; dueDate: string; amount: number }>;
  member: {
    id: string;
    memberNumber: string;
    employeeId: string;
    fullName: string;
    department: string;
    employmentType?: string;
  };
}

export default function WorkflowPengurusTab({
  userRoles,
  userMemberId,
  settings = {},
}: {
  userRoles: AppRole[];
  userMemberId: string | null;
  settings?: Record<string, string>;
}) {
  const [loans, setLoans] = useState<LoanRow[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payoffLoan, setPayoffLoan] = useState<LoanRow | null>(null);
  const [payMethod, setPayMethod] = useState<"TRANSFER" | "TUNAI">("TRANSFER");
  const [payRef, setPayRef] = useState("");
  const [payAcc, setPayAcc] = useState("");
  const [actAcc, setActAcc] = useState("");
  const [printLoan, setPrintLoan] = useState<LoanRow | null>(null);
  const cashAccounts = useCashAccounts();
  const totalCash = cashAccounts.reduce((s, a) => s + a.balance, 0);

  async function loadLoans() {
    const res = await fetch("/api/loans");
    if (res.ok) {
      const data = await res.json();
      setLoans(data.loans || []);
    }
  }

  useEffect(() => {
    loadLoans();
  }, []);

  const canVerify = userRoles.includes("VERIFIKATUR") || userRoles.includes("ADMIN");
  // SOP Pasal 5.2: bila Ketua berhalangan, Wakil Ketua atau Sekretaris dapat menandatangani
  const canApprove =
    userRoles.includes("KETUA") || userRoles.includes("WAKIL_KETUA") || userRoles.includes("SEKRETARIS") || userRoles.includes("ADMIN");
  const canDisburse = userRoles.includes("BENDAHARA") || userRoles.includes("ADMIN");

  async function runAction(
    loan: LoanRow,
    action: "VERIFY" | "APPROVE" | "REJECT" | "DISBURSE" | "EARLY_PAYOFF" | "PAY_INSTALLMENT",
    extra: { paymentMethod?: "TUNAI" | "TRANSFER"; transferRef?: string; cashAccountCode?: string } = {}
  ) {
    let rejectionReason: string | undefined;
    let transferRef: string | undefined = extra.transferRef;
    let supplierName: string | undefined;
    let purchaseReceiptNo: string | undefined;
    let incomeConfirmed: boolean | undefined;
    let verificationNote: string | undefined;
    let serviceFeeMethod: "TUNAI" | "POTONG_GAJI" | undefined;
    const monthly = Math.ceil(loan.principalAmount / Math.max(1, loan.tenorMonths));

    if (action === "VERIFY") {
      const ok = window.confirm(
        `VERIFIKASI PENGAJUAN (SOP Pasal 3.9 & 5.4)\n\n${loan.member.fullName} — ${loan.type === "CASH" ? "pinjaman" : "pembiayaan"} ${formatRupiah(loan.principalAmount)}, ${loan.tenorMonths} bulan, perkiraan angsuran ${formatRupiah(monthly)}/bulan.\n\nSaya menyatakan formulir pengajuan sudah DISAHKAN oleh Subkoordinator Keuangan/Bendahara kantor, yaitu sisa penghasilan (${loan.member.employmentType === "ASN" || !loan.member.employmentType ? "tunjangan kinerja" : "gaji"}) setelah dikurangi seluruh cicilan/potongan masih mencukupi. Lanjutkan?`
      );
      if (!ok) return;
      const note = window.prompt("Catatan verifikasi (opsional, mis. nama pejabat kantor yang mengesahkan, tanggal, perkiraan sisa penghasilan):", "");
      if (note === null) return;
      incomeConfirmed = true;
      verificationNote = note;
    }
    if (action === "APPROVE") {
      const cashNeeded = loan.type === "CASH" ? loan.disbursedAmount : loan.principalAmount - loan.payoffAmount;
      const warn = cashNeeded > totalCash ? `\n\n⚠ Saldo kas koperasi saat ini ${formatRupiah(totalCash)} BELUM CUKUP untuk pencairan ${formatRupiah(cashNeeded)}.` : `\n\nSaldo kas koperasi saat ini ${formatRupiah(totalCash)} (kebutuhan pencairan ${formatRupiah(cashNeeded)}).`;
      if (!window.confirm(`Setujui ${loan.loanNumber} (${loan.member.fullName})? Persetujuan disesuaikan dengan kondisi keuangan koperasi (SOP Pasal 5.5).${warn}`)) return;
    }

    if (action === "REJECT") {
      const input = window.prompt("Masukkan alasan penolakan:");
      if (input === null) return;
      rejectionReason = input;
    }
    if (action === "DISBURSE") {
      if (loan.type === "GOODS") {
        const sup = window.prompt(
          "Nama Toko / Vendor tempat KSP membeli barang:",
          loan.productUrl ? `Toko online (${productUrlHost(loan.productUrl)})` : "Toko Rekanan KSP"
        );
        if (sup === null) return;
        supplierName = sup;
        const nota = window.prompt(
          loan.productUrl ? "Nomor Pesanan / Invoice marketplace (opsional):" : "Nomor Nota / Bukti Pembelian KSP (opsional):",
          ""
        );
        if (nota === null) return;
        purchaseReceiptNo = nota;
        serviceFeeMethod = window.confirm(
          `Jasa pembiayaan ${formatRupiah(loan.adminFeeAmount)} (SOP Pasal 6.7, dibayar satu kali).\n\nOK = sudah diterima tunai/transfer saat ini\nBatal = dipotong dari penghasilan bulan pertama`
        )
          ? "TUNAI"
          : "POTONG_GAJI";
      } else {
        const input = window.prompt("Nomor referensi transfer bank (opsional):", "");
        if (input === null) return;
        transferRef = input;
      }
    }
    if (action === "PAY_INSTALLMENT") {
      if (!window.confirm("Catat pembayaran 1 angsuran tertua (tunai/transfer langsung, di luar payroll)?")) return;
    }

    setBusyId(loan.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/loans/${loan.id}/transition`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          rejectionReason,
          transferRef,
          supplierName,
          purchaseReceiptNo,
          paymentMethod: extra.paymentMethod,
          cashAccountCode: extra.cashAccountCode ?? (action === "DISBURSE" || action === "PAY_INSTALLMENT" ? actAcc || undefined : undefined),
          incomeConfirmed,
          verificationNote,
          serviceFeeMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Gagal memproses aksi" });
        return;
      }
      const stale: string[] = data.stalePeriods || [];
      setMsg({
        type: "ok",
        text:
          `Berhasil memperbarui status pinjaman ${data.loan.loanNumber}.` +
          (stale.length ? ` ⚠ Rekap payroll ${stale.join(", ")} perlu dihitung ulang (menu Payroll & Buku Kas) sebelum dikirim ke bagian penggajian.` : ""),
      });
      setPayoffLoan(null);
      await loadLoans();
    } finally {
      setBusyId(null);
    }
  }

  const payoffRequests = loans.filter((l) => l.status === "DICAIRKAN" && l.payoffRequestedAt).length;
  const filtered =
    filterStatus === "ALL"
      ? loans
      : filterStatus === "PELUNASAN"
        ? loans.filter((l) => l.status === "DICAIRKAN" && l.payoffRequestedAt)
        : loans.filter((l) => l.status === filterStatus);
  const quoteOf = (l: LoanRow) => {
    const pendingAdmin = l.type === "GOODS" && l.adminFeeAmount > 0 && !l.adminFeePaidAt ? l.adminFeeAmount : 0;
    return { pendingAdmin, total: l.remainingPrincipal + pendingAdmin };
  };

  return (
    <div className="card-box rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3" style={{ borderBottom: "1px solid var(--border)" }}>
        <div>
          <h2 className="font-semibold text-sm">Antrean Pinjaman &amp; Pembiayaan per Anggota</h2>
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Alur SOP: Diajukan → Verifikasi (formulir sudah disahkan Subkoordinator Keuangan/Bendahara kantor: sisa penghasilan) → Persetujuan Ketua (atau Wakil Ketua/Sekretaris bila berhalangan) → Pencairan Bendahara Koperasi dengan perjanjian &amp; kuitansi.
          </p>
        </div>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3 py-1.5 rounded-lg text-xs"
          style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
        >
          <option value="ALL">Semua Status ({loans.length})</option>
          <option value="DIAJUKAN">DIAJUKAN</option>
          <option value="TERVERIFIKASI">TERVERIFIKASI</option>
          <option value="DISETUJUI">DISETUJUI</option>
          <option value="DICAIRKAN">DICAIRKAN (Aktif)</option>
          <option value="PELUNASAN">Diajukan Pelunasan ({payoffRequests})</option>
          <option value="LUNAS">LUNAS</option>
          <option value="DITOLAK">DITOLAK</option>
        </select>
      </div>

      {canDisburse && cashAccounts.length > 1 && (
        <div className="max-w-md">
          <CashAccountSelect value={actAcc} onChange={setActAcc} label="Rekening untuk pencairan & penerimaan angsuran" />
        </div>
      )}

      {payoffRequests > 0 && canDisburse && filterStatus !== "PELUNASAN" && (
        <button
          type="button"
          onClick={() => setFilterStatus("PELUNASAN")}
          className="w-full text-left text-xs px-3 py-2 rounded-lg font-medium cursor-pointer"
          style={{ backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)", color: "var(--warning)" }}
        >
          {payoffRequests} anggota mengajukan pelunasan dipercepat — klik untuk melihat.
        </button>
      )}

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

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="surface-box">
            <tr>
              <th className="py-2.5 px-3">No / Tanggal</th>
              <th className="py-2.5 px-3">Anggota</th>
              <th className="py-2.5 px-3">Jenis &amp; Tenor</th>
              <th className="py-2.5 px-3">Pokok / Sisa</th>
              <th className="py-2.5 px-3">Admin / Dana</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
            {filtered.map((l) => {
              const isSelf = l.memberId === userMemberId && !userRoles.includes("ADMIN");
              return (
                <tr key={l.id}>
                  <td className="py-3 px-3">
                    <div className="font-semibold">{l.loanNumber}</div>
                    <div style={{ color: "var(--muted)" }}>{formatDateId(l.appliedAt)}</div>
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold">{l.member.fullName}</div>
                    <div style={{ color: "var(--muted)" }}>
                      {l.member.memberNumber} • {l.member.department}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <div>{l.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${l.goodsName}`}</div>
                    {l.renewsLoanId && (
                      <div className="text-[11px] font-medium" style={{ color: "var(--info)" }}>
                        ↻ Pembaruan dari {loans.find((x) => x.id === l.renewsLoanId)?.loanNumber ?? "pinjaman lama"}
                      </div>
                    )}
                    {l.type === "GOODS" && l.productUrl && normalizeProductUrl(l.productUrl) && (
                      <a
                        href={normalizeProductUrl(l.productUrl)!}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        title={l.productUrl}
                        className="inline-block mt-0.5 underline"
                        style={{ color: "var(--primary)" }}
                      >
                        🔗 Buka tautan ({productUrlHost(l.productUrl)})
                      </a>
                    )}
                    <div style={{ color: "var(--muted)" }}>{l.tenorMonths} bulan</div>
                  </td>
                  <td className="py-3 px-3 tabular-nums">
                    <div className="font-semibold">{formatRupiah(l.principalAmount)}</div>
                    {l.status === "DICAIRKAN" && (
                      <div style={{ color: "var(--warning)" }}>Sisa: {formatRupiah(l.remainingPrincipal)}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 tabular-nums">
                    {l.type === "CASH" ? (
                      <>
                        {l.adminFeeAmount > 0 ? (
                          <div style={{ color: "var(--warning)" }}>Admin {l.adminFeePercent}%: {formatRupiah(l.adminFeeAmount)}</div>
                        ) : l.retainedProfitAmount > 0 ? (
                          <div style={{ color: "var(--warning)" }}>Laba ditahan (lama): {formatRupiah(l.retainedProfitAmount)}</div>
                        ) : null}
                        {l.payoffAmount > 0 && <div style={{ color: "var(--warning)" }}>Pelunasan lama: {formatRupiah(l.payoffAmount)}</div>}
                        <div style={{ color: "var(--accent)" }}>
                          {l.status === "DICAIRKAN" || l.status === "LUNAS" ? "Ditransfer" : "Perkiraan diterima"}: {formatRupiah(l.disbursedAmount)}
                        </div>
                      </>
                    ) : (
                      <>
                        {l.adminFeeAmount > 0 && (
                          <div style={{ color: "var(--warning)" }}>
                            Jasa {l.adminFeePercent}%: {formatRupiah(l.adminFeeAmount)}{" "}
                            <span style={{ color: "var(--muted)" }}>
                              ({l.adminFeePaidAt ? "sudah dibayar" : l.status === "DICAIRKAN" ? "dipotong gaji bulan pertama" : "dibayar sekali saat pencairan"})
                            </span>
                          </div>
                        )}
                        {l.marginAmount > 0 && <div style={{ color: "var(--info)" }}>Margin (lama): {formatRupiah(l.marginAmount)}</div>}
                        {l.payoffAmount > 0 && <div style={{ color: "var(--warning)" }}>Sisa lama digabung: {formatRupiah(l.payoffAmount)}</div>}
                        <div style={{ color: "var(--accent)" }}>Bayar ke toko: {formatRupiah(l.disbursedAmount)}</div>
                      </>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className="px-2 py-0.5 rounded-full font-medium"
                      style={{
                        backgroundColor: "color-mix(in srgb, var(--primary) 14%, transparent)",
                        color: "var(--primary)",
                      }}
                    >
                      {l.status}
                    </span>
                    {l.status === "DICAIRKAN" && l.payoffRequestedAt && (
                      <div className="mt-1 text-[11px] font-medium" style={{ color: "var(--warning)" }} title={l.payoffRequestNote || undefined}>
                        Minta pelunasan {formatDateId(l.payoffRequestedAt)}
                      </div>
                    )}
                    {l.paidOffAt && (
                      <div className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
                        Dilunasi {formatDateId(l.paidOffAt)} • {l.paidOffRef}
                      </div>
                    )}
                    {l.verificationNote && (
                      <div className="mt-1 text-[11px]" style={{ color: "var(--muted)" }} title={l.verificationNote}>
                        ✓ Pengesahan Subkoor. kantor ada
                      </div>
                    )}
                    {["DISETUJUI", "DICAIRKAN", "LUNAS"].includes(l.status) && (
                      <button type="button" onClick={() => setPrintLoan(l)} className="mt-1 block underline text-[11px] cursor-pointer" style={{ color: "var(--primary)" }}>
                        Perjanjian &amp; Kuitansi
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right space-x-1">
                    {isSelf ? (
                      <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                        Milik sendiri (terkunci)
                      </span>
                    ) : (
                      <>
                        {l.status === "DIAJUKAN" && canVerify && (
                          <>
                            <button
                              disabled={busyId === l.id}
                              onClick={() => runAction(l, "VERIFY")}
                              className="px-2.5 py-1 rounded-md cursor-pointer"
                              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
                              title="Verifikasi: pastikan formulir sudah disahkan Subkoordinator Keuangan/Bendahara kantor (sisa penghasilan)"
                            >
                              Verifikasi
                            </button>
                            <button
                              disabled={busyId === l.id}
                              onClick={() => runAction(l, "REJECT")}
                              className="px-2.5 py-1 rounded-md cursor-pointer"
                              style={{
                                backgroundColor: "color-mix(in srgb, var(--error) 14%, transparent)",
                                color: "var(--error)",
                              }}
                            >
                              Tolak
                            </button>
                          </>
                        )}
                        {l.status === "TERVERIFIKASI" && canApprove && (
                          <>
                            <button
                              disabled={busyId === l.id}
                              onClick={() => runAction(l, "APPROVE")}
                              className="px-2.5 py-1 rounded-md cursor-pointer"
                              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
                            >
                              Setujui
                            </button>
                            <button
                              disabled={busyId === l.id}
                              onClick={() => runAction(l, "REJECT")}
                              className="px-2.5 py-1 rounded-md cursor-pointer"
                              style={{
                                backgroundColor: "color-mix(in srgb, var(--error) 14%, transparent)",
                                color: "var(--error)",
                              }}
                            >
                              Tolak
                            </button>
                          </>
                        )}
                        {l.status === "DISETUJUI" && canDisburse && (
                          <button
                            disabled={busyId === l.id}
                            onClick={() => runAction(l, "DISBURSE")}
                            className="px-2.5 py-1 rounded-md cursor-pointer font-semibold"
                            style={{ backgroundColor: "var(--accent)", color: "#0B1B3F" }}
                          >
                            {l.type === "GOODS" ? "Beli & Serahkan Barang" : "Catat Pencairan"}
                          </button>
                        )}
                        {l.status === "DICAIRKAN" && canDisburse && (
                          <button
                            disabled={busyId === l.id}
                            onClick={() => runAction(l, "PAY_INSTALLMENT")}
                            className="px-2.5 py-1 rounded-md cursor-pointer surface-box"
                          >
                            Bayar Angsuran
                          </button>
                        )}
                        {l.status === "DICAIRKAN" && canDisburse && (
                          <button
                            disabled={busyId === l.id}
                            onClick={() => {
                              setPayMethod("TRANSFER");
                              setPayRef("");
                              setPayoffLoan(l);
                            }}
                            className="px-2.5 py-1 rounded-md cursor-pointer surface-box"
                          >
                            Lunasi Penuh
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {printLoan && <PerjanjianPinjaman loan={printLoan} settings={settings} onClose={() => setPrintLoan(null)} />}

      {payoffLoan && (() => {
        const q = quoteOf(payoffLoan);
        const refMissing = payMethod === "TRANSFER" && !payRef.trim();
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={() => setPayoffLoan(null)} role="dialog" aria-modal="true">
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                if (!refMissing) runAction(payoffLoan, "EARLY_PAYOFF", { paymentMethod: payMethod, transferRef: payRef.trim(), cashAccountCode: payAcc || undefined });
              }}
              className="card-box rounded-xl p-5 w-full max-w-sm space-y-3 shadow-lg text-xs"
            >
              <h2 className="font-semibold text-sm">Pelunasan Dipercepat {payoffLoan.loanNumber}</h2>
              <div style={{ color: "var(--muted)" }}>{payoffLoan.member.fullName} • {payoffLoan.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${payoffLoan.goodsName}`}</div>
              {payoffLoan.payoffRequestNote && <div className="surface-box rounded-lg px-3 py-2">Catatan anggota: {payoffLoan.payoffRequestNote}</div>}
              <div className="surface-box rounded-lg p-3 space-y-1 tabular-nums">
                <div className="flex justify-between"><span>Sisa pokok</span><span>{formatRupiah(payoffLoan.remainingPrincipal)}</span></div>
                {q.pendingAdmin > 0 && <div className="flex justify-between"><span>Admin barang 5% (belum terpotong)</span><span>{formatRupiah(q.pendingAdmin)}</span></div>}
                <div className="flex justify-between font-semibold pt-1" style={{ borderTop: "1px solid var(--border)" }}><span>Total harus diterima</span><span>{formatRupiah(q.total)}</span></div>
              </div>
              <label className="block">
                <span style={{ color: "var(--muted)" }}>Cara bayar</span>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as "TRANSFER" | "TUNAI")} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}>
                  <option value="TRANSFER">Transfer bank</option>
                  <option value="TUNAI">Tunai</option>
                </select>
              </label>
              <label className="block">
                <span style={{ color: "var(--muted)" }}>{payMethod === "TRANSFER" ? "No. referensi / bukti transfer (wajib)" : "No. kuitansi (opsional)"}</span>
                <input value={payRef} onChange={(e) => setPayRef(e.target.value)} maxLength={100} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }} />
              </label>
              <CashAccountSelect value={payAcc} onChange={setPayAcc} label="Dana diterima di rekening" />
              <p style={{ color: "var(--muted)" }}>Pastikan dana {formatRupiah(q.total)} sudah diterima di rekening/kas KSP. Cicilan sisanya dibatalkan otomatis.</p>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setPayoffLoan(null)} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box">Batal</button>
                <button type="submit" disabled={refMissing || busyId === payoffLoan.id} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                  {busyId === payoffLoan.id ? "Menyimpan..." : "Catat Pelunasan"}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}
