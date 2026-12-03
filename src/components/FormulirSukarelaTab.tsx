"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import type { SessionUser } from "@/lib/roles";
import { buildVoluntaryStatement, periodLabel } from "@/lib/voluntary-text";
import KopSurat from "./KopSurat";
import { BrandingToggles, DocStamp, useDocBranding } from "./DocBranding";
import SignaturePad, { type SignaturePadHandle } from "./SignaturePad";

interface Req {
  id: string;
  docNumber: string;
  memberId: string;
  requestType: "SET" | "STOP";
  monthlyAmount: number;
  previousAmount: number;
  effectivePeriod: string;
  statementText: string;
  memberSignature: string;
  signedAt: string;
  contentHash: string;
  status: string;
  reviewerName: string | null;
  reviewerSignature: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  member: { memberNumber: string; fullName: string; employeeId: string; department: string; monthlyVoluntarySaving: number };
}
interface MemberOpt {
  id: string;
  memberNumber: string;
  fullName: string;
  employeeId: string;
  status: string;
  monthlyVoluntarySaving: number;
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const nextPeriod = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const thisPeriod = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/** Formulir pernyataan & persetujuan potongan simpanan sukarela, bertanda tangan anggota dan Bendahara. */
export default function FormulirSukarelaTab({ user, settings }: { user: SessionUser; settings: Record<string, string> }) {
  const isBendahara = user.roles.includes("BENDAHARA");
  const canOnBehalf = isBendahara || user.roles.includes("SEKRETARIS");
  const [requests, setRequests] = useState<Req[]>([]);
  const [members, setMembers] = useState<MemberOpt[]>([]);
  const [memberId, setMemberId] = useState(user.memberId ?? "");
  const [requestType, setRequestType] = useState<"SET" | "STOP">("SET");
  const [amount, setAmount] = useState(100000);
  const [period, setPeriod] = useState(nextPeriod());
  const [agree, setAgree] = useState(false);
  const [hasInk, setHasInk] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState<Req | null>(null);
  const [approving, setApproving] = useState<Req | null>(null);
  const [approverInk, setApproverInk] = useState(false);
  const sigRef = useRef<SignaturePadHandle>(null);
  const approverRef = useRef<SignaturePadHandle>(null);

  async function load() {
    const r = await fetch("/api/voluntary-requests");
    if (r.ok) setRequests((await r.json()).requests);
  }
  useEffect(() => {
    load();
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list: MemberOpt[] = (d?.members ?? []).filter((m: MemberOpt) => m.status === "ACTIVE");
        setMembers(list);
        if (!user.memberId && list[0]) setMemberId(list[0].id);
      });
  }, [user.memberId]);

  const member = members.find((m) => m.id === memberId);
  const statement = useMemo(
    () =>
      member
        ? buildVoluntaryStatement({
            coopName: settings.coopName || "KSP Syariah",
            fullName: member.fullName,
            memberNumber: member.memberNumber,
            employeeId: member.employeeId,
            requestType,
            monthlyAmount: requestType === "STOP" ? 0 : amount,
            previousAmount: member.monthlyVoluntarySaving,
            effectivePeriod: period,
          })
        : "",
    [member, requestType, amount, period, settings.coopName]
  );

  const errors: string[] = [];
  if (requestType === "SET" && (amount < 10000 || amount % 1000 !== 0)) errors.push("Nominal minimal Rp 10.000, kelipatan Rp 1.000.");
  if (requestType === "SET" && member && amount === member.monthlyVoluntarySaving) errors.push("Nominal sama dengan potongan saat ini.");
  if (requestType === "STOP" && member && member.monthlyVoluntarySaving === 0) errors.push("Tidak ada potongan sukarela yang berjalan.");
  if (period < thisPeriod()) errors.push("Bulan mulai tidak boleh sebelum bulan ini.");
  const canSubmit = !!member && errors.length === 0 && agree && hasInk && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const signature = sigRef.current?.toDataURL();
    if (!signature) return setMsg({ type: "err", text: "Tanda tangan belum terekam." });
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/voluntary-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId, requestType, monthlyAmount: requestType === "STOP" ? 0 : amount, effectivePeriod: period, signature, agree }),
      });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      setMsg({ type: "ok", text: `Formulir ${d.request.docNumber} terkirim dan menunggu persetujuan Bendahara.` });
      sigRef.current?.clear();
      setAgree(false);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function review(r: Req, action: "APPROVE" | "REJECT") {
    let note: string | undefined;
    let signature: string | undefined;
    if (action === "REJECT") {
      const n = window.prompt("Alasan penolakan:");
      if (!n) return;
      note = n;
    } else {
      signature = approverRef.current?.toDataURL() ?? undefined;
      if (!signature) return setMsg({ type: "err", text: "Tanda tangan Bendahara belum terekam." });
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/voluntary-requests/${r.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note, signature }) });
      const d = await res.json();
      if (!res.ok) return setMsg({ type: "err", text: d.error });
      setApproving(null);
      await load();
      setMsg({ type: "ok", text: `Formulir ${r.docNumber} ${action === "APPROVE" ? "disetujui" : "ditolak"}.` });
    } finally {
      setBusy(false);
    }
  }

  if (printing) return <SuratPernyataan req={printing} settings={settings} onClose={() => setPrinting(null)} />;

  const badge = (s: string) => {
    const c = s === "DISETUJUI" ? "success" : s === "DITOLAK" ? "error" : "warning";
    return <span className="px-2 py-0.5 rounded-full text-[11px] font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${c}) 14%, transparent)`, color: `var(--${c})` }}>{s}</span>;
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div className="text-xs px-3 py-2 rounded-lg font-medium" role="status" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <form onSubmit={submit} className="lg:col-span-3 card-box rounded-xl p-5 space-y-4 text-xs">
          <div>
            <h2 className="font-semibold text-sm">Formulir Pernyataan Simpanan Sukarela</h2>
            <p style={{ color: "var(--muted)" }}>Mulai, ubah, atau hentikan potongan simpanan sukarela bulanan. Ditandatangani anggota, disetujui Bendahara.</p>
          </div>

          {canOnBehalf && (
            <label className="block">
              <span style={{ color: "var(--muted)" }}>Anggota {user.memberId ? "(bisa diisi untuk anggota lain yang hadir)" : "yang hadir & menandatangani"}</span>
              <select value={memberId} onChange={(e) => setMemberId(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.memberNumber} — {m.fullName} (sukarela saat ini {formatRupiah(m.monthlyVoluntarySaving)})</option>
                ))}
              </select>
            </label>
          )}
          {!canOnBehalf && member && <p>Potongan sukarela Anda saat ini: <strong>{formatRupiah(member.monthlyVoluntarySaving)}</strong> / bulan</p>}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span style={{ color: "var(--muted)" }}>Jenis pengajuan</span>
              <select value={requestType} onChange={(e) => setRequestType(e.target.value as "SET" | "STOP")} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
                <option value="SET">Mulai / ubah nominal</option>
                <option value="STOP">Hentikan potongan</option>
              </select>
            </label>
            {requestType === "SET" && (
              <label className="block">
                <span style={{ color: "var(--muted)" }}>Nominal per bulan (Rp)</span>
                <input type="number" min={10000} step={5000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
              </label>
            )}
            <label className="block">
              <span style={{ color: "var(--muted)" }}>Mulai berlaku bulan</span>
              <input type="month" min={thisPeriod()} value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
            </label>
          </div>
          {errors.map((e) => <p key={e} role="alert" style={{ color: "var(--error)" }}>{e}</p>)}

          {statement && (
            <div className="rounded-lg p-3 surface-box leading-relaxed" aria-live="polite">
              <div className="font-semibold mb-1">Isi pernyataan yang akan ditandatangani:</div>
              {statement}
            </div>
          )}

          <label className="flex items-start gap-2">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
            <span>Saya telah membaca dan menyetujui pernyataan di atas, dan tanda tangan di bawah ini adalah tanda tangan saya sendiri.</span>
          </label>

          <SignaturePad ref={sigRef} label="Tanda tangan anggota" onChange={setHasInk} />

          <button type="submit" disabled={!canSubmit} className="w-full py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            {busy ? "Mengirim..." : "Tandatangani & Kirim Formulir"}
          </button>
        </form>

        <div className="lg:col-span-2 card-box rounded-xl p-5 space-y-3 text-xs">
          <h3 className="font-semibold text-sm">{canOnBehalf || user.roles.some((r) => r !== "ANGGOTA") ? "Daftar Formulir" : "Formulir Saya"} ({requests.length})</h3>
          {requests.length === 0 && <p style={{ color: "var(--muted)" }}>Belum ada formulir.</p>}
          <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
            {requests.map((r) => (
              <div key={r.id} className="p-3 rounded-lg space-y-1" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{r.docNumber}</span>
                  {badge(r.status)}
                </div>
                <div>{r.member.memberNumber} — {r.member.fullName}</div>
                <div style={{ color: "var(--muted)" }}>
                  {r.requestType === "STOP" ? "Hentikan" : `${formatRupiah(r.previousAmount)} → ${formatRupiah(r.monthlyAmount)}`} • mulai {periodLabel(r.effectivePeriod)} • ditandatangani {formatDateId(r.signedAt)}
                </div>
                {r.reviewNote && <div style={{ color: "var(--error)" }}>Catatan: {r.reviewNote}</div>}
                <div className="flex flex-wrap gap-1 pt-1">
                  <button onClick={() => setPrinting(r)} className="px-2 py-1 rounded surface-box cursor-pointer">Lihat / Cetak Surat</button>
                  {isBendahara && r.status === "DIAJUKAN" && r.memberId !== user.memberId && (
                    <>
                      <button onClick={() => { setApproving(r); setApproverInk(false); }} className="px-2 py-1 rounded cursor-pointer font-semibold" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Setujui</button>
                      <button onClick={() => review(r, "REJECT")} className="px-2 py-1 rounded cursor-pointer" style={{ backgroundColor: "color-mix(in srgb, var(--error) 14%, transparent)", color: "var(--error)" }}>Tolak</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {approving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} role="dialog" aria-modal="true" aria-labelledby="approve-title" onClick={() => setApproving(null)}>
          <div className="card-box rounded-xl p-5 w-full max-w-md space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <h2 id="approve-title" className="font-semibold text-sm">Setujui {approving.docNumber}</h2>
            <p>{approving.member.fullName}: {approving.requestType === "STOP" ? "hentikan potongan" : `${formatRupiah(approving.monthlyAmount)} / bulan`} mulai {periodLabel(approving.effectivePeriod)}.</p>
            <SignaturePad ref={approverRef} label={`Tanda tangan Bendahara (${user.fullName})`} onChange={setApproverInk} />
            <div className="flex justify-end gap-2">
              <button onClick={() => setApproving(null)} className="px-3 py-1.5 rounded-lg surface-box cursor-pointer">Batal</button>
              <button disabled={!approverInk || busy} onClick={() => review(approving, "APPROVE")} className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                Tandatangani & Setujui
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SuratPernyataan({ req, settings, onClose }: { req: Req; settings: Record<string, string>; onClose: () => void }) {
  const nip = req.member.employeeId.startsWith("BELUM-NIP") ? "-" : req.member.employeeId;
  const { stampUrl } = useDocBranding();
  return (
    <div className="space-y-3">
      <div className="flex justify-end items-center gap-2 no-print">
        <BrandingToggles className="mr-auto" />
        <button onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">← Kembali</button>
        <button onClick={() => window.print()} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Cetak / Simpan PDF</button>
      </div>
      <div className="card-box rounded-xl p-8 max-w-3xl mx-auto text-sm space-y-4" style={{ backgroundColor: "#fff", color: "#000" }}>
        <div style={{ display: "block" }}>
          <KopSurat settings={settings} />
        </div>
        <div className="text-center no-print" style={{ borderBottom: "3px double #000", paddingBottom: 8 }}>
          <div className="font-bold uppercase">{settings.coopName || "KSP Syariah"}</div>
          <div className="text-xs">{settings.coopAddress}</div>
        </div>
        <div className="text-center">
          <div className="font-bold uppercase underline">Surat Pernyataan dan Persetujuan Potongan Simpanan Sukarela</div>
          <div className="text-xs">Nomor: {req.docNumber}</div>
        </div>
        <table className="text-sm" style={{ border: "none" }}>
          <tbody>
            {[
              ["Nama", req.member.fullName],
              ["Nomor Anggota", req.member.memberNumber],
              ["NIP", nip],
              ["Jenis", req.requestType === "STOP" ? "Penghentian potongan" : "Mulai / perubahan potongan"],
              ["Potongan sebelumnya", formatRupiah(req.previousAmount) + " / bulan"],
              ["Potongan baru", req.requestType === "STOP" ? "Rp 0 (dihentikan)" : formatRupiah(req.monthlyAmount) + " / bulan"],
              ["Mulai berlaku", periodLabel(req.effectivePeriod)],
            ].map(([k, v]) => (
              <tr key={k}>
                <td className="pr-3 py-0.5 align-top" style={{ border: "none", width: 170 }}>{k}</td>
                <td className="py-0.5" style={{ border: "none" }}>: {v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="leading-relaxed text-justify">{req.statementText}</p>
        <p>Demikian pernyataan ini saya buat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>
        <div className="grid grid-cols-2 gap-8 text-center pt-4">
          <div className="ttd-cell">
            <div>Menyetujui,</div>
            <div>Bendahara</div>
            {req.reviewerSignature && req.status !== "DITOLAK" && <DocStamp url={stampUrl} />}
            <div className="h-24 flex items-center justify-center">
              {req.reviewerSignature ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={req.reviewerSignature} alt={`Tanda tangan ${req.reviewerName}`} className="max-h-24" />
              ) : (
                <span className="text-xs" style={{ color: "#888" }}>{req.status === "DITOLAK" ? "DITOLAK" : "(menunggu persetujuan)"}</span>
              )}
            </div>
            <div className="font-semibold underline">{req.reviewerName ?? "............................"}</div>
            {req.reviewedAt && <div className="text-xs">{formatDateId(req.reviewedAt)}</div>}
          </div>
          <div>
            <div>{formatDateId(req.signedAt)}</div>
            <div>Yang membuat pernyataan,</div>
            <div className="h-24 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={req.memberSignature} alt={`Tanda tangan ${req.member.fullName}`} className="max-h-24" />
            </div>
            <div className="font-semibold underline">{req.member.fullName}</div>
          </div>
        </div>
        <div className="text-[10px] pt-4" style={{ borderTop: "1px solid #ccc", color: "#555" }}>
          Dokumen elektronik. Status: {req.status}. Kode verifikasi: {req.contentHash.slice(0, 16).toUpperCase()} (SHA-256). Ditandatangani secara digital pada {new Date(req.signedAt).toLocaleString("id-ID")}.
        </div>
      </div>
    </div>
  );
}
