"use client";

import { formatRupiah, formatDateId } from "@/lib/format";
import { BrandingToggles, DocStamp, KopLogo, OnBehalf, useDocBranding } from "./DocBranding";

export interface PerjanjianLoan {
  loanNumber: string;
  type: string;
  goodsName: string | null;
  goodsPrice?: number;
  downPayment?: number;
  principalAmount: number;
  adminFeeAmount: number;
  adminFeePercent: number;
  adminFeePaidAt: string | null;
  disbursedAmount: number;
  payoffAmount: number;
  tenorMonths: number;
  status: string;
  appliedAt: string;
  disbursedAt?: string | null;
  supplierName?: string | null;
  verificationNote?: string | null;
  approvedOnBehalf?: string | null;
  verifiedOnBehalf?: string | null;
  disbursedOnBehalf?: string | null;
  installments?: Array<{ installmentNo: number; dueDate: string; amount: number }>;
  member: { memberNumber: string; employeeId: string; fullName: string; department: string; employmentType?: string };
}

const SATUAN = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];
/** Terbilang bahasa Indonesia (untuk kuitansi). */
export function terbilang(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${terbilang(n - 10)} belas`;
  if (n < 100) return `${terbilang(Math.floor(n / 10))} puluh ${terbilang(n % 10)}`.trim();
  if (n < 200) return `seratus ${terbilang(n - 100)}`.trim();
  if (n < 1000) return `${terbilang(Math.floor(n / 100))} ratus ${terbilang(n % 100)}`.trim();
  if (n < 2000) return `seribu ${terbilang(n - 1000)}`.trim();
  if (n < 1_000_000) return `${terbilang(Math.floor(n / 1000))} ribu ${terbilang(n % 1000)}`.trim();
  if (n < 1_000_000_000) return `${terbilang(Math.floor(n / 1_000_000))} juta ${terbilang(n % 1_000_000)}`.trim();
  return `${terbilang(Math.floor(n / 1_000_000_000))} miliar ${terbilang(n % 1_000_000_000)}`.trim();
}
const rupiahTerbilang = (n: number) => {
  const t = terbilang(n).replace(/\s+/g, " ");
  return `${t.charAt(0).toUpperCase()}${t.slice(1)} rupiah`;
};

function Sign({ role, name, stamp, onBehalf }: { role: string; name?: string; stamp?: string | null; onBehalf?: string | null }) {
  return (
    <div className="ttd-cell" style={{ textAlign: "center" }}>
      <div>{role}</div>
      <DocStamp url={stamp ?? null} />
      <div style={{ height: 64 }} />
      <div style={{ fontWeight: 600, textDecoration: name ? "underline" : undefined }}>{name || "(..................................)"}</div>
      <OnBehalf text={onBehalf} />
    </div>
  );
}

/**
 * Surat Perjanjian Pinjaman/Pembiayaan + Kuitansi (SOP Pasal 5.6: pencairan wajib dilengkapi kuitansi
 * dan perjanjian yang berisikan lama dan besarnya angsuran).
 */
export default function PerjanjianPinjaman({ loan, settings, onClose }: { loan: PerjanjianLoan; settings: Record<string, string>; onClose: () => void }) {
  const coop = settings.coopName || "Koperasi";
  const { logoUrl, stampUrl } = useDocBranding();
  const isCash = loan.type === "CASH";
  const jenis = isCash ? "Pinjaman" : "Pembiayaan";
  const inst = loan.installments ?? [];
  const monthly = inst[0]?.amount ?? Math.ceil(loan.principalAmount / Math.max(1, loan.tenorMonths));
  const first = inst[0]?.dueDate;
  const last = inst[inst.length - 1]?.dueDate;
  const nonAsn = loan.member.employmentType === "PPNPN" || loan.member.employmentType === "OUTSOURCING";
  const sumber = nonAsn ? "gaji" : "tunjangan kinerja";
  const financed = (loan.goodsPrice ?? 0) - (loan.downPayment ?? 0);
  const today = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  const cell = { padding: "3px 6px", verticalAlign: "top" as const };

  function doPrint() {
    document.body.classList.add("printing-doc");
    const done = () => {
      document.body.classList.remove("printing-doc");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} role="dialog" aria-modal="true" aria-labelledby="perjanjian-title">
      <div className="w-full max-w-3xl space-y-3">
        <div className="flex justify-end items-center gap-2 no-print">
          <BrandingToggles className="mr-auto rounded-lg px-3 py-1.5 surface-box" />
          <button onClick={doPrint} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            Cetak / Simpan PDF
          </button>
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">
            Tutup
          </button>
        </div>

        <div className="print-doc rounded-xl p-8 text-[13px] leading-relaxed" style={{ backgroundColor: "#fff", color: "#000" }}>
          <div className={`kop-surat${logoUrl ? " has-logo" : ""}`}>
            <KopLogo url={logoUrl} />
            <h1>{coop}</h1>
            <p>{settings.coopAddress || ""}</p>
            <p>{settings.coopLegalNumber || ""}</p>
          </div>
          <div style={{ textAlign: "center", marginBottom: 14 }}>
            <div id="perjanjian-title" style={{ fontWeight: 700, fontSize: 15, textTransform: "uppercase" }}>Surat Perjanjian {jenis}</div>
            <div>Nomor: {loan.loanNumber}</div>
          </div>

          <p>Pada hari ini, {today}, yang bertanda tangan di bawah ini:</p>
          <table style={{ margin: "8px 0", borderCollapse: "collapse" }}>
            <tbody>
              <tr><td style={cell}>1.</td><td style={cell}>Ketua {coop}, selanjutnya disebut <strong>PIHAK PERTAMA</strong>;</td></tr>
              <tr>
                <td style={cell}>2.</td>
                <td style={cell}>
                  Nama <strong>{loan.member.fullName}</strong>, NIP/NIK {loan.member.employeeId}, No. Anggota {loan.member.memberNumber}, unit kerja {loan.member.department}, selanjutnya disebut <strong>PIHAK KEDUA</strong>.
                </td>
              </tr>
            </tbody>
          </table>
          <p>Kedua pihak sepakat mengadakan perjanjian {jenis.toLowerCase()} dengan ketentuan sebagai berikut:</p>

          <ol style={{ paddingLeft: 20, listStyle: "decimal" }} className="space-y-1.5">
            {isCash ? (
              <li>
                PIHAK PERTAMA memberikan pinjaman kepada PIHAK KEDUA sebesar <strong>{formatRupiah(loan.principalAmount)}</strong> ({rupiahTerbilang(loan.principalAmount)}).
                Biaya administrasi {loan.adminFeePercent}% sebesar {formatRupiah(loan.adminFeeAmount)} dipotong satu kali saat pencairan
                {loan.payoffAmount > 0 && <>, bersama pelunasan sisa pinjaman sebelumnya {formatRupiah(loan.payoffAmount)}</>}, sehingga dana yang diterima PIHAK KEDUA sebesar <strong>{formatRupiah(loan.disbursedAmount)}</strong>.
              </li>
            ) : (
              <li>
                PIHAK PERTAMA membelikan barang <strong>{loan.goodsName}</strong>
                {loan.supplierName ? <> dari {loan.supplierName}</> : null} untuk PIHAK KEDUA dengan nilai pembiayaan <strong>{formatRupiah(financed || loan.principalAmount - loan.payoffAmount)}</strong>
                {(loan.downPayment ?? 0) > 0 && <> (harga {formatRupiah(loan.goodsPrice ?? 0)} dikurangi uang muka {formatRupiah(loan.downPayment ?? 0)})</>}
                {loan.payoffAmount > 0 && <>, ditambah sisa pembiayaan sebelumnya {formatRupiah(loan.payoffAmount)}</>}, sehingga kewajiban PIHAK KEDUA sebesar <strong>{formatRupiah(loan.principalAmount)}</strong>.
                Biaya jasa {loan.adminFeePercent}% sebesar {formatRupiah(loan.adminFeeAmount)} dibayar satu kali {loan.adminFeePaidAt ? "pada saat pencairan" : "melalui potongan penghasilan bulan pertama"} dan tidak menambah kewajiban.
              </li>
            )}
            <li>
              PIHAK KEDUA wajib mengembalikan {jenis.toLowerCase()} dalam <strong>{loan.tenorMonths} kali angsuran</strong> sebesar <strong>{formatRupiah(monthly)}</strong> per bulan
              {first && last ? <>, mulai {formatDateId(first)} sampai dengan {formatDateId(last)}</> : null}.
            </li>
            <li>
              Angsuran dibayar dengan pemotongan langsung dari {sumber} PIHAK KEDUA setiap bulan oleh Bendahara kantor, dan PIHAK KEDUA dengan ini memberi kuasa atas pemotongan tersebut.
            </li>
            <li>PIHAK KEDUA dapat melunasi sisa {jenis.toLowerCase()} lebih cepat sewaktu-waktu. {jenis} ulang hanya dapat diajukan setelah ketentuan jumlah angsuran terpenuhi dan sisa {jenis.toLowerCase()} sebelumnya dilunasi.</li>
            <li>Apabila PIHAK KEDUA berhenti/pindah tugas atau masa kerjanya berakhir sebelum {jenis.toLowerCase()} lunas, sisa kewajiban diperhitungkan dengan simpanan PIHAK KEDUA dan/atau wajib dilunasi sebelum keluar.</li>
            <li>PIHAK KEDUA menyatakan {jenis.toLowerCase()} ini tidak menggunakan nama pegawai lain.</li>
            <li>
              Perjanjian ini dibuat berdasarkan ketentuan simpan pinjam {coop} {isCash ? "Pasal 3, 5, dan 6" : "Pasal 4, 5, dan 6"}
              {isCash
                ? "; biaya administrasi merupakan biaya yang dikeluarkan kepada peminjam."
                : "; barang dibeli oleh koperasi lalu diserahkan kepada PIHAK KEDUA, dan biaya jasa merupakan bagian keuntungan koperasi."}
            </li>
            <li>Hal-hal yang belum diatur dalam perjanjian ini mengikuti Anggaran Dasar, Anggaran Rumah Tangga, dan ketentuan simpan pinjam {coop}.</li>
          </ol>
          {loan.verificationNote && <p style={{ marginTop: 8, fontSize: 12 }}>Catatan verifikasi: {loan.verificationNote}{loan.verifiedOnBehalf ? ` (${loan.verifiedOnBehalf})` : ""}</p>}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 16, marginTop: 28 }}>
            <Sign role="PIHAK KEDUA (Peminjam)" name={loan.member.fullName} />
            <Sign role="Mengesahkan, Subkoordinator Keuangan / Bendahara" />
            <Sign role={`PIHAK PERTAMA, ${loan.approvedOnBehalf ? "a.n. " : ""}Ketua ${coop}`} stamp={stampUrl} onBehalf={loan.approvedOnBehalf} />
          </div>

          <div className="page-break" />
          <div style={{ marginTop: 36, border: "1.5px solid #000", padding: 18 }}>
            <div style={{ textAlign: "center", fontWeight: 700, fontSize: 15, letterSpacing: 2 }}>KUITANSI</div>
            <div style={{ textAlign: "center", marginBottom: 10 }}>No. {loan.loanNumber}</div>
            <table style={{ borderCollapse: "collapse", width: "100%" }}>
              <tbody>
                {isCash ? (
                  <>
                    <tr><td style={{ ...cell, width: 170 }}>Telah terima dari</td><td style={cell}>: {coop}</td></tr>
                    <tr><td style={cell}>Uang sejumlah</td><td style={cell}>: <strong>{formatRupiah(loan.disbursedAmount)}</strong></td></tr>
                    <tr><td style={cell}>Terbilang</td><td style={cell}>: <em>{rupiahTerbilang(loan.disbursedAmount)}</em></td></tr>
                    <tr><td style={cell}>Untuk pembayaran</td><td style={cell}>: Pencairan pinjaman {loan.loanNumber} sebesar {formatRupiah(loan.principalAmount)} dikurangi biaya administrasi {formatRupiah(loan.adminFeeAmount)}{loan.payoffAmount > 0 ? ` dan pelunasan pinjaman lama ${formatRupiah(loan.payoffAmount)}` : ""}</td></tr>
                  </>
                ) : (
                  <>
                    <tr><td style={{ ...cell, width: 170 }}>Telah terima dari</td><td style={cell}>: {coop}</td></tr>
                    <tr><td style={cell}>Berupa</td><td style={cell}>: Barang <strong>{loan.goodsName}</strong> senilai {formatRupiah(financed || loan.principalAmount)}</td></tr>
                    <tr><td style={cell}>Terbilang</td><td style={cell}>: <em>{rupiahTerbilang(financed || loan.principalAmount)}</em></td></tr>
                    <tr><td style={cell}>Untuk</td><td style={cell}>: Pembiayaan {loan.loanNumber}, dikembalikan {loan.tenorMonths} kali angsuran {formatRupiah(monthly)}/bulan</td></tr>
                  </>
                )}
              </tbody>
            </table>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 20 }}>
              <Sign role="Yang menyerahkan, Bendahara Koperasi" stamp={stampUrl} onBehalf={loan.disbursedOnBehalf} />
              <Sign role={`${today} — Yang menerima`} name={loan.member.fullName} />
            </div>
          </div>
          {!isCash && loan.adminFeeAmount > 0 && loan.adminFeePaidAt && (
            <div style={{ marginTop: 16, border: "1px dashed #000", padding: 14, fontSize: 12 }}>
              <strong>Bukti pembayaran jasa pembiayaan:</strong> diterima dari {loan.member.fullName} sebesar {formatRupiah(loan.adminFeeAmount)} ({rupiahTerbilang(loan.adminFeeAmount)}) untuk jasa pembiayaan {loan.loanNumber}.
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 10 }}>
                <div />
                <Sign role="Bendahara Koperasi" stamp={stampUrl} onBehalf={loan.disbursedOnBehalf} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
