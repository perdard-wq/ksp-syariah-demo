"use client";

import { useState } from "react";
import { Building2, ImagePlus, Stamp, Trash2 } from "lucide-react";
import { prepareImage } from "@/lib/imageClient";
import { BASE, BrandingToggles, refreshBranding, useDocBranding } from "./DocBranding";

/** Kartu Pengaturan: unggah logo koperasi & stempel (PNG/JPG ≤ 1 MB) serta foto koperasi. Hanya Ketua/Sekretaris yang dapat mengubah. */
type Kind = "logo" | "stempel" | "foto";
const NAME: Record<Kind, string> = { logo: "Logo", stempel: "Stempel", foto: "Foto koperasi" };
export default function BrandingSettings({ canEdit }: { canEdit: boolean }) {
  const b = useDocBranding();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function upload(kind: Kind, file: File | undefined) {
    if (!file) return;
    setBusy(kind);
    setMsg(null);
    try {
      // Foto koperasi diperkecil di browser (lebar maks. 1600 px, metadata lokasi hilang); logo/stempel apa adanya (transparansi PNG dipertahankan)
      const ready = kind === "foto" ? await prepareImage(file, { maxSide: 1600, name: "foto-koperasi.jpg" }) : file;
      const fd = new FormData();
      fd.append("file", ready);
      const r = await fetch(`/api/branding/${kind}`, { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setMsg({ type: "err", text: d.error || "Gagal mengunggah" });
      setMsg({ type: "ok", text: kind === "foto" ? "Foto koperasi tersimpan dan tampil di Beranda & Portal Anggota." : `${NAME[kind]} tersimpan dan langsung dipakai di dokumen cetak.` });
      refreshBranding();
    } catch (e) {
      setMsg({ type: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }
  async function remove(kind: Kind) {
    if (!window.confirm(`Hapus ${NAME[kind].toLowerCase()}${kind === "foto" ? "" : " koperasi"}?`)) return;
    setBusy(kind);
    try {
      const r = await fetch(`/api/branding/${kind}`, { method: "DELETE" });
      const d = await r.json().catch(() => ({}));
      setMsg(r.ok ? { type: "ok", text: "Dihapus." } : { type: "err", text: d.error || "Gagal menghapus" });
      refreshBranding();
    } finally {
      setBusy(null);
    }
  }

  const slot = (kind: Kind, title: string, hint: string, Icon: typeof Stamp) => {
    const exists = kind === "logo" ? b.hasLogo : kind === "stempel" ? b.hasStamp : b.hasFoto;
    const url = exists ? `${BASE}/api/branding/${kind}?t=${busy === null ? "1" : "0"}` : null;
    return (
      <div className="surface-box rounded-xl p-4 flex gap-4 items-center">
        <div className="w-24 h-24 rounded-lg flex items-center justify-center shrink-0" style={{ background: "repeating-conic-gradient(#eef2f7 0% 25%, #fff 0% 50%) 50% / 14px 14px", border: "1px solid var(--border)" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img src={kind === "logo" ? b.logoUrl ?? url : kind === "stempel" ? b.stampUrl ?? url : b.fotoUrl ?? url} alt={title} className={kind === "foto" ? "w-[88px] h-[88px] object-cover rounded-md" : "max-w-[88px] max-h-[88px] object-contain"} /> : <Icon className="w-8 h-8" style={{ color: "var(--muted)" }} />}
        </div>
        <div className="space-y-1.5 text-xs flex-1">
          <div className="font-semibold text-sm">{title}</div>
          <div style={{ color: "var(--muted)" }}>{hint}</div>
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-1">
              <label className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer inline-flex items-center gap-1.5" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
                <ImagePlus className="w-3.5 h-3.5" /> {busy === kind ? "Mengunggah…" : exists ? "Ganti" : "Unggah"}
                <input type="file" accept={kind === "foto" ? "image/*" : "image/png,image/jpeg"} className="sr-only" disabled={!!busy} onChange={(e) => { upload(kind, e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {exists && (
                <button type="button" disabled={!!busy} onClick={() => remove(kind)} className="px-3 py-1.5 rounded-lg font-medium cursor-pointer surface-box inline-flex items-center gap-1.5">
                  <Trash2 className="w-3.5 h-3.5" /> Hapus
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="card-box rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm">Logo, Stempel &amp; Foto Koperasi</h3>
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Logo tampil di kop dokumen; stempel dibubuhkan pada tanda tangan pengurus di perjanjian, kuitansi, formulir sukarela, kartu pinjaman kantor, dan laporan.
            Setiap dokumen punya pilihan untuk menampilkan/menyembunyikannya.
          </p>
        </div>
        <BrandingToggles />
      </div>
      {msg && <div role="status" className="text-xs font-medium" style={{ color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>{msg.text}</div>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {slot("logo", "Logo koperasi", "PNG/JPG, maks. 1 MB, disarankan persegi ≥ 300 px.", ImagePlus)}
        {slot("stempel", "Stempel koperasi", "PNG latar transparan hasil pindai cap basah, maks. 1 MB.", Stamp)}
        <div className="md:col-span-2">
          {slot("foto", "Foto koperasi", "Foto kantor/kegiatan koperasi, mendatar (landscape). Tampil di Beranda dan Portal Anggota; diperkecil otomatis, lokasi di foto dihapus.", Building2)}
        </div>
      </div>
      <p className="text-[11px]" style={{ color: "var(--muted)" }}>
        Gambar disimpan di server koperasi (bukan folder publik) dan hanya dapat dibuka pengguna yang login. Unggah/hapus tercatat di audit trail.
      </p>
    </div>
  );
}
