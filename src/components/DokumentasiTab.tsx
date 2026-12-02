"use client";

import { useEffect, useState } from "react";
import { FileText, Trash2 } from "lucide-react";
import { formatDateId } from "@/lib/format";
import type { SessionUser } from "@/lib/roles";

interface Doc {
  id: string;
  category: string;
  title: string;
  activityDate: string;
  description: string | null;
  relatedRef: string | null;
  uploadedById: string;
  uploaderName: string;
  uploaderRole: string;
  createdAt: string;
  files: Array<{ id: string; originalName: string; mimeType: string; size: number }>;
}

const CATEGORIES: Record<string, string> = {
  APPROVAL: "Approval / Persetujuan",
  PENCAIRAN: "Pencairan Dana",
  VERIFIKASI: "Verifikasi Berkas",
  RAPAT: "Rapat Pengurus / RAT",
  KEGIATAN: "Kegiatan Koperasi",
  BUKTI_TRANSAKSI: "Bukti Transaksi Kas",
  LAINNYA: "Lainnya",
};
const inputStyle = { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" };
const today = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/** Bukti dokumentasi approval / kegiatan / aktivitas pengurus (foto & PDF). */
export default function DokumentasiTab({ user }: { user: SessionUser }) {
  const canUpload = user.roles.some((r) => ["ADMIN", "KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "VERIFIKATUR"].includes(r));
  const [docs, setDocs] = useState<Doc[]>([]);
  const [filter, setFilter] = useState("");
  const [category, setCategory] = useState("APPROVAL");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today());
  const [relatedRef, setRelatedRef] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [inputKey, setInputKey] = useState(0);

  async function load(cat = filter) {
    const r = await fetch(`/api/documents${cat ? `?category=${cat}` : ""}`);
    if (r.ok) setDocs((await r.json()).documents);
  }
  useEffect(() => {
    load(filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const tooBig = files.find((f) => f.size > 10 * 1024 * 1024);
  const badType = files.find((f) => !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("category", category);
      fd.append("title", title);
      fd.append("activityDate", date);
      fd.append("relatedRef", relatedRef);
      fd.append("description", description);
      files.forEach((f) => fd.append("files", f));
      const r = await fetch("/api/documents", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) return setMsg({ type: "err", text: d.error });
      setMsg({ type: "ok", text: `Dokumentasi "${title}" tersimpan (${files.length} file).` });
      setTitle("");
      setRelatedRef("");
      setDescription("");
      setFiles([]);
      setInputKey((k) => k + 1);
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function remove(d: Doc) {
    if (!window.confirm(`Hapus dokumentasi "${d.title}"? Hanya bisa dalam 24 jam setelah diunggah dan tercatat di audit log.`)) return;
    const r = await fetch(`/api/documents/${d.id}`, { method: "DELETE" });
    const j = await r.json();
    if (!r.ok) return setMsg({ type: "err", text: j.error });
    await load();
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="text-xs px-3 py-2 rounded-lg font-medium" role="status" style={{ backgroundColor: `color-mix(in srgb, var(--${msg.type === "ok" ? "success" : "error"}) 12%, transparent)`, color: `var(--${msg.type === "ok" ? "success" : "error"})` }}>
          {msg.text}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {canUpload && (
          <form onSubmit={submit} className="card-box rounded-xl p-5 space-y-3 h-fit text-xs">
            <h2 className="font-semibold text-sm">Unggah Bukti Dokumentasi</h2>
            <label className="block"><span style={{ color: "var(--muted)" }}>Kategori</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle}>
                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
            <label className="block"><span style={{ color: "var(--muted)" }}>Judul</span>
              <input required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="mis. Verifikasi berkas pinjaman Afrina" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span style={{ color: "var(--muted)" }}>Tanggal kegiatan</span>
                <input type="date" required max={today()} value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
              <label className="block"><span style={{ color: "var(--muted)" }}>No. referensi (opsional)</span>
                <input value={relatedRef} onChange={(e) => setRelatedRef(e.target.value)} placeholder="No pinjaman / surat" className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            </div>
            <label className="block"><span style={{ color: "var(--muted)" }}>Keterangan (opsional)</span>
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg" style={inputStyle} /></label>
            <label className="block"><span style={{ color: "var(--muted)" }}>Foto / PDF (maks 10 file, @10 MB)</span>
              <input key={inputKey} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 10))} className="mt-1 block w-full" /></label>
            {files.length > 0 && <ul className="list-disc pl-5" style={{ color: "var(--muted)" }}>{files.map((f) => <li key={f.name}>{f.name} ({Math.ceil(f.size / 1024)} KB)</li>)}</ul>}
            {tooBig && <p role="alert" style={{ color: "var(--error)" }}>{tooBig.name} melebihi 10 MB.</p>}
            {badType && <p role="alert" style={{ color: "var(--error)" }}>{badType.name}: hanya JPG, PNG, WEBP, atau PDF.</p>}
            <button type="submit" disabled={busy || !files.length || !!tooBig || !!badType || title.trim().length < 3} className="w-full py-2 rounded-lg font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              {busy ? "Mengunggah..." : "Simpan Dokumentasi"}
            </button>
          </form>
        )}

        <div className={`${canUpload ? "lg:col-span-2" : "lg:col-span-3"} card-box rounded-xl p-5 space-y-3 text-xs`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-sm">Arsip Dokumentasi ({docs.length})</h3>
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter kategori" className="px-2 py-1.5 rounded-lg" style={inputStyle}>
              <option value="">Semua kategori</option>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {docs.length === 0 && <p style={{ color: "var(--muted)" }}>Belum ada dokumentasi.</p>}
          <div className="space-y-3">
            {docs.map((d) => (
              <div key={d.id} className="p-3 rounded-lg space-y-2" style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">{d.title}</div>
                    <div style={{ color: "var(--muted)" }}>
                      {CATEGORIES[d.category] ?? d.category} • {formatDateId(d.activityDate)}{d.relatedRef ? ` • Ref ${d.relatedRef}` : ""} • oleh {d.uploaderName} ({d.uploaderRole})
                    </div>
                  </div>
                  {d.uploadedById === user.id && Date.now() - new Date(d.createdAt).getTime() < 24 * 3600 * 1000 && (
                    <button onClick={() => remove(d)} className="p-1.5 rounded cursor-pointer" aria-label="Hapus dokumentasi" style={{ color: "var(--error)" }}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
                {d.description && <p>{d.description}</p>}
                <div className="flex flex-wrap gap-2">
                  {d.files.map((f) =>
                    f.mimeType.startsWith("image/") ? (
                      <a key={f.id} href={`/api/documents/file/${f.id}`} target="_blank" rel="noopener" title={f.originalName}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/documents/file/${f.id}`} alt={f.originalName} loading="lazy" className="w-24 h-24 object-cover rounded-lg" style={{ border: "1px solid var(--border)" }} />
                      </a>
                    ) : (
                      <a key={f.id} href={`/api/documents/file/${f.id}`} target="_blank" rel="noopener" className="w-24 h-24 rounded-lg flex flex-col items-center justify-center gap-1 p-1 text-center surface-box">
                        <FileText size={22} />
                        <span className="text-[10px] break-all line-clamp-2">{f.originalName}</span>
                      </a>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
