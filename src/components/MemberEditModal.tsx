"use client";

import { useState } from "react";
import { EXIT_REASON_INFO, PLANNED_EXIT_REASONS } from "@/lib/memberStatus";
import { formatRupiah } from "@/lib/format";
import { MemberPhotoEditor } from "./MemberPhoto";

export interface PositionOption {
  code: string;
  name: string;
  mandatorySaving: number;
  isActive: boolean;
}

export interface EditableMember {
  id: string;
  photoV?: string | null;
  memberNumber: string;
  employeeId: string;
  payrollGroup: string | null;
  fullName: string;
  department: string;
  phone: string | null;
  status: string;
  employmentType: string;
  positionCode: string | null;
  contractEndDate: string | null;
  plannedExitReason?: string | null;
  monthlyVoluntarySaving: number;
}

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

/** Ubah data kepegawaian. Sekretaris: semua kolom. Bendahara: jabatan & sukarela bulanan saja. */
export default function MemberEditModal({
  member,
  positions,
  fullAccess,
  onClose,
  onSaved,
  onPhotoChange,
}: {
  member: EditableMember;
  positions: PositionOption[];
  fullAccess: boolean;
  onClose: () => void;
  onSaved: (msg: string) => void;
  onPhotoChange?: (v: string | null) => void;
}) {
  const [fullName, setFullName] = useState(member.fullName);
  const [employeeId, setEmployeeId] = useState(member.employeeId.startsWith("BELUM-NIP") ? "" : member.employeeId);
  const [payrollGroup, setPayrollGroup] = useState(member.payrollGroup ?? "");
  const [department, setDepartment] = useState(member.department);
  const [phone, setPhone] = useState(member.phone ?? "");
  const [status, setStatus] = useState(member.status === "LEAVE" ? "LEAVE" : "ACTIVE");
  const [employmentType, setEmploymentType] = useState(member.employmentType);
  const [positionCode, setPositionCode] = useState(member.positionCode ?? "");
  const [contractEndDate, setContractEndDate] = useState(member.contractEndDate ? member.contractEndDate.slice(0, 10) : "");
  const [voluntary, setVoluntary] = useState(member.monthlyVoluntarySaving);
  const [plannedReason, setPlannedReason] = useState(member.plannedExitReason ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const contractMissing = employmentType === "OUTSOURCING" && !contractEndDate;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const body = fullAccess
        ? {
            fullName,
            ...(employeeId.trim() ? { employeeId } : {}),
            payrollGroup: payrollGroup || null,
            department,
            phone,
            status,
            employmentType,
            positionCode: positionCode || null,
            contractEndDate: contractEndDate || null,
            plannedExitReason: contractEndDate ? plannedReason || (employmentType === "ASN" ? "PENSIUN" : "KONTRAK_BERAKHIR") : null,
            monthlyVoluntarySaving: voluntary,
          }
        : { positionCode: positionCode || null, monthlyVoluntarySaving: voluntary };
      const res = await fetch(`/api/members/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await res.json();
      if (!res.ok) {
        setErr(d.error || "Gagal menyimpan");
        return;
      }
      onSaved(`Data ${member.memberNumber} ${fullName} diperbarui. Berlaku pada perhitungan potongan berikutnya.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="edit-member-title">
      <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="card-box rounded-xl p-5 w-full max-w-lg space-y-3 shadow-lg max-h-[90vh] overflow-y-auto">
        <h2 id="edit-member-title" className="font-semibold text-sm">Ubah Data Pegawai — {member.memberNumber}</h2>
        <MemberPhotoEditor memberId={member.id} name={member.fullName} photoV={member.photoV ?? null} canEdit={fullAccess} size={72} onChange={onPhotoChange} />
        {!fullAccess && (
          <p className="text-xs" style={{ color: "var(--muted)" }}>Bendahara dapat mengubah jabatan (simpanan wajib) dan simpanan sukarela bulanan. Data lain diubah oleh Sekretaris.</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="block sm:col-span-2">
            <span style={{ color: "var(--muted)" }}>Nama lengkap</span>
            <input disabled={!fullAccess} value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>NIP {member.employeeId.startsWith("BELUM-NIP") ? "(belum diisi)" : ""}</span>
            <input disabled={!fullAccess} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} placeholder="NIP pegawai" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Kanal pembayaran gaji</span>
            <select disabled={!fullAccess} value={payrollGroup} onChange={(e) => setPayrollGroup(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
              <option value="">—</option>
              {["BSI", "BRI", "MANDIRI", "OUTSOURCING", "TRANSFER"].map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Unit kerja</span>
            <input disabled={!fullAccess} value={department} onChange={(e) => setDepartment(e.target.value)} required className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>No HP</span>
            <input disabled={!fullAccess} value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Jenis pegawai</span>
            <select disabled={!fullAccess} value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
              <option value="ASN">ASN (PNS/CPNS/PPPK)</option>
              <option value="PPNPN">PPNPN</option>
              <option value="OUTSOURCING">Outsourcing</option>
            </select>
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Status</span>
            <select disabled={!fullAccess} value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
              <option value="ACTIVE">Aktif</option>
              <option value="LEAVE">Cuti (tidak dipotong gaji)</option>
            </select>
          </label>
          {(
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span style={{ color: "var(--muted)" }}>Akhir masa kerja / rencana keluar ({employmentType === "OUTSOURCING" ? "wajib" : "opsional"}; cicilan tidak boleh melewati tanggal ini)</span>
                <input type="date" disabled={!fullAccess} value={contractEndDate} onChange={(e) => setContractEndDate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={{ ...inputStyle, borderColor: contractMissing ? "var(--error)" : "var(--border)" }} />
                {contractMissing && <span className="text-[11px]" style={{ color: "var(--error)" }}>Wajib diisi untuk pegawai outsourcing.</span>}
              </label>
              <label className="block">
                <span style={{ color: "var(--muted)" }}>Yang terjadi pada tanggal itu</span>
                <select disabled={!fullAccess || !contractEndDate} value={plannedReason || (employmentType === "ASN" ? "PENSIUN" : "KONTRAK_BERAKHIR")} onChange={(e) => setPlannedReason(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
                  {PLANNED_EXIT_REASONS.map((r) => <option key={r} value={r}>{EXIT_REASON_INFO[r].long}</option>)}
                </select>
                <span className="text-[11px]" style={{ color: "var(--muted)" }}>Ditampilkan sebagai &quot;Akan pensiun/mutasi&quot; 6 bulan sebelumnya dan diingatkan ke pengurus.</span>
              </label>
            </div>
          )}
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Jabatan (menentukan simpanan wajib)</span>
            <select value={positionCode} onChange={(e) => setPositionCode(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
              <option value="">— Belum diisi (pakai nominal default) —</option>
              {positions.filter((p) => p.isActive || p.code === member.positionCode).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} — {formatRupiah(p.mandatorySaving)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span style={{ color: "var(--muted)" }}>Simpanan sukarela bulanan (Rp)</span>
            <input type="number" min={0} step={5000} value={voluntary} onChange={(e) => setVoluntary(Math.max(0, Number(e.target.value) || 0))} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} />
          </label>
        </div>
        {err && (
          <div className="text-xs px-3 py-2 rounded-lg font-medium" role="alert" style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}>
            {err}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">Batal</button>
          <button type="submit" disabled={busy || (fullAccess && contractMissing)} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
            {busy ? "Menyimpan..." : "Simpan"}
          </button>
        </div>
      </form>
    </div>
  );
}
