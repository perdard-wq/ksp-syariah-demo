"use client";

import { useEffect, useMemo, useState } from "react";
import { formatDateId, formatRupiah } from "@/lib/format";
import { rowsToMigrationItems } from "@/lib/migration-columns";
import MemberEditModal, { type PositionOption } from "./MemberEditModal";
import SaldoAwalModal from "./SaldoAwalModal";
import MemberExitModal from "./MemberExitModal";
import CashAccountSelect from "./CashAccountSelect";
import type { AppRole } from "@/lib/auth";
import MemberStatusBadge from "./MemberStatusBadge";
import { MemberAvatar } from "./MemberPhoto";
import KartuAnggota, { type CardMember } from "./KartuAnggota";
import { STATUS_GROUPS, memberStatusInfo, type StatusGroup } from "@/lib/memberStatus";

interface SavTx {
  id: string;
  direction: string;
  amount: number;
  description: string;
  occurredAt: string;
  reversalOfId: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  savingAccount: { type: string; member: { memberNumber: string; fullName: string } };
}

interface MemberRow {
  id: string;
  photoV?: string | null;
  memberNumber: string;
  employeeId: string;
  fullName: string;
  department: string;
  phone: string | null;
  status: string;
  employmentType: string;
  positionCode: string | null;
  position: { code: string; name: string; mandatorySaving: number } | null;
  contractEndDate: string | null;
  monthlyVoluntarySaving: number;
  payrollGroup: string | null;
  exitReason: string | null;
  exitDate?: string | null;
  exitNote?: string | null;
  plannedExitReason?: string | null;
  savingAccounts: Array<{ type: string; balance: number }>;
  loans: Array<{ id: string; type: string; remainingPrincipal: number }>;
}

