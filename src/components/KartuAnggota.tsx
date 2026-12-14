"use client";

import { useEffect, useMemo, useState } from "react";
import { useDocBranding } from "./DocBranding";
import { memberPhotoUrl } from "./MemberPhoto";
import { memberStatusInfo } from "@/lib/memberStatus";
import { formatRupiah } from "@/lib/format";

export interface CardMember {
  id: string;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department?: string | null;
  status: string;
  exitReason?: string | null;
  exitDate?: string | null;
  exitNote?: string | null;
  contractEndDate?: string | null;
  plannedExitReason?: string | null;
  employmentType?: string | null;
  position?: { name: string } | null;
  savingAccounts: Array<{ type: string; balance: number }>;
  loans: Array<{
    id: string;
    loanNumber: string;
    type: string;
    goodsName?: string | null;
    principalAmount: number;
    remainingPrincipal: number;
    tenorMonths: number;
    status: string;
    installments: Array<{ amount: number; status: string }>;
  }>;
}

interface CardMeta {
  issuedAt: string;
  city: string;
  coopName: string;
  coopAddress: string;
  ketuaName: string | null;
  verifyUrl: string;
  qrSvg: string;
}

const SAVING_LABEL: Record<string, string> = { POKOK: "Pokok", WAJIB: "Wajib", SUKARELA: "Sukarela" };
const SAVING_ORDER = ["POKOK", "WAJIB", "SUKARELA"];
const longDate = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "2-digit", month: "2-digit", year: "numeric" });
const ymd = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
const cleanName = (n: string) => n.replace(/\(.*?\)/g, "").trim();

/** Garis guilloche (seperti pengaman KTP/SIM) — SVG deterministik, tanpa gambar eksternal. */
function Guilloche({ color, opacity }: { color: string; opacity: number }) {
  const paths = useMemo(() => {
    const out: string[] = [];
    for (let k = 0; k < 9; k++) {
      let d = "";
      for (let x = 0; x <= 860; x += 6) {
        const y = 270 + Math.sin(x / (38 + k * 3) + k) * (70 + k * 12) * Math.cos(x / 210 + k * 0.7);
        d += `${x === 0 ? "M" : "L"}${x},${y.toFixed(1)}`;
      }
      out.push(d);
    }
    return out;
  }, []);
  return (
    <svg className="absolute inset-0 w-full h-full" viewBox="0 0 856 540" preserveAspectRatio="none" aria-hidden>
      <defs>
        <pattern id="ka-micro" width="150" height="34" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)">
          <text x="0" y="20" fontSize="11" fontWeight="700" letterSpacing="2" fill={color} opacity={opacity * 0.9}>KSP SYARIAH ·</text>
        </pattern>
        <radialGradient id="ka-rosette">
          <stop offset="0" stopColor={color} stopOpacity={opacity * 1.6} />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="856" height="540" fill="url(#ka-micro)" />
      <circle cx="610" cy="300" r="190" fill="url(#ka-rosette)" />
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={color} strokeWidth="1.1" opacity={opacity} />
      ))}
      {Array.from({ length: 24 }, (_, i) => (
        <ellipse key={`r${i}`} cx="610" cy="300" rx="150" ry="58" fill="none" stroke={color} strokeWidth="0.9" opacity={opacity}
          transform={`rotate(${i * 7.5} 610 300)`} />
      ))}
    </svg>
  );
}

