"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Clock3, FileSignature, Hand, Send, ShieldAlert, UserCheck, XCircle } from "lucide-react";
import { formatDateId } from "@/lib/format";
import { DELEGABLE_ROLES, MAX_DELEGATION_DAYS, ROLE_LABELS, type AppRole } from "@/lib/roles";

type Item = {
  id: string; number: string; role: string; roleLabel: string;
  fromUserId: string; fromName: string; toUserId: string; toName: string;
  startDate: string; endDate: string; reason: string; status: string; rawStatus: string;
  requestedBySelf: boolean; decisionNote: string | null; createdAt: string;
};
type Person = { id: string; fullName: string; roles: string[] };
type Data = { items: Item[]; people: Person[]; me: string; delegated: { role: string; fromName: string; number: string; endDate: string }[] };

const STATUS: Record<string, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  AKTIF: { label: "Aktif", cls: "st-good", Icon: CheckCircle2 },
  TERJADWAL: { label: "Terjadwal", cls: "st-good", Icon: CalendarClock },
  MENUNGGU: { label: "Menunggu persetujuan", cls: "st-warn", Icon: Clock3 },
  DITOLAK: { label: "Ditolak", cls: "st-crit", Icon: XCircle },
  DICABUT: { label: "Dicabut", cls: "st-na", Icon: XCircle },
  BERAKHIR: { label: "Berakhir", cls: "st-na", Icon: Clock3 },
};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const inputCls = "w-full rounded-lg px-3 py-2 text-sm";
const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

