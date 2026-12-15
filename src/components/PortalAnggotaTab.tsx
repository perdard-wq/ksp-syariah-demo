"use client";

import { useEffect, useState } from "react";
import { formatRupiah, formatDateId } from "@/lib/format";
import KartuAnggota from "./KartuAnggota";
import EStatement from "./EStatement";
import { MemberPhotoEditor } from "./MemberPhoto";
import { useDocBranding } from "./DocBranding";
import StatCard from "./ui/StatCard";
import { CalendarClock, Gauge, HandCoins, PiggyBank } from "lucide-react";
import { normalizeProductUrl, productUrlHost } from "@/lib/url";

interface SavingAccount {
  id: string;
  type: string;
  balance: number;
}

interface Installment {
  id: string;
  installmentNo: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: string;
}

interface Loan {
  id: string;
  loanNumber: string;
  type: string;
  goodsName: string | null;
  productUrl: string | null;
  principalAmount: number;
  retainedProfitAmount: number;
  disbursedAmount: number;
  marginAmount: number;
  tenorMonths: number;
  remainingPrincipal: number;
  status: string;
  rejectionReason: string | null;
  appliedAt: string;
  adminFeeAmount: number;
  adminFeePaidAt: string | null;
  payoffRequestedAt: string | null;
  paidOffAt: string | null;
  paidOffRef: string | null;
  installments: Installment[];
}

interface PlafonInfo {
  totalSaving: number;
  savingMultiplier: number;
  plafonBySaving: number;
  maxNominalPlafon: number;
  group: "ASN" | "NON_ASN";
  effectivePlafon: number;
  outstandingPrincipal: number;
  inProcessPrincipal: number;
  remainingPlafon: number;
  basis: "SIMPANAN" | "NOMINAL";
}

interface TypeEligibility {
  mode: "NEW" | "RENEWAL" | "BLOCKED";
  reason?: string;
  maxTenor: number;
  adminPercent: number;
  renewal?: { loanId: string; loanNumber: string; remaining: number; paidCount: number; tenorMonths: number };
  maxAmount: number | null;
}

interface Eligibility {
  employmentType: string;
  contractEndDate: string | null;
  monthly: { mandatorySaving: number; voluntarySaving: number; positionName: string | null };
  plafon: PlafonInfo;
  CASH: TypeEligibility;
  GOODS: TypeEligibility;
}

interface StatementMember {
  id: string;
  status: string;
  exitReason?: string | null;
  exitDate?: string | null;
  contractEndDate?: string | null;
  plannedExitReason?: string | null;
  employmentType?: string | null;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  savingAccounts: Array<{
    type: string;
    balance: number;
    transactions: Array<{ id: string; direction: string; amount: number; description: string; occurredAt: string }>;
  }>;
  loans: Array<Loan & { installments: Array<Installment & { principalPortion: number; marginPortion: number }> }>;
}