function CardFront({ m, meta, photoV, logoUrl }: { m: CardMember; meta: CardMeta | null; photoV: string | null; logoUrl: string | null }) {
  const coop = meta?.coopName ?? "";
  const address = meta?.coopAddress ?? "";
  const info = memberStatusInfo(m);
  const statusText = info.detail && info.isMember ? `${info.label} (${info.detail})` : info.label;
  return (
    <div className="ka-card ka-front">
      <Guilloche color="#1d4f91" opacity={0.09} />
      <div className="ka-front-band" />
      <div className="relative h-full flex flex-col" style={{ padding: "3.2mm 4mm 3mm" }}>
        <header className="flex items-center gap-[2.5mm]">
          <div className="ka-logo">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt="Logo koperasi" className="w-full h-full object-contain" />
            ) : (
              <span>KSP</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="ka-coop">{!coop || /^koperasi/i.test(coop) ? coop : `KOPERASI ${coop}`}</div>
            {address && <div className="ka-addr">{address}</div>}
          </div>
        </header>
        <div className="ka-title">KARTU TANDA ANGGOTA</div>
        <div className="flex gap-[3.5mm] flex-1 min-h-0">
          <div className="ka-photo">
            {photoV ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={memberPhotoUrl(m.id, photoV)} alt={`Foto ${cleanName(m.fullName)}`} className="w-full h-full object-cover" />
            ) : (
              <svg viewBox="0 0 40 50" className="w-full h-full" aria-hidden>
                <rect width="40" height="50" fill="#e6edf7" />
                <circle cx="20" cy="18" r="8" fill="#a9bad3" />
                <path d="M5 50c0-10 7-16 15-16s15 6 15 16z" fill="#a9bad3" />
              </svg>
            )}
          </div>
          <div className="flex-1 min-w-0 flex flex-col">
            <dl className="ka-fields">
              <dt>NIP</dt><dd>{m.employeeId || "—"}</dd>
              <dt>No. Anggota</dt><dd className="ka-strong">{m.memberNumber}</dd>
              <dt>Nama</dt><dd className="ka-strong">{cleanName(m.fullName)}</dd>
              <dt>Status</dt><dd>{statusText}</dd>
            </dl>
            <div className="mt-auto flex items-end justify-end gap-[2mm]">
              <div className="ka-sign">
                <div>{meta ? `${meta.city ? `${meta.city}, ` : ""}${longDate(meta.issuedAt)}` : "…"}</div>
                <div className="ka-sign-em">Ditandatangani secara elektronik oleh</div>
                <div className="ka-sign-role">Ketua Koperasi</div>
                {meta?.ketuaName && <div className="ka-sign-name">{meta.ketuaName}</div>}
              </div>
              <div className="ka-hex" title={meta?.verifyUrl}>
                <svg viewBox="0 0 100 115.5" className="absolute inset-0 w-full h-full" aria-hidden>
                  <polygon points="50,1.5 98.5,29.4 98.5,86.1 50,114 1.5,86.1 1.5,29.4" fill="#fff" stroke="#1d4f91" strokeWidth="3" />
                </svg>
                {meta && <div className="ka-qr" dangerouslySetInnerHTML={{ __html: meta.qrSvg }} />}
                <span className="ka-hex-label">TTE</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!info.isMember && <div className="ka-void">TIDAK BERLAKU</div>}
    </div>
  );
}

function CardBack({ m, meta }: { m: CardMember; meta: CardMeta | null }) {
  const savings = SAVING_ORDER.map((t) => ({ t, v: m.savingAccounts.filter((a) => a.type === t).reduce((s, a) => s + a.balance, 0) }));
  const totalSaving = savings.reduce((s, x) => s + x.v, 0);
  const maxSaving = Math.max(1, ...savings.map((x) => x.v));
  const loans = m.loans.filter((l) => l.status === "DICAIRKAN");
  const totalDebt = loans.reduce((s, l) => s + l.remainingPrincipal, 0);
  const mrzName = cleanName(m.fullName).toUpperCase().replace(/[^A-Z ]/g, "").trim().split(/\s+/);
  const mrz = `KSP<${m.memberNumber.replace(/[^A-Z0-9]/gi, "").toUpperCase()}<<${[mrzName.slice(-1)[0] ?? "", ...mrzName.slice(0, -1)].join("<")}`.padEnd(40, "<").slice(0, 40);
  const mrz2 = `${(m.employeeId || "").replace(/\D/g, "").padEnd(18, "<").slice(0, 18)}<${meta ? ymd(meta.issuedAt) : "<<<<<<<<"}<<${loans.length}<${savings.filter((s) => s.v > 0).length}`.padEnd(40, "<").slice(0, 40);

  return (
    <div className="ka-card ka-back">
      <div className="ka-grid" />
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 856 540" aria-hidden>
        {[["M18,60 L18,18 L60,18"], ["M796,18 L838,18 L838,60"], ["M18,480 L18,522 L60,522"], ["M796,522 L838,522 L838,480"]].map(([d], i) => (
          <path key={i} d={d} fill="none" stroke="#22d3ee" strokeWidth="3" opacity="0.9" />
        ))}
        <circle cx="742" cy="150" r="70" fill="none" stroke="#22d3ee" strokeWidth="1" opacity="0.25" strokeDasharray="4 6" />
        <circle cx="742" cy="150" r="48" fill="none" stroke="#f472b6" strokeWidth="1" opacity="0.25" />
      </svg>
      <div className="relative h-full flex flex-col ka-mono" style={{ padding: "3.4mm 4.4mm 2.6mm" }}>
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-[2mm]">
            <div className="ka-chip" aria-hidden />
            <div>
              <div className="ka-back-title">DATA KEUANGAN ANGGOTA</div>
              <div className="ka-back-sub">{m.memberNumber} · PER {meta ? shortDate(meta.issuedAt) : "—"}</div>
            </div>
          </div>
          <div className="ka-pill">{loans.length ? `${loans.length} PINJAMAN AKTIF` : "TANPA PINJAMAN"}</div>
        </header>

        <div className="grid grid-cols-2 gap-[3mm] mt-[2.2mm] flex-1 min-h-0">
          <section>
            <div className="ka-sec">▸ SIMPANAN</div>
            {savings.map((s) => (
              <div key={s.t} className="ka-row">
                <div className="flex justify-between"><span className="ka-dim">{SAVING_LABEL[s.t]}</span><span>{formatRupiah(s.v)}</span></div>
                <div className="ka-bar"><span style={{ width: `${(s.v / maxSaving) * 100}%` }} /></div>
              </div>
            ))}
            <div className="ka-total flex justify-between"><span>TOTAL</span><span>{formatRupiah(totalSaving)}</span></div>
          </section>
          <section className="min-w-0">
            <div className="ka-sec ka-sec-pink">▸ PINJAMAN</div>
            {loans.length === 0 && <div className="ka-dim" style={{ fontSize: "1.9mm" }}>Tidak ada pinjaman berjalan.</div>}
            {loans.slice(0, 2).map((l) => {
              const live = l.installments.filter((i) => i.status !== "CANCELLED");
              const paid = live.filter((i) => i.status === "PAID").length;
              const tenor = live.length || l.tenorMonths;
              const next = live.find((i) => i.status !== "PAID");
              return (
                <div key={l.id} className="ka-row">
                  <div className="flex justify-between gap-[1.2mm]"><span className="ka-dim truncate min-w-0">{l.loanNumber}</span><span className="shrink-0">{formatRupiah(l.remainingPrincipal)}</span></div>
                  <div className="ka-bar ka-bar-pink"><span style={{ width: `${tenor ? (paid / tenor) * 100 : 0}%` }} /></div>
                  <div className="flex justify-between ka-dim" style={{ fontSize: "1.6mm" }}>
                    <span>{l.type === "GOODS" ? "barang" : "tunai"} · angsuran {paid}/{tenor}</span>
                    <span>{next ? `${formatRupiah(next.amount)}/bln` : "lunas"}</span>
                  </div>
                </div>
              );
            })}
            {loans.length > 2 && <div className="ka-dim" style={{ fontSize: "1.6mm" }}>+{loans.length - 2} pinjaman lain</div>}
            {loans.length > 0 && <div className="ka-total ka-total-pink flex justify-between"><span>SISA</span><span>{formatRupiah(totalDebt)}</span></div>}
          </section>
        </div>

        <div className="ka-note">Saldo per tanggal cetak. Saldo terkini: Portal Anggota. Kartu ini milik koperasi; bila ditemukan, mohon kembalikan.</div>
        <div className="ka-mrz">
          <div>{mrz}</div>
          <div>{mrz2}</div>
        </div>
      </div>
    </div>
  );
}

