"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Trash2 } from "lucide-react";
import { BASE } from "./DocBranding";
import { prepareImage } from "@/lib/imageClient";

const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("") || "?";

export const memberPhotoUrl = (memberId: string, v: string) => `${BASE}/api/members/${memberId}/photo?v=${v}`;

/** Foto anggota bulat; bila belum ada foto → inisial nama. */
export function MemberAvatar({ memberId, photoV, name, size = 36 }: { memberId: string; photoV?: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [photoV]);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  if (photoV && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={memberPhotoUrl(memberId, photoV)} alt={`Foto ${name}`} loading="lazy" onError={() => setBroken(true)}
        className="rounded-full object-cover shrink-0" style={{ ...style, border: "1px solid var(--border)" }} />
    );
  }
  return (
    <span aria-hidden className="rounded-full shrink-0 inline-flex items-center justify-center font-bold"
      style={{ ...style, background: "color-mix(in srgb, var(--primary) 14%, var(--card))", color: "var(--primary)", border: "1px solid color-mix(in srgb, var(--primary) 25%, var(--border))" }}>
      {initials(name)}
    </span>
  );
}

/**
 * Foto anggota + tombol Unggah/Ganti/Hapus. `photoV` undefined → status diambil sendiri dari server.
 * Foto diperkecil & dipotong persegi 512 px di browser (metadata lokasi hilang), lalu dicek ulang di server.
 */
export function MemberPhotoEditor({
  memberId,
  name,
  photoV,
  canEdit,
  size = 88,
  onChange,
  title,
}: {
  title?: ReactNode;
  memberId: string;
  name: string;
  photoV?: string | null;
  canEdit: boolean;
  size?: number;
  onChange?: (v: string | null) => void;
}) {
  const [v, setV] = useState<string | null>(photoV ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (photoV !== undefined) return setV(photoV);
    fetch(`/api/members/${memberId}/photo?check=1`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setV(d?.v ?? null))
      .catch(() => {}); // gagal cek foto → tampil inisial nama
  }, [memberId, photoV]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg(null);
    try {
      const ready = await prepareImage(file, { maxSide: 512, square: true, name: "foto-anggota.jpg" });
      const fd = new FormData();
      fd.append("file", ready);
      const r = await fetch(`/api/members/${memberId}/photo`, { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ ok: false, text: d.error || "Gagal mengunggah foto" });
      const nv = String(Date.now());
      setV(nv);
      onChange?.(nv);
      setMsg({ ok: true, text: "Foto tersimpan." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Hapus foto ini?")) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/members/${memberId}/photo`, { method: "DELETE" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ ok: false, text: d.error || "Gagal menghapus" });
      setV(null);
      onChange?.(null);
      setMsg({ ok: true, text: "Foto dihapus." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <MemberAvatar memberId={memberId} photoV={v} name={name} size={size} />
      <div className="space-y-1 text-xs">
        {title}
        {canEdit ? (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={busy} onClick={() => input.current?.click()}
              className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              <Camera className="w-3.5 h-3.5" /> {busy ? "Memproses…" : v ? "Ganti foto" : "Unggah foto"}
            </button>
            {v && (
              <button type="button" disabled={busy} onClick={remove} className="px-2.5 py-1 rounded-lg cursor-pointer surface-box inline-flex items-center gap-1.5">
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
            <input ref={input} type="file" accept="image/*" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        ) : (
          !v && <div style={{ color: "var(--muted)" }}>Belum ada foto</div>
        )}
        {canEdit && <div style={{ color: "var(--muted)" }}>Foto wajah jelas, JPG/PNG. Otomatis dipotong persegi; lokasi di foto dihapus.</div>}
        {msg && <div role="status" style={{ color: `var(--${msg.ok ? "success" : "error"})` }}>{msg.text}</div>}
      </div>
    </div>
  );
}