export default function KuasaTab({ userRoles, readOnly }: { userRoles: AppRole[]; readOnly?: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const today = iso(new Date());
  const [form, setForm] = useState({ mode: "GRANT" as "GRANT" | "REQUEST", role: "" as AppRole | "", counterpartId: "", startDate: today, endDate: iso(new Date(Date.now() + 6 * 86400000)), reason: "" });

  const load = useCallback(async () => {
    const r = await fetch("/api/delegations", { cache: "no-store" });
    if (r.ok) setData(await r.json());
    else setMsg({ type: "err", text: (await r.json().catch(() => ({}))).error || "Gagal memuat kuasa" });
  }, []);
  useEffect(() => { load(); }, [load]);

  const own = useMemo(() => {
    const viaKuasa = new Set((data?.delegated ?? []).map((d) => d.role));
    return userRoles.filter((r) => !viaKuasa.has(r));
  }, [data, userRoles]);
  const myDelegable = DELEGABLE_ROLES.filter((r) => own.includes(r));
  const isPengurus = own.some((r) => DELEGABLE_ROLES.includes(r));
  const canAct = !readOnly && isPengurus;

  // pilihan jabatan & pihak lawan sesuai mode
  const roleOptions = form.mode === "GRANT" ? myDelegable : DELEGABLE_ROLES.filter((r) => !own.includes(r));
  const people = (data?.people ?? []).filter((p) => p.id !== data?.me);
  const counterparts = form.role
    ? form.mode === "GRANT"
      ? people.filter((p) => !p.roles.includes(form.role))
      : people.filter((p) => p.roles.includes(form.role))
    : [];
  const days = Math.round((new Date(form.endDate).getTime() - new Date(form.startDate).getTime()) / 86400000) + 1;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const r = await fetch("/api/delegations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ type: "err", text: d.error || "Gagal menyimpan" });
      setMsg({ type: "ok", text: form.mode === "GRANT" ? `Kuasa ${d.number} aktif. Penerima sudah diberi notifikasi.` : `Permohonan ${d.number} terkirim, menunggu persetujuan pemegang jabatan.` });
      setForm((f) => ({ ...f, counterpartId: "", reason: "" }));
      load();
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: "APPROVE" | "REJECT" | "REVOKE") {
    const note = action === "APPROVE" ? "" : window.prompt(action === "REJECT" ? "Alasan penolakan:" : "Alasan pencabutan (opsional):") ?? null;
    if (note === null) return;
    setBusy(true);
    try {
      const r = await fetch("/api/delegations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, note: note || undefined }) });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? { type: "ok", text: "Tersimpan." } : { type: "err", text: d.error || "Gagal" });
      load();
    } finally {
      setBusy(false);
    }
  }

  const items = data?.items ?? [];
  const waitingMine = items.filter((i) => i.rawStatus === "MENUNGGU" && i.fromUserId === data?.me);
  const activeCount = items.filter((i) => i.status === "AKTIF").length;

  return (
    <div className="space-y-5">
      <div className="card-box rounded-xl p-5 beranda-hero">
        <div className="flex items-start gap-3">
          <div className="mod-ico tone-blue shrink-0"><FileSignature className="w-6 h-6" /></div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">Kuasa Persetujuan</h2>
            <p className="text-sm" style={{ color: "var(--muted)" }}>
              Bila pejabat berhalangan (dinas luar, cuti, sakit), kewenangannya dapat dikuasakan sementara kepada pengurus lain paling lama {MAX_DELEGATION_DAYS} hari.
              Setiap verifikasi, persetujuan, atau pencairan oleh penerima kuasa tercatat <strong>&quot;a.n.&quot;</strong> di audit trail dan dokumen.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-xs">
              <span className="ctx-chip"><CheckCircle2 className="w-3.5 h-3.5" /> {activeCount} kuasa aktif</span>
              <span className="ctx-chip"><Clock3 className="w-3.5 h-3.5" /> {items.filter((i) => i.rawStatus === "MENUNGGU").length} menunggu</span>
              <span className="ctx-chip"><ShieldAlert className="w-3.5 h-3.5" /> Pengawas &amp; Admin tidak dapat menerima kuasa</span>
            </div>
          </div>
        </div>
      </div>

      {msg && (
        <div role="status" className="text-xs px-3 py-2 rounded-lg font-medium" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}

      {(data?.delegated ?? []).length > 0 && (
        <div className="card-box rounded-xl p-4 text-sm flex items-start gap-2" style={{ borderColor: "var(--primary)" }}>
          <UserCheck className="w-4 h-4 mt-0.5" style={{ color: "var(--primary)" }} />
          <div>
            Anda sedang memegang kuasa:{" "}
            {data!.delegated.map((d) => `a.n. ${ROLE_LABELS[d.role]} (${d.fromName}) s.d. ${formatDateId(d.endDate)} — ${d.number}`).join("; ")}
          </div>
        </div>
      )}

      {waitingMine.length > 0 && canAct && (
        <div className="card-box rounded-xl p-4 space-y-2">
          <h3 className="font-semibold text-sm flex items-center gap-2"><Hand className="w-4 h-4" /> Permohonan kuasa untuk Anda putuskan</h3>
          {waitingMine.map((i) => (
            <div key={i.id} className="surface-box rounded-lg p-3 text-sm flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-[220px]">
                <strong>{i.toName}</strong> meminta kuasa <strong>{i.roleLabel}</strong> {formatDateId(i.startDate)} s.d. {formatDateId(i.endDate)}
                <div className="text-xs" style={{ color: "var(--muted)" }}>{i.number} · {i.reason}</div>
              </div>
              <button disabled={busy} onClick={() => act(i.id, "APPROVE")} className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>Setujui</button>
              <button disabled={busy} onClick={() => act(i.id, "REJECT")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">Tolak</button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {canAct && (
          <form onSubmit={submit} className="card-box rounded-xl p-5 space-y-3 lg:col-span-2 text-sm">
            <div className="flex rounded-lg p-1 surface-box text-xs font-semibold">
              {(["GRANT", "REQUEST"] as const).map((m) => (
                <button type="button" key={m} onClick={() => setForm((f) => ({ ...f, mode: m, role: "", counterpartId: "" }))}
                  className="flex-1 py-1.5 rounded-md cursor-pointer" style={form.mode === m ? { backgroundColor: "var(--primary)", color: "var(--primary-fg)" } : undefined}>
                  {m === "GRANT" ? "Beri kuasa" : "Ajukan kuasa"}
                </button>
              ))}
            </div>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              {form.mode === "GRANT"
                ? "Anda (pemegang jabatan) menguasakan kewenangan kepada pengurus lain. Langsung berlaku pada tanggal mulai."
                : "Anda meminta kuasa kepada pemegang jabatan yang berhalangan. Berlaku setelah ia menyetujui (cukup sekali klik dari HP)."}
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Jabatan yang dikuasakan</span>
              <select required className={inputCls} style={inputStyle} value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as AppRole, counterpartId: "" }))}>
                <option value="">— pilih —</option>
                {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
              {form.mode === "GRANT" && myDelegable.length === 0 && <span className="text-xs" style={{ color: "var(--muted)" }}>Anda tidak memegang jabatan yang dapat dikuasakan.</span>}
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium">{form.mode === "GRANT" ? "Penerima kuasa" : "Pemberi kuasa (pemegang jabatan)"}</span>
              <select required className={inputCls} style={inputStyle} value={form.counterpartId} onChange={(e) => setForm((f) => ({ ...f, counterpartId: e.target.value }))} disabled={!form.role}>
                <option value="">— pilih —</option>
                {counterparts.map((p) => <option key={p.id} value={p.id}>{p.fullName} ({p.roles.map((r) => ROLE_LABELS[r]).join(", ")})</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1"><span className="text-xs font-medium">Mulai</span>
                <input type="date" required min={today} className={inputCls} style={inputStyle} value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} /></label>
              <label className="block space-y-1"><span className="text-xs font-medium">Sampai</span>
                <input type="date" required min={form.startDate} className={inputCls} style={inputStyle} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} /></label>
            </div>
            <div className="text-xs" style={{ color: days > MAX_DELEGATION_DAYS || days < 1 ? "var(--error)" : "var(--muted)" }}>
              {days >= 1 ? `${days} hari` : "Tanggal tidak valid"} · maksimal {MAX_DELEGATION_DAYS} hari
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium">Alasan berhalangan</span>
              <textarea required minLength={5} maxLength={300} rows={2} className={inputCls} style={inputStyle} placeholder="mis. Dinas luar kota 8–12 Desember" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
            </label>
            <button disabled={busy} className="w-full py-2 rounded-lg text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-2" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              <Send className="w-4 h-4" /> {form.mode === "GRANT" ? "Terbitkan kuasa" : "Kirim permohonan"}
            </button>
            <ul className="text-[11px] list-disc pl-4 space-y-0.5" style={{ color: "var(--muted)" }}>
              <li>Kuasa tidak dapat dikuasakan lagi, dan tidak berlaku untuk kelola akun, backup, atau pengaturan.</li>
              <li>Satu orang tetap hanya boleh mengerjakan satu tahap (verifikasi / persetujuan / pencairan) pada pinjaman yang sama.</li>
              <li>Pemberi, penerima, atau Ketua dapat mencabut kuasa kapan saja.</li>
            </ul>
          </form>
        )}

        <div className={`card-box rounded-xl p-5 space-y-3 ${canAct ? "lg:col-span-3" : "lg:col-span-5"}`}>
          <h3 className="font-semibold text-sm">Riwayat kuasa</h3>
          {!data ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Memuat…</p>
          ) : items.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--muted)" }}>Belum ada kuasa.</p>
          ) : (
            <div className="space-y-2">
              {items.map((i) => {
                const st = STATUS[i.status] ?? STATUS.DICABUT;
                const mine = i.fromUserId === data.me || i.toUserId === data.me || own.includes("KETUA");
                return (
                  <div key={i.id} className="surface-box rounded-lg p-3 text-sm flex flex-wrap items-center gap-3">
                    <span className={`st-pill ${st.cls}`}><st.Icon className="w-3.5 h-3.5" /> {st.label}</span>
                    <div className="flex-1 min-w-[220px]">
                      <div><strong>{i.roleLabel}</strong>: {i.fromName} → {i.toName}</div>
                      <div className="text-xs" style={{ color: "var(--muted)" }}>
                        {i.number} · {formatDateId(i.startDate)} s.d. {formatDateId(i.endDate)} · {i.requestedBySelf ? "diajukan penerima" : "diberikan pejabat"} · {i.reason}
                        {i.decisionNote ? ` · Catatan: ${i.decisionNote}` : ""}
                      </div>
                    </div>
                    {canAct && mine && ["AKTIF", "TERJADWAL", "MENUNGGU"].includes(i.status) && (
                      <button disabled={busy} onClick={() => act(i.id, "REVOKE")} className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer surface-box">Cabut</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