export default function AnggotaSimpananTab({ userRoles }: { userRoles: AppRole[] }) {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [subTab, setSubTab] = useState<"list" | "saving" | "migration">("list");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Form tambah anggota
  const [memberNumber, setMemberNumber] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [fullName, setFullName] = useState("");
  const [department, setDepartment] = useState("");
  const [newEmployment, setNewEmployment] = useState<"ASN" | "PPNPN" | "OUTSOURCING">("ASN");
  const [newPosition, setNewPosition] = useState("");
  const [newContractEnd, setNewContractEnd] = useState("");
  const [newVoluntary, setNewVoluntary] = useState(0);
  const [positions, setPositions] = useState<PositionOption[]>([]);
  const [editing, setEditing] = useState<MemberRow | null>(null);
  const [openingFor, setOpeningFor] = useState<MemberRow | null>(null);
  const [card, setCard] = useState<{ member: CardMember; photoV: string | null } | null>(null);
  const [exiting, setExiting] = useState<MemberRow | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ANGGOTA" | "SEMUA" | StatusGroup>("ANGGOTA");
  const groupCount = useMemo(() => {
    const c: Record<string, number> = { ANGGOTA: 0, SEMUA: members.length };
    for (const m of members) {
      const s = memberStatusInfo(m);
      c[s.group] = (c[s.group] ?? 0) + 1;
      if (s.isMember) c.ANGGOTA++;
    }
    return c;
  }, [members]);

  // Form transaksi simpanan
  const [savMemberId, setSavMemberId] = useState("");
  const [savType, setSavType] = useState<"POKOK" | "WAJIB" | "SUKARELA">("SUKARELA");
  const [savDir, setSavDir] = useState<"DEPOSIT" | "WITHDRAW">("DEPOSIT");
  const [savAmount, setSavAmount] = useState<number>(100000);
  const [savDesc, setSavDesc] = useState("Setoran simpanan sukarela");
  const [savTxs, setSavTxs] = useState<SavTx[]>([]);
  const [savAcc, setSavAcc] = useState("");

  // Import massal Excel
  const [importFileName, setImportFileName] = useState("");
  const [importItems, setImportItems] = useState<Array<Record<string, string | number>>>([]);
  const [importing, setImporting] = useState(false);

  const canManageMembers = userRoles.includes("SEKRETARIS");
  const canManageSavings = userRoles.includes("BENDAHARA");

  async function loadMembers() {
    const res = await fetch("/api/members");
    if (res.ok) {
      const data = await res.json();
      setMembers(data.members || []);
      if (data.members?.length > 0 && !savMemberId) {
        setSavMemberId(data.members[0].id);
      }
    }
  }

  useEffect(() => {
    loadMembers();
    if (canManageSavings) loadSavTxs();
    fetch("/api/positions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.positions && setPositions(d.positions));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const withdrawLocked = savDir === "WITHDRAW" && savType !== "SUKARELA";

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberNumber,
        employeeId,
        fullName,
        department,
        employmentType: newEmployment,
        positionCode: newPosition || undefined,
        contractEndDate: newContractEnd || undefined,
        monthlyVoluntarySaving: newVoluntary,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error });
      return;
    }
    setMsg({ type: "ok", text: `Anggota ${data.member.fullName} berhasil ditambahkan.` });
    setMemberNumber("");
    setEmployeeId("");
    setFullName("");
    setDepartment("");
    setNewContractEnd("");
    setNewVoluntary(0);
    await loadMembers();
  }

  async function handleSavingTx(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/savings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId: savMemberId,
        type: savType,
        direction: savDir,
        amount: savAmount,
        description: savDesc,
        cashAccountCode: savAcc || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error });
      return;
    }
    setMsg({ type: "ok", text: "Transaksi simpanan & jurnal PSAK berhasil dicatat." });
    await Promise.all([loadMembers(), loadSavTxs()]);
  }

  async function loadSavTxs() {
    const res = await fetch("/api/corrections");
    if (res.ok) setSavTxs((await res.json()).savings || []);
  }

  async function correctSaving(t: SavTx) {
    const reason = window.prompt(
      `Koreksi "${t.description}" (${formatRupiah(t.amount)}) milik ${t.savingAccount.member.fullName}?\n\nTransaksi asal TIDAK dihapus; saldo dikembalikan dengan jurnal balik dan tercatat di Audit Trail.\n\nAlasan koreksi (wajib):`,
      ""
    );
    if (reason === null) return;
    setMsg(null);
    const res = await fetch("/api/corrections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "SAVING", id: t.id, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Gagal mengoreksi transaksi" });
      return;
    }
    setMsg({ type: "ok", text: "Koreksi simpanan berhasil dicatat. Catat ulang transaksi yang benar bila perlu." });
    await Promise.all([loadMembers(), loadSavTxs()]);
  }

  async function handleExcelFile(e: React.ChangeEvent<HTMLInputElement>) {
    setMsg(null);
    setImportItems([]);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setMsg({ type: "err", text: "Format file harus .xlsx (gunakan template yang disediakan)." });
      return;
    }
    setImportFileName(file.name);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const sheet = wb.Sheets["Data Anggota"] ?? wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const items = rowsToMigrationItems(rows);
      if (items.length === 0) {
        setMsg({ type: "err", text: "Tidak ada baris data yang terbaca. Pastikan header sesuai template." });
        return;
      }
      setImportItems(items);
    } catch {
      setMsg({ type: "err", text: "File Excel tidak dapat dibaca." });
    }
  }

  async function handleMigration(e: React.FormEvent) {
    e.preventDefault();
    if (importItems.length === 0) return;
    setMsg(null);
    setImporting(true);
    try {
      const res = await fetch("/api/migration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: importItems }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: data.error });
        return;
      }
      setMsg({
        type: "ok",
        text: `Import berhasil: ${data.summary.importedMembers} anggota baru, ${data.summary.updatedMembers} anggota diperbarui, ${data.summary.importedLoans} pinjaman berjalan. Jurnal saldo awal sudah dibuat. Akun login anggota baru dibuat di menu Akun Pengguna.`,
      });
      setImportItems([]);
      setImportFileName("");
      await loadMembers();
    } finally {
      setImporting(false);
    }
  }

  async function openCard(m: MemberRow) {
    const res = await fetch(`/api/reports/member/${m.id}`);
    if (res.ok) setCard({ member: (await res.json()).member, photoV: m.photoV ?? null });
    else alert("Kartu tidak dapat dibuka.");
  }

  if (card) {
    return <KartuAnggota member={card.member} photoV={card.photoV} onClose={() => setCard(null)} />;
  }

  return (
    <div className="space-y-4">
      <div className="tab-pills">
        <button
          onClick={() => setSubTab("list")}
          className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          style={subTab === "list" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
        >
          Database Anggota ({members.length})
        </button>
        {canManageSavings && (
          <button
            onClick={() => setSubTab("saving")}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={subTab === "saving" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
          >
            Transaksi Simpanan
          </button>
        )}
        {(canManageMembers || canManageSavings) && (
          <button
            onClick={() => setSubTab("migration")}
            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            style={subTab === "migration" ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}
          >
            Import Excel / Migrasi Awal
          </button>
        )}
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

      {subTab === "list" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 card-box rounded-xl p-5 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-semibold text-sm">Daftar Anggota Koperasi</h3>
              <div className="flex flex-wrap gap-1.5 text-[11px]" role="group" aria-label="Saring status anggota">
                {[{ key: "ANGGOTA", label: "Anggota (aktif + cuti)" }, ...STATUS_GROUPS, { key: "SEMUA", label: "Semua" }].map((g) => {
                  const on = statusFilter === g.key;
                  const cnt = groupCount[g.key] ?? 0;
                  if (!cnt && !on && g.key !== "ANGGOTA" && g.key !== "SEMUA") return null;
                  return (
                    <button key={g.key} onClick={() => setStatusFilter(g.key as typeof statusFilter)} aria-pressed={on}
                      className="px-2.5 py-1 rounded-full cursor-pointer font-medium"
                      style={on ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : { border: "1px solid var(--border)" }}>
                      {g.label} <span style={{ opacity: 0.75 }}>{cnt}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="surface-box">
                <tr>
                  <th className="py-2 px-2.5">No / NIP</th>
                  <th className="py-2 px-2.5">Nama &amp; Unit</th>
                  <th className="py-2 px-2.5">Jenis / Jabatan</th>
                  <th className="py-2 px-2.5 text-right">Potongan Rutin</th>
                  <th className="py-2 px-2.5 text-right">Simpanan</th>
                  <th className="py-2 px-2.5 text-right">Sisa Pinjaman</th>
                  <th className="py-2 px-2.5 text-right">Status / Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                {members
                  .filter((m) => {
                    if (statusFilter === "SEMUA") return true;
                    const s = memberStatusInfo(m);
                    return statusFilter === "ANGGOTA" ? s.isMember : s.group === statusFilter;
                  })
                  .map((m) => {
                    const totSav = m.savingAccounts.reduce((s, a) => s + a.balance, 0);
                    const totLoan = m.loans.reduce((s, l) => s + l.remainingPrincipal, 0);
                    const active = m.status !== "INACTIVE";
                    return (
                      <tr key={m.id} style={active ? undefined : { opacity: 0.6 }}>
                        <td className="py-2.5 px-2.5">
                          <div className="font-semibold">{m.memberNumber}</div>
                          <div style={{ color: "var(--muted)" }}>{m.employeeId}</div>
                        </td>
                        <td className="py-2.5 px-2.5">
                          <div className="flex items-center gap-2.5">
                            <MemberAvatar memberId={m.id} photoV={m.photoV} name={m.fullName} size={34} />
                            <div className="min-w-0">
                              <div className="font-medium">{m.fullName}</div>
                              <div style={{ color: "var(--muted)" }}>{m.department}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5">
                          <div>{m.employmentType === "OUTSOURCING" ? "Outsourcing" : m.employmentType === "PPNPN" ? "PPNPN" : "ASN"}</div>
                          <div style={{ color: m.position ? "var(--muted)" : "var(--warning)" }}>{m.position?.name ?? "Jabatan belum diisi"}</div>
                          {m.employmentType === "OUTSOURCING" && !m.contractEndDate && (
                            <div style={{ color: "var(--error)" }}>Akhir kontrak belum diisi</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums">
                          {m.status === "INACTIVE" ? (
                            <div style={{ color: "var(--muted)" }}>tidak dipotong</div>
                          ) : (
                            <>
                              <div>W {formatRupiah(m.position?.mandatorySaving ?? 0)}</div>
                              <div style={{ color: "var(--muted)" }}>S {formatRupiah(m.monthlyVoluntarySaving)}</div>
                            </>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums font-medium">{formatRupiah(totSav)}</td>
                        <td className="py-2.5 px-2.5 text-right tabular-nums">{formatRupiah(totLoan)}</td>
                        <td className="py-2.5 px-2.5 text-right space-y-1">
                          <MemberStatusBadge member={m} />
                          {active && (canManageMembers || canManageSavings) && (
                            <div className="flex justify-end gap-1">
                              <button onClick={() => setEditing(m)} className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer">Ubah</button>
                              <button onClick={() => setOpeningFor(m)} className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer whitespace-nowrap" title="Tambah saldo awal simpanan">Saldo awal</button>
                              {canManageSavings && (
                                <button
                                  onClick={() => setExiting(m)}
                                  className="px-1.5 py-0.5 rounded text-[11px] cursor-pointer"
                                  style={{ backgroundColor: "color-mix(in srgb, var(--error) 14%, transparent)", color: "var(--error)" }}
                                >
                                  Keluar
                                </button>
                              )}
                            </div>
                          )}
                          <div className="flex justify-end">
                            <button onClick={() => openCard(m)} className="px-1.5 py-0.5 rounded text-[11px] surface-box cursor-pointer" title="Kartu Tanda Anggota (cetak)">
                              Kartu
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {canManageMembers && (
            <form onSubmit={handleAddMember} className="card-box rounded-xl p-5 space-y-3 h-fit">
              <h3 className="font-semibold text-sm">Tambah Anggota Baru (Sekretaris)</h3>
              <input
                type="text"
                placeholder="Nomor Anggota (mis. ANG-008)"
                value={memberNumber}
                onChange={(e) => setMemberNumber(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <input
                type="text"
                placeholder="NIP / NIK Pegawai"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <input
                type="text"
                placeholder="Nama Lengkap"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <input
                type="text"
                placeholder="Unit Kerja / Bagian"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-xs"
                style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
              />
              <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                Akun login dibuat di menu <strong>Akun Pengguna</strong> (username = NIP, password sementara acak).
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs">
                  <span style={{ color: "var(--muted)" }}>Jenis pegawai</span>
                  <select value={newEmployment} onChange={(e) => setNewEmployment(e.target.value as "ASN" | "PPNPN" | "OUTSOURCING")} className="mt-1 w-full px-2 py-2 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                    <option value="ASN">ASN (PNS/CPNS/PPPK)</option>
                    <option value="PPNPN">PPNPN</option>
                    <option value="OUTSOURCING">Outsourcing</option>
                  </select>
                </label>
                <label className="block text-xs">
                  <span style={{ color: "var(--muted)" }}>Jabatan</span>
                  <select value={newPosition} onChange={(e) => setNewPosition(e.target.value)} className="mt-1 w-full px-2 py-2 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                    <option value="">— pilih —</option>
                    {positions.filter((p) => p.isActive).map((p) => (
                      <option key={p.code} value={p.code}>{p.name} ({formatRupiah(p.mandatorySaving)})</option>
                    ))}
                  </select>
                </label>
              </div>
              {(
                <label className="block text-xs">
                  <span style={{ color: "var(--muted)" }}>Akhir masa kerja — kontrak/pensiun ({newEmployment === "OUTSOURCING" ? "wajib" : "opsional"})</span>
                  <input type="date" required={newEmployment === "OUTSOURCING"} value={newContractEnd} onChange={(e) => setNewContractEnd(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
                </label>
              )}
              <label className="block text-xs">
                <span style={{ color: "var(--muted)" }}>Simpanan sukarela bulanan (potong gaji, Rp)</span>
                <input type="number" min={0} step={5000} value={newVoluntary} onChange={(e) => setNewVoluntary(Math.max(0, Number(e.target.value) || 0))} className="mt-1 w-full px-3 py-2 rounded-lg text-xs" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }} />
              </label>
              <button
                type="submit"
                className="w-full py-2 rounded-lg text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
              >
                Simpan Anggota Baru
              </button>
            </form>
          )}
        </div>
      )}

      {subTab === "saving" && canManageSavings && (
        <div className="space-y-4">
        <form onSubmit={handleSavingTx} className="card-box rounded-xl p-5 max-w-xl space-y-3">
          <h3 className="font-semibold text-sm">Catat Setoran / Penarikan Simpanan (Bendahara)</h3>
          <select
            value={savMemberId}
            onChange={(e) => setSavMemberId(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-xs"
            style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
          >
            {members.filter((m) => m.status !== "INACTIVE").map((m) => (
              <option key={m.id} value={m.id}>
                {m.memberNumber} — {m.fullName}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={savType}
              onChange={(e) => setSavType(e.target.value as "POKOK" | "WAJIB" | "SUKARELA")}
              className="px-3 py-2 rounded-lg text-xs"
              style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
            >
              <option value="POKOK">Simpanan Pokok</option>
              <option value="WAJIB">Simpanan Wajib</option>
              <option value="SUKARELA">Simpanan Sukarela</option>
            </select>
            <select
              value={savDir}
              onChange={(e) => setSavDir(e.target.value as "DEPOSIT" | "WITHDRAW")}
              className="px-3 py-2 rounded-lg text-xs"
              style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
            >
              <option value="DEPOSIT">Setoran (Masuk)</option>
              <option value="WITHDRAW">Penarikan (Keluar)</option>
            </select>
          </div>
          <input
            type="number"
            value={savAmount}
            onChange={(e) => setSavAmount(Number(e.target.value))}
            min={1000}
            required
            className="w-full px-3 py-2 rounded-lg text-xs"
            style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
          />
          <input
            type="text"
            value={savDesc}
            onChange={(e) => setSavDesc(e.target.value)}
            required
            className="w-full px-3 py-2 rounded-lg text-xs"
            style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
          />
          <CashAccountSelect value={savAcc} onChange={setSavAcc} />
          {withdrawLocked && (
            <div className="text-xs px-3 py-2 rounded-lg font-medium" role="alert" style={{ backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)", color: "var(--warning)" }}>
              Simpanan Pokok/Wajib hanya bisa dicairkan saat pegawai pindah atau pensiun, lewat tombol <strong>Keluar</strong> di Database Anggota.
              Penarikan biasa hanya untuk Simpanan Sukarela.
            </div>
          )}
          <button
            type="submit"
            disabled={withdrawLocked}
            className="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            Simpan Transaksi &amp; Posting Jurnal
          </button>
        </form>

        <div className="card-box rounded-xl p-5 overflow-x-auto">
          <h3 className="font-semibold text-sm">Transaksi Simpanan Manual Terakhir</h3>
          <p className="text-xs mb-3" style={{ color: "var(--muted)" }}>
            Salah input? Klik <strong>Koreksi</strong>: transaksi asal tetap ada, sistem membuat jurnal balik dan mencatatnya di Audit Trail. Potongan payroll tidak dikoreksi di sini.
          </p>
          <table className="w-full text-left text-xs">
            <thead className="surface-box">
              <tr>
                <th className="py-2 px-2.5">Tanggal</th>
                <th className="py-2 px-2.5">Anggota</th>
                <th className="py-2 px-2.5">Keterangan</th>
                <th className="py-2 px-2.5 text-right">Nominal</th>
                <th className="py-2 px-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {savTxs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 px-2.5" style={{ color: "var(--muted)" }}>Belum ada transaksi manual.</td>
                </tr>
              )}
              {savTxs.map((t) => (
                <tr key={t.id} style={t.reversedAt ? { opacity: 0.55 } : undefined}>
                  <td className="py-2 px-2.5">{formatDateId(t.occurredAt)}</td>
                  <td className="py-2 px-2.5">
                    {t.savingAccount.member.fullName}
                    <div style={{ color: "var(--muted)" }}>{t.savingAccount.member.memberNumber} • {t.savingAccount.type}</div>
                  </td>
                  <td className="py-2 px-2.5">
                    <div style={t.reversedAt ? { textDecoration: "line-through" } : undefined}>{t.description}</div>
                    {t.reversedAt && <div className="text-[11px] font-medium" style={{ color: "var(--warning)" }}>Dikoreksi {formatDateId(t.reversedAt)}: {t.reversalReason}</div>}
                    {t.reversalOfId && <div className="text-[11px] font-medium" style={{ color: "var(--info)" }}>↺ Jurnal balik (koreksi)</div>}
                  </td>
                  <td className="py-2 px-2.5 text-right tabular-nums font-semibold" style={{ color: t.direction === "DEPOSIT" ? "var(--success)" : "var(--error)" }}>
                    {t.direction === "DEPOSIT" ? "+" : "-"} {formatRupiah(t.amount)}
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    {!t.reversedAt && !t.reversalOfId && (
                      <button type="button" onClick={() => correctSaving(t)} className="px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer">
                        Koreksi
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {editing && (
        <MemberEditModal
          member={editing}
          positions={positions}
          fullAccess={canManageMembers}
          onPhotoChange={(v) => setMembers((list) => list.map((x) => (x.id === editing.id ? { ...x, photoV: v } : x)))}
          onClose={() => setEditing(null)}
          onSaved={async (text) => {
            setEditing(null);
            setMsg({ type: "ok", text });
            await loadMembers();
          }}
        />
      )}
      {openingFor && (
        <SaldoAwalModal
          member={openingFor}
          onClose={() => setOpeningFor(null)}
          onDone={async (text) => {
            setOpeningFor(null);
            setMsg({ type: "ok", text });
            await loadMembers();
          }}
        />
      )}
      {exiting && (
        <MemberExitModal
          memberId={exiting.id}
          plannedReason={exiting.contractEndDate ? exiting.plannedExitReason ?? (exiting.employmentType === "ASN" ? "PENSIUN" : "KONTRAK_BERAKHIR") : null}
          onClose={() => setExiting(null)}
          onDone={async (text) => {
            setExiting(null);
            setMsg({ type: "ok", text });
            await loadMembers();
          }}
        />
      )}

      {subTab === "migration" && (
        <form onSubmit={handleMigration} className="card-box rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-sm">Import Massal Anggota dari Excel</h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                Anggota baru, saldo awal simpanan, dan pinjaman yang masih berjalan. Jurnal pembukaan dibuat otomatis.
              </p>
            </div>
            <a
              href="/api/migration/template"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
            >
              Download Template Excel
            </a>
          </div>

          <ol className="text-xs list-decimal pl-5 space-y-0.5" style={{ color: "var(--muted)" }}>
            <li>Unduh template, isi sheet <strong>Data Anggota</strong> mulai baris ke-2 (lihat sheet Petunjuk).</li>
            <li>Pilih file .xlsx di bawah, periksa pratinjau.</li>
            <li>Klik Impor. Jika ada baris salah, tidak ada data yang disimpan sama sekali.</li>
          </ol>

          <label className="block">
            <span className="text-xs font-medium">File Excel (.xlsx)</span>
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleExcelFile}
              className="mt-1 block w-full text-xs file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:text-xs file:font-medium file:cursor-pointer"
            />
          </label>

          {importItems.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium">
                Pratinjau {importFileName}: {importItems.length} baris
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-lg" style={{ border: "1px solid var(--border)" }}>
                <table className="w-full text-left text-xs">
                  <thead className="surface-box sticky top-0">
                    <tr>
                      <th className="py-1.5 px-2">#</th>
                      <th className="py-1.5 px-2">No Anggota</th>
                      <th className="py-1.5 px-2">NIP</th>
                      <th className="py-1.5 px-2">Nama</th>
                      <th className="py-1.5 px-2">Unit</th>
                      <th className="py-1.5 px-2 text-right">Pokok</th>
                      <th className="py-1.5 px-2 text-right">Wajib</th>
                      <th className="py-1.5 px-2 text-right">Sukarela</th>
                      <th className="py-1.5 px-2">Pinjaman</th>
                      <th className="py-1.5 px-2 text-right">Sisa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                    {importItems.map((it, i) => {
                      const missing = !it.memberNumber || !it.employeeId || !it.fullName;
                      return (
                        <tr key={i} style={missing ? { color: "var(--error)" } : undefined}>
                          <td className="py-1 px-2">{i + 1}</td>
                          <td className="py-1 px-2">{it.memberNumber || "— wajib —"}</td>
                          <td className="py-1 px-2">{it.employeeId || "— wajib —"}</td>
                          <td className="py-1 px-2">{it.fullName || "— wajib —"}</td>
                          <td className="py-1 px-2">{it.department}</td>
                          <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(Number(it.pokokBalance ?? 0))}</td>
                          <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(Number(it.wajibBalance ?? 0))}</td>
                          <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(Number(it.sukarelaBalance ?? 0))}</td>
                          <td className="py-1 px-2">{it.activeLoanType}</td>
                          <td className="py-1 px-2 text-right tabular-nums">{formatRupiah(Number(it.activeLoanRemaining ?? 0))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={importing || importItems.length === 0}
            className="px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "#0B1B3F" }}
          >
            {importing ? "Mengimpor..." : `Impor ${importItems.length || ""} Baris & Buat Jurnal Pembukaan`}
          </button>
        </form>
      )}
    </div>
  );
}