export default function PortalAnggotaTab({
  memberId,
  settings,
  memberName,
  onOpen,
}: {
  memberId: string | null;
  settings: Record<string, string>;
  memberName?: string;
  onOpen?: (tabId: string) => void;
}) {
  const { fotoUrl } = useDocBranding();
  const [elig, setElig] = useState<Eligibility | null>(null);
  const [plafonLoading, setPlafonLoading] = useState(false);
  const [statement, setStatement] = useState<StatementMember | null>(null);
  const [showStatement, setShowStatement] = useState(false);
  const [showCard, setShowCard] = useState(false);
  const [savings, setSavings] = useState<SavingAccount[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loanType, setLoanType] = useState<"CASH" | "GOODS">("CASH");
  const [amount, setAmount] = useState<number>(10000000);
  const [tenorMonths, setTenorMonths] = useState<number>(10);
  const [goodsName, setGoodsName] = useState("");
  const [productUrl, setProductUrl] = useState("");
  const [downPayment, setDownPayment] = useState<number>(0);
  const [notes, setNotes] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);
  const [payoffBusy, setPayoffBusy] = useState<string | null>(null);

  const payoffTotal = (l: Loan) =>
    l.remainingPrincipal + (l.type === "GOODS" && l.adminFeeAmount > 0 && !l.adminFeePaidAt ? l.adminFeeAmount : 0);

  async function submitPayoffRequest(l: Loan, cancel = false) {
    let note: string | undefined;
    if (!cancel) {
      const input = window.prompt(
        `Ajukan pelunasan ${l.loanNumber} sebesar ${formatRupiah(payoffTotal(l))}?\n\nSetelah diajukan, transfer/serahkan dana ke Bendahara. Pinjaman berstatus LUNAS setelah Bendahara mencatat dana diterima.\n\nCatatan untuk Bendahara (opsional, mis. rencana tanggal transfer):`,
        ""
      );
      if (input === null) return;
      note = input;
    } else if (!window.confirm(`Batalkan pengajuan pelunasan ${l.loanNumber}?`)) return;
    setPayoffBusy(l.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/loans/${l.id}/payoff-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, cancel }),
      });
      const data = await res.json();
      if (!res.ok) setMsg({ type: "err", text: data.error || "Gagal memproses pengajuan pelunasan" });
      else setMsg({ type: "ok", text: cancel ? `Pengajuan pelunasan ${l.loanNumber} dibatalkan.` : `Pengajuan pelunasan ${l.loanNumber} terkirim ke Bendahara.` });
      await loadData();
    } finally {
      setPayoffBusy(null);
    }
  }

  async function loadPlafon() {
    setPlafonLoading(true);
    try {
      const res = await fetch("/api/loans/plafon");
      if (res.ok) setElig((await res.json()).eligibility);
    } finally {
      setPlafonLoading(false);
    }
  }

  async function loadData() {
    if (!memberId) return;
    const [savRes, loanRes] = await Promise.all([
      fetch("/api/savings"),
      fetch("/api/loans?scope=mine"),
      loadPlafon(),
    ]);
    if (savRes.ok) {
      const d = await savRes.json();
      setSavings(d.accounts || []);
    }
    if (loanRes.ok) {
      const d = await loanRes.json();
      setLoans(d.loans || []);
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  async function openStatement(asCard = false) {
    if (!memberId) return;
    const res = await fetch(`/api/reports/member/${memberId}`);
    if (res.ok) {
      setStatement((await res.json()).member);
      if (asCard) setShowCard(true);
      else setShowStatement(true);
    }
  }

  if (!memberId) {
    return (
      <div className="card-box rounded-xl p-6 text-sm" style={{ color: "var(--muted)" }}>
        Akun Anda adalah akun administratif tanpa profil anggota. Gunakan tab pengurus di atas untuk mengelola koperasi.
      </div>
    );
  }

  const plafon = elig?.plafon ?? null;
  const rule = elig?.[loanType] ?? null;
  const maxTenor = rule?.maxTenor ?? 12;
  const mandatorySaving = elig?.monthly.mandatorySaving ?? Number(settings.defaultMandatorySaving || 150000);
  const voluntarySaving = elig?.monthly.voluntarySaving ?? 0;

  const totalSaving = savings.reduce((s, a) => s + a.balance, 0);
  const activeCashRemaining = plafon ? plafon.outstandingPrincipal + plafon.inProcessPrincipal : 0;
  const cashMax = elig?.CASH.maxAmount ?? 0;
  const payoff = rule?.renewal?.remaining ?? 0;
  const adminPct = rule?.adminPercent ?? (loanType === "CASH" ? 2 : 5);

  // Perhitungan real-time
  const dp = loanType === "GOODS" ? downPayment : 0;
  // SOP Pasal 6: pinjaman — admin 2% dipotong di awal; pembiayaan — jasa 5% dari nilai pembiayaan dibayar sekali (tidak masuk utang)
  const adminFee = Math.round(((loanType === "CASH" ? amount : Math.max(0, amount - dp)) * adminPct) / 100);
  const financed = loanType === "CASH" ? amount : Math.max(0, amount - dp + payoff);
  const goodsMax = loanType === "GOODS" ? rule?.maxAmount ?? null : null;
  const cashReceived = amount - adminFee - payoff;
  const estPerMonth = tenorMonths > 0 ? Math.round(financed / tenorMonths) : 0;

  // Validasi real-time
  const errors: string[] = [];
  if (rule?.mode === "BLOCKED") errors.push(rule.reason ?? "Pengajuan belum diizinkan.");
  if (!amount || amount <= 0) errors.push("Nominal wajib diisi.");
  if (loanType === "CASH" && rule && rule.mode !== "BLOCKED") {
    if (amount > cashMax) errors.push(`Melebihi plafon ${formatRupiah(cashMax)} (kurang ${formatRupiah(amount - cashMax)}).`);
    if (amount > 0 && cashReceived <= 0) errors.push("Nominal terlalu kecil: setelah admin dan pelunasan pinjaman lama tidak ada dana yang diterima.");
  }
  if (loanType === "GOODS" && dp >= amount && amount > 0) errors.push("Uang muka harus lebih kecil dari harga barang.");
  if (loanType === "GOODS" && goodsMax !== null && rule?.mode !== "BLOCKED" && amount - dp > goodsMax) errors.push(`Melebihi batas pembiayaan ${formatRupiah(goodsMax)} (SOP Pasal 4).`);
  const tenorError =
    tenorMonths < 1 || tenorMonths > maxTenor
      ? `Tenor 1–${maxTenor} bulan${elig?.contractEndDate ? " (dibatasi sisa masa kerja/kontrak)" : ""}.`
      : null;
  const productUrlError =
    loanType === "GOODS" && productUrl.trim() && !normalizeProductUrl(productUrl)
      ? "Tautan tidak valid. Salin alamat lengkap dari browser, diawali https://"
      : null;
  const canSubmit = !!rule && errors.length === 0 && !tenorError && !productUrlError;

  const estMonthlyInstallments = loans
    .filter((l) => l.status === "DICAIRKAN")
    .reduce((s, l) => {
      const next = l.installments.find((i) => i.status === "PENDING" || i.status === "PARTIAL");
      return s + (next ? next.amount - next.paidAmount : 0);
    }, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: loanType,
          amount,
          tenorMonths,
          goodsName: loanType === "GOODS" ? goodsName : undefined,
          productUrl: loanType === "GOODS" && productUrl.trim() ? productUrl.trim() : undefined,
          downPayment: loanType === "GOODS" ? downPayment : 0,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error || "Gagal mengajukan pinjaman" });
        return;
      }
      setMsg({ type: "ok", text: `Pengajuan ${data.loan.loanNumber} berhasil dikirim ke Verifikatur.` });
      setGoodsName("");
      setProductUrl("");
      setNotes("");
      await loadData();
    } finally {
      setSubmitting(false);
    }
  }

  if (showCard && statement) {
    return <KartuAnggota member={statement} onClose={() => setShowCard(false)} />;
  }

  if (showStatement && statement) {
    return (
      <EStatement
        member={statement}
        settings={settings}
        memberId={memberId}
        onClose={() => setShowStatement(false)}
      />
    );
  }

  return (
    <div className="space-y-5">
      {fotoUrl && (
        <div className="no-print h-28 sm:h-36 rounded-2xl overflow-hidden card-box">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fotoUrl} alt="Foto koperasi" className="w-full h-full object-cover" style={{ objectPosition: "center 30%" }} />
        </div>
      )}
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <MemberPhotoEditor memberId={memberId} name={memberName ?? ""} canEdit size={60}
          title={<div className="text-sm font-semibold">Assalamu&apos;alaikum{memberName ? `, ${memberName}` : ""}</div>} />
        <div className="flex flex-wrap gap-2">
          {onOpen && (
            <button
              onClick={() => onOpen("sukarela")}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer surface-box"
              title="Ajukan perubahan atau penghentian potongan simpanan sukarela ke Bendahara"
            >
              Ubah Simpanan Sukarela
            </button>
          )}
          <button
            onClick={() => openStatement(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer surface-box"
          >
            Kartu Anggota
          </button>
          <button
            onClick={() => openStatement()}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            e-Statement (Cetak / PDF)
          </button>
          {settings.adArtDocumentUrl ? (
            <a
              href="/api/ad-art"
              target="_blank"
              rel="noopener"
              className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box"
            >
              Unduh AD/ART (PDF)
            </a>
          ) : (
            <span className="px-3 py-1.5 rounded-lg text-xs surface-box" style={{ color: "var(--muted)" }}>
              AD/ART belum diunggah pengurus
            </span>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <StatCard icon={PiggyBank} label="Total Simpanan" value={formatRupiah(totalSaving)} sub="Pokok + Wajib + Sukarela" />
        <StatCard icon={HandCoins} tone="info" label="Sisa Pinjaman" value={formatRupiah(activeCashRemaining)} sub={`Plafon efektif ${formatRupiah(plafon?.effectivePlafon ?? 0)}`} />
        <StatCard
          icon={Gauge}
          tone="success"
          label={elig?.CASH.mode === "RENEWAL" ? "Batas Pinjaman Ulang" : "Sisa Batas Pinjaman"}
          value={plafonLoading && !elig ? "…" : elig?.CASH.mode === "BLOCKED" ? "—" : formatRupiah(cashMax)}
          sub={
            elig?.CASH.mode === "BLOCKED"
              ? "Belum bisa mengajukan (lihat form)"
              : plafon
                ? `SOP: ${plafon.group === "ASN" ? "ASN" : "PPNPN/outsourcing"} maks ${formatRupiah(plafon.maxNominalPlafon)}`
                : undefined
          }
        />
        <StatCard
          icon={CalendarClock}
          tone="warning"
          label="Estimasi Potongan Gaji / Bulan"
          value={formatRupiah(mandatorySaving + voluntarySaving + estMonthlyInstallments)}
          sub={`Wajib ${formatRupiah(mandatorySaving)}${elig?.monthly.positionName ? ` (${elig.monthly.positionName})` : ""} + Sukarela ${formatRupiah(voluntarySaving)} + Cicilan`}
        />
      </div>

      {/* Savings Breakdown */}
      <div className="grid grid-cols-3 gap-2 md:gap-3">
        {["POKOK", "WAJIB", "SUKARELA"].map((t) => {
          const acc = savings.find((s) => s.type === t);
          return (
            <div key={t} className="surface-box rounded-xl p-2.5 md:p-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-0.5 text-xs">
              <span className="font-semibold"><span className="hidden md:inline">Simpanan </span>{t.charAt(0) + t.slice(1).toLowerCase()}</span>
              <span className="font-bold text-[13px] md:text-sm tabular-nums">{formatRupiah(acc?.balance ?? 0)}</span>
            </div>
          );
        })}
      </div>

      {/* Loan Application + Active Loans */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <form onSubmit={handleSubmit} className="order-2 lg:order-1 lg:col-span-3 card-box rounded-xl p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3" style={{ borderBottom: "1px solid var(--border)" }}>
            <div>
              <h2 className="font-semibold text-sm">
                {rule?.mode === "RENEWAL" ? "Perbarui Pinjaman" : "Ajukan Pinjaman Baru"}
              </h2>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Maks 1 pinjaman + 1 pembiayaan • tenor maks {maxTenor} bulan
                {elig?.employmentType === "OUTSOURCING" && elig.contractEndDate
                  ? ` (kontrak s.d. ${formatDateId(elig.contractEndDate)})`
                  : ""}
              </p>
            </div>
            <div className="flex gap-1 p-1 rounded-lg surface-box">
              <button
                type="button"
                onClick={() => setLoanType("CASH")}
                className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                style={
                  loanType === "CASH"
                    ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" }
                    : { color: "var(--muted)" }
                }
              >
                Pinjaman (uang)
              </button>
              <button
                type="button"
                onClick={() => setLoanType("GOODS")}
                className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                style={
                  loanType === "GOODS"
                    ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" }
                    : { color: "var(--muted)" }
                }
              >
                Pembiayaan (barang)
              </button>
            </div>
          </div>

          {rule?.mode === "BLOCKED" && (
            <div className="text-xs px-3 py-2 rounded-lg font-medium" role="alert" style={{ backgroundColor: "color-mix(in srgb, var(--error) 10%, transparent)", color: "var(--error)" }}>
              {rule.reason}
            </div>
          )}
          {rule?.mode === "RENEWAL" && rule.renewal && (
            <div className="text-xs px-3 py-2 rounded-lg" style={{ backgroundColor: "color-mix(in srgb, var(--info) 10%, transparent)", color: "var(--info)" }}>
              <strong>Pembaruan pinjaman.</strong> {rule.renewal.loanNumber} sudah {rule.renewal.paidCount} dari {rule.renewal.tenorMonths} cicilan lunas.
              Sisa {formatRupiah(rule.renewal.remaining)} akan dilunasi otomatis dari pinjaman baru
              {loanType === "CASH" ? " (dana yang diterima berkurang sebesar itu)." : " (digabung ke kewajiban barang baru)."}
              {" "}Angka final dihitung ulang saat pencairan.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
                {loanType === "CASH" ? "Nominal Pinjaman (Rp)" : "Harga Barang (Rp)"}
              </label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                min={100000}
                step={100000}
                required
                className="w-full px-3 py-2 rounded-lg text-sm"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
              />
              {errors
                .filter((e) => e !== rule?.reason)
                .map((e) => (
                  <p key={e} className="text-xs mt-1 font-medium" style={{ color: "var(--error)" }} role="alert">{e}</p>
                ))}
              {loanType === "CASH" && rule && rule.mode !== "BLOCKED" && errors.length === 0 && (
                <p className="text-xs mt-1 font-medium" style={{ color: "var(--success)" }}>
                  ✓ Dalam batas plafon {formatRupiah(cashMax)}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
                Tenor (Bulan)
              </label>
              <input
                type="number"
                value={tenorMonths}
                onChange={(e) => setTenorMonths(Number(e.target.value))}
                min={1}
                max={maxTenor}
                required
                className="w-full px-3 py-2 rounded-lg text-sm"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
              />
              {tenorError && (
                <p className="text-xs mt-1 font-medium" style={{ color: "var(--error)" }} role="alert">{tenorError}</p>
              )}
            </div>
          </div>

          {loanType === "CASH" && plafon && rule?.mode === "NEW" && (
            <div className="rounded-lg p-3 text-xs space-y-1 surface-box" aria-live="polite">
              <div className="font-semibold">Perhitungan Batas Pinjaman (SOP Pasal 3)</div>
              <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Batas {plafon.group === "ASN" ? "ASN (PNS/CPNS/PPPK)" : "PPNPN/outsourcing"}</span><span className="tabular-nums">{formatRupiah(plafon.maxNominalPlafon)}</span></div>
              {plafon.savingMultiplier > 0 && (
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Dibatasi simpanan × {plafon.savingMultiplier}</span><span className="tabular-nums">{formatRupiah(plafon.plafonBySaving)}</span></div>
              )}
              <div className="flex justify-between font-medium"><span>Batas efektif</span><span className="tabular-nums">{formatRupiah(plafon.effectivePlafon)}</span></div>
              <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>− Sisa pokok pinjaman berjalan</span><span className="tabular-nums">{formatRupiah(plafon.outstandingPrincipal)}</span></div>
              {plafon.inProcessPrincipal > 0 && (
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>− Pengajuan masih diproses</span><span className="tabular-nums">{formatRupiah(plafon.inProcessPrincipal)}</span></div>
              )}
              <div className="flex justify-between font-bold pt-1" style={{ borderTop: "1px solid var(--border)" }}><span>Sisa plafon</span><span className="tabular-nums">{formatRupiah(plafon.remainingPlafon)}</span></div>
            </div>
          )}

          {loanType === "GOODS" && (
            <div className="space-y-3">
              <div
                className="text-xs px-3 py-2 rounded-lg"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--info) 10%, transparent)",
                  color: "var(--info)",
                }}
              >
                <strong>Pembiayaan:</strong> koperasi membelikan barang dari toko/vendor lalu menyerahkannya kepada anggota. Cicilan = nilai pembiayaan ÷ tenor.
                Biaya jasa {adminPct}% dari nilai pembiayaan dibayar <strong>satu kali</strong> saat pencairan (atau dipotong gaji bulan pertama), tidak ditambahkan ke cicilan.
                {goodsMax !== null && <> Batas pembiayaan Anda {formatRupiah(goodsMax)}.</>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
                    Nama / Spesifikasi Barang
                  </label>
                  <input
                    type="text"
                    value={goodsName}
                    onChange={(e) => setGoodsName(e.target.value)}
                    required
                    placeholder="Contoh: Laptop Kerja 14 inch"
                    className="w-full px-3 py-2 rounded-lg text-sm"
                    style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
                    Uang Muka / DP (Rp)
                  </label>
                  <input
                    type="number"
                    value={downPayment}
                    onChange={(e) => setDownPayment(Number(e.target.value))}
                    min={0}
                    step={100000}
                    className="w-full px-3 py-2 rounded-lg text-sm"
                    style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="productUrl" className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
                  Link / Tautan Barang di Toko Online (Opsional)
                </label>
                <input
                  id="productUrl"
                  type="url"
                  inputMode="url"
                  value={productUrl}
                  onChange={(e) => setProductUrl(e.target.value)}
                  maxLength={1000}
                  placeholder="https://www.tokopedia.com/... atau https://shopee.co.id/..."
                  aria-invalid={!!productUrlError}
                  aria-describedby="productUrl-help"
                  className="w-full px-3 py-2 rounded-lg text-sm"
                  style={{
                    backgroundColor: "var(--bg)",
                    border: `1px solid ${productUrlError ? "var(--error)" : "var(--border)"}`,
                    color: "var(--text)",
                  }}
                />
                {productUrlError ? (
                  <p id="productUrl-help" className="text-xs mt-1 font-medium" style={{ color: "var(--error)" }} role="alert">
                    {productUrlError}
                  </p>
                ) : (
                  <p id="productUrl-help" className="text-xs mt-1" style={{ color: "var(--muted)" }}>
                    {productUrl.trim() && normalizeProductUrl(productUrl) ? (
                      <>
                        ✓ Bendahara akan membeli barang dari{" "}
                        <a href={normalizeProductUrl(productUrl)!} target="_blank" rel="noopener noreferrer nofollow" className="underline" style={{ color: "var(--primary)" }}>
                          {productUrlHost(normalizeProductUrl(productUrl)!)}
                        </a>
                        . Isi Harga Beli sesuai harga di tautan (termasuk ongkir bila ada).
                      </>
                    ) : (
                      "Tempel tautan produk bila ingin KSP membelikan barang tertentu dari marketplace/toko online."
                    )}
                  </p>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
              Catatan Keperluan (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Keterangan singkat pengajuan"
              className="w-full px-3 py-2 rounded-lg text-sm"
              style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
            />
          </div>

          <div className="rounded-lg p-3.5 space-y-2 text-xs surface-box" aria-live="polite">
            {loanType === "CASH" ? (
              <>
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Nominal pinjaman (kewajiban)</span><span className="font-semibold tabular-nums">{formatRupiah(amount)}</span></div>
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Biaya administrasi ({adminPct}%, dipotong di awal)</span><span className="font-semibold tabular-nums" style={{ color: "var(--warning)" }}>− {formatRupiah(adminFee)}</span></div>
                {payoff > 0 && (
                  <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Pelunasan {rule?.renewal?.loanNumber}</span><span className="font-semibold tabular-nums" style={{ color: "var(--warning)" }}>− {formatRupiah(payoff)}</span></div>
                )}
                <div className="flex justify-between pt-2" style={{ borderTop: "1px solid var(--border)" }}>
                  <span className="font-semibold">Dana yang diterima</span>
                  <span className="font-bold text-sm tabular-nums" style={{ color: "var(--accent)" }}>{formatRupiah(Math.max(0, cashReceived))}</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Harga barang</span><span className="font-semibold tabular-nums">{formatRupiah(amount)}</span></div>
                {dp > 0 && <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Uang muka</span><span className="font-semibold tabular-nums">− {formatRupiah(dp)}</span></div>}
                {payoff > 0 && (
                  <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Sisa {rule?.renewal?.loanNumber} digabung</span><span className="font-semibold tabular-nums">+ {formatRupiah(payoff)}</span></div>
                )}
                <div className="flex justify-between pt-2" style={{ borderTop: "1px solid var(--border)" }}>
                  <span className="font-semibold">Total pembiayaan (dicicil)</span>
                  <span className="font-bold text-sm tabular-nums" style={{ color: "var(--accent)" }}>{formatRupiah(financed)}</span>
                </div>
                <div className="flex justify-between"><span style={{ color: "var(--muted)" }}>Biaya jasa ({adminPct}%, dibayar sekali — tidak dicicil)</span><span className="font-semibold tabular-nums" style={{ color: "var(--warning)" }}>{formatRupiah(adminFee)}</span></div>
              </>
            )}
            <div className="flex justify-between">
              <span style={{ color: "var(--muted)" }}>Cicilan per bulan (potong gaji)</span>
              <span className="font-semibold tabular-nums">{formatRupiah(estPerMonth)} × {tenorMonths} bln</span>
            </div>
          </div>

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

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !canSubmit}
              className="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
            >
              {submitting ? "Mengirim..." : "Kirim Pengajuan Pinjaman"}
            </button>
          </div>
        </form>

        {/* Active & Recent Loans */}
        <div className="order-1 lg:order-2 lg:col-span-2 card-box rounded-xl p-4 md:p-5 space-y-3">
          <h2 className="font-semibold text-sm pb-3" style={{ borderBottom: "1px solid var(--border)" }}>
            Pinjaman &amp; Angsuran Saya ({loans.length})
          </h2>
          {loans.length === 0 && (
            <p className="text-xs" style={{ color: "var(--muted)" }}>Belum ada riwayat pengajuan pinjaman.</p>
          )}
          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {loans.map((l) => {
              const paidCount = l.installments.filter((i) => i.status === "PAID").length;
              const pct = l.tenorMonths > 0 ? Math.round((paidCount / l.tenorMonths) * 100) : 0;
              return (
                <div
                  key={l.id}
                  className="p-3.5 rounded-lg space-y-2"
                  style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {l.loanNumber} ({l.type === "CASH" ? "Pinjaman" : `Pembiayaan: ${l.goodsName || "barang"}`})
                    </span>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                      style={{
                        backgroundColor: "color-mix(in srgb, var(--primary) 14%, transparent)",
                        color: "var(--primary)",
                      }}
                    >
                      {l.status}
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: "var(--muted)" }}>
                    Pokok Kewajiban: {formatRupiah(l.principalAmount)} • Tenor: {l.tenorMonths} bln
                  </div>
                  {l.productUrl && normalizeProductUrl(l.productUrl) && (
                    <a
                      href={normalizeProductUrl(l.productUrl)!}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="text-xs underline break-all"
                      style={{ color: "var(--primary)" }}
                    >
                      🔗 Tautan barang ({productUrlHost(l.productUrl)})
                    </a>
                  )}
                  {l.status === "DICAIRKAN" && (
                    <>
                      <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: "var(--surface)" }}>
                        <div className="h-2 rounded-full" style={{ width: `${pct}%`, backgroundColor: "var(--accent)" }} />
                      </div>
                      <div className="flex justify-between text-xs">
                        <span style={{ color: "var(--muted)" }}>
                          Angsuran {paidCount} / {l.tenorMonths} Lunas
                        </span>
                        <span className="font-semibold tabular-nums">Sisa {formatRupiah(l.remainingPrincipal)}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                        <span style={{ color: "var(--muted)" }}>
                          Lunasi sekarang: <strong className="tabular-nums" style={{ color: "var(--text)" }}>{formatRupiah(payoffTotal(l))}</strong>
                          {payoffTotal(l) > l.remainingPrincipal && " (termasuk admin barang 5%)"}
                        </span>
                        {l.payoffRequestedAt ? (
                          <span className="flex items-center gap-2">
                            <span className="font-medium" style={{ color: "var(--warning)" }}>Pelunasan diajukan {formatDateId(l.payoffRequestedAt)}</span>
                            <button type="button" disabled={payoffBusy === l.id} onClick={() => submitPayoffRequest(l, true)} className="underline cursor-pointer" style={{ color: "var(--muted)" }}>
                              Batalkan
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={payoffBusy === l.id}
                            onClick={() => submitPayoffRequest(l)}
                            className="px-2.5 py-1 rounded-md font-medium cursor-pointer surface-box disabled:opacity-50"
                          >
                            Ajukan Pelunasan
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {l.paidOffAt && (
                    <div className="text-xs" style={{ color: "var(--success)" }}>
                      Dilunasi dipercepat {formatDateId(l.paidOffAt)} ({l.paidOffRef})
                    </div>
                  )}
                  {l.status === "DITOLAK" && l.rejectionReason && (
                    <div className="text-xs" style={{ color: "var(--error)" }}>Alasan: {l.rejectionReason}</div>
                  )}
                  {l.installments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedLoanId(expandedLoanId === l.id ? null : l.id)}
                      className="text-xs underline cursor-pointer"
                      style={{ color: "var(--primary)" }}
                    >
                      {expandedLoanId === l.id ? "Tutup Jadwal Angsuran" : "Lihat Jadwal Angsuran"}
                    </button>
                  )}
                  {expandedLoanId === l.id && (
                    <div className="mt-2 space-y-1 text-[11px] max-h-40 overflow-y-auto pt-2" style={{ borderTop: "1px solid var(--border)" }}>
                      {l.installments.map((inst) => (
                        <div key={inst.id} className="flex justify-between">
                          <span>
                            #{inst.installmentNo} ({formatDateId(inst.dueDate)})
                          </span>
                          <span className="tabular-nums">
                            {formatRupiah(inst.amount)} — <strong>{inst.status}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