/** Kartu Tanda Anggota ukuran KTP (85,6 × 54 mm): sisi depan + belakang, siap cetak. */
export default function KartuAnggota({ member, photoV, onClose }: { member: CardMember; photoV?: string | null; onClose: () => void }) {
  const { anyLogoUrl } = useDocBranding();
  const [meta, setMeta] = useState<CardMeta | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(photoV ?? null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/members/${member.id}/card`, { signal: ctrl.signal })
      .then(async (r) => (r.ok ? setMeta(await r.json()) : setErr((await r.json().catch(() => ({}))).error || "Gagal menerbitkan kartu")))
      .catch(() => {});
    if (photoV === undefined) {
      fetch(`/api/members/${member.id}/photo?check=1`, { signal: ctrl.signal })
        .then(async (r) => (r.ok ? setPhoto((await r.json()).v ?? null) : null))
        .catch(() => {});
    }
    return () => ctrl.abort();
  }, [member.id, photoV]);

  function print() {
    document.body.classList.add("printing-doc", "printing-card");
    const done = () => {
      document.body.classList.remove("printing-doc", "printing-card");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  return (
    <div className="space-y-4">
      <div className="card-box rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <div className="font-semibold text-sm">Kartu Tanda Anggota — {cleanName(member.fullName)}</div>
          <div className="text-xs" style={{ color: "var(--muted)" }}>
            Ukuran KTP (85,6 × 54 mm). Cetak pada kertas tebal, gunting, lalu lipat/laminasi bolak-balik. QR dapat dipindai untuk memeriksa keaslian & status terkini.
          </div>
          {err && <div className="text-xs mt-1" style={{ color: "var(--danger)" }}>{err}</div>}
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">← Kembali</button>
          <button onClick={print} disabled={!meta} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            Cetak / Simpan PDF
          </button>
        </div>
      </div>
      <div className="print-doc ka-sheet">
        <div className="ka-side">
          <div className="ka-side-label no-print">Depan</div>
          <CardFront m={member} meta={meta} photoV={photo} logoUrl={anyLogoUrl} />
        </div>
        <div className="ka-side">
          <div className="ka-side-label no-print">Belakang</div>
          <CardBack m={member} meta={meta} />
        </div>
        <div className="ka-cutnote print-only">Gunting mengikuti garis tepi kartu. Dicetak {meta ? shortDate(meta.issuedAt) : ""}.</div>
      </div>
    </div>
  );
}
