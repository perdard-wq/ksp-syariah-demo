"use client";

import { useState } from "react";
import { CALK_SECTIONS, type CalkNoteView, type CalkSection } from "@/lib/calk";
import { formatDateId } from "@/lib/format";

const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };

/**
 * Satu sub-bagian CALK yang dapat disesuaikan pengurus.
 * GANTI: narasi pengganti isi otomatis (hanya bagian naratif). TAMBAH: penjelasan di bawah isi otomatis.
 * Isi otomatis tetap dihitung dari pembukuan; angka tidak bisa diubah dari sini.
 */
export default function CalkPart({
  section,
  note,
  periodKey,
  autoText,
  canEdit,
  onSaved,
  children,
}: {
  section: CalkSection;
  note?: CalkNoteView;
  periodKey: string;
  autoText?: string;
  canEdit: boolean;
  onSaved: () => void;
  children?: React.ReactNode;
}) {
  const info = CALK_SECTIONS[section];
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<"GANTI" | "TAMBAH">(note?.mode ?? "TAMBAH");
  const [text, setText] = useState(note?.text ?? "");
  const [reason, setReason] = useState("");
  const [allPeriods, setAllPeriods] = useState(note?.scope === "SEMUA");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const paras = (t: string) => t.split(/\n+/).map((x) => x.trim()).filter(Boolean);

  function open() {
    setMode(note?.mode ?? (info.narrative && section !== "j" ? "GANTI" : "TAMBAH"));
    setText(note?.text ?? (info.narrative && autoText ? autoText : ""));
    setReason("");
    setAllPeriods(note?.scope === "SEMUA");
    setErr(null);
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/reports/calk-notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodKey: allPeriods ? "*" : periodKey, section, mode, text, reason }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Gagal menyimpan");
      // Cakupan berubah (periode ↔ semua periode): hapus catatan lama agar tidak saling menimpa
      if (note && (note.scope === "SEMUA") !== allPeriods) {
        const oldKey = note.scope === "SEMUA" ? "*" : periodKey;
        await fetch(`/api/reports/calk-notes?periodKey=${encodeURIComponent(oldKey)}&section=${section}`, { method: "DELETE" });
      }
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function revert() {
    if (!note || !confirm(`Kembalikan "${info.title}" ke isi otomatis?`)) return;
    setBusy(true);
    try {
      const key = note.scope === "SEMUA" ? "*" : periodKey;
      const res = await fetch(`/api/reports/calk-notes?periodKey=${encodeURIComponent(key)}&section=${section}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Gagal");
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Bagian j hanya tampil bila ada isinya (atau untuk editor, sebagai tempat menambah)
  if (section === "j" && !note && !canEdit) return null;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">{section}. {info.title}</div>
        {canEdit && !editing && (
          <button type="button" onClick={open} className="no-print px-2 py-0.5 rounded text-[11px] surface-box cursor-pointer">
            {note ? "Ubah penyesuaian" : section === "j" ? "Tambah penjelasan" : "Sesuaikan"}
          </button>
        )}
      </div>

      {!(note?.mode === "GANTI") && children}
      {note && paras(note.text).map((p, i) => <p key={i}>{p}</p>)}
      {section === "j" && !note && canEdit && !editing && (
        <p className="no-print" style={{ color: "var(--muted)" }}>Belum ada. Pakai untuk menjelaskan perbedaan dengan kondisi riil yang tidak tergambar di bagian lain.</p>
      )}
      {note && (
        <p className="no-print text-[11px] mt-0.5" style={{ color: "var(--warning)" }}>
          Disesuaikan{note.scope === "SEMUA" ? " (semua periode)" : ""} oleh {note.updatedByName ?? "-"}, {formatDateId(note.updatedAt)}: {note.reason}
        </p>
      )}

      {editing && (
        <div className="no-print surface-box rounded-lg p-3 mt-2 space-y-2">
          {info.narrative && section !== "j" ? (
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={mode === "GANTI"} onChange={() => { setMode("GANTI"); if (!text && autoText) setText(autoText); }} />
                Ganti narasi otomatis
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" checked={mode === "TAMBAH"} onChange={() => setMode("TAMBAH")} />
                Tambah penjelasan di bawahnya
              </label>
            </div>
          ) : (
            <p style={{ color: "var(--muted)" }}>
              {section === "j" ? "Penjelasan tambahan." : "Angka di bagian ini dihitung dari pembukuan dan tidak bisa diubah di sini. Tulis penjelasan atas perbedaannya; bila angkanya salah, perbaiki transaksinya."}
            </p>
          )}
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={mode === "GANTI" ? 6 : 3} maxLength={4000}
            aria-label={`Isi ${info.title}`} placeholder="Satu paragraf per baris" className="w-full px-3 py-2 rounded-lg" style={inputStyle} />
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-label="Alasan perubahan"
            placeholder="Alasan perubahan (wajib), mis. alamat kantor pindah sejak Oktober" className="w-full px-3 py-2 rounded-lg" style={inputStyle} />
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={allPeriods} onChange={(e) => setAllPeriods(e.target.checked)} />
            Berlaku untuk semua periode laporan (bukan hanya periode ini)
          </label>
          {err && <p style={{ color: "var(--error)" }}>{err}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {note && <button type="button" disabled={busy} onClick={revert} className="px-3 py-1.5 rounded-lg surface-box cursor-pointer mr-auto">Kembalikan ke isi otomatis</button>}
            <button type="button" onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-lg surface-box cursor-pointer">Batal</button>
            <button type="button" disabled={busy || text.trim().length < 3 || reason.trim().length < 5} onClick={save}
              className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              {busy ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
          <p className="text-[11px]" style={{ color: "var(--muted)" }}>Setiap perubahan tercatat di Audit Trail beserta isi sebelumnya.</p>
        </div>
      )}
    </div>
  );
}
