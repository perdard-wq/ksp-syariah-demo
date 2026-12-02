"use client";

import { useEffect, useState } from "react";
import { formatDateId } from "@/lib/format";
import type { AppRole } from "@/lib/auth";
import PositionEditor from "./PositionEditor";

interface SettingItem {
  key: string;
  value: string;
  label: string;
  description: string;
  category: string;
  valueType: string;
}

export default function PengawasPengaturanTab({
  userRoles,
  onSettingsUpdated,
}: {
  userRoles: AppRole[];
  onSettingsUpdated: () => void;
}) {
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const canUploadAdArt =
    userRoles.includes("ADMIN") || userRoles.includes("KETUA") || userRoles.includes("SEKRETARIS");

  const canEditSettings =
    userRoles.includes("ADMIN") ||
    userRoles.includes("KETUA") ||
    userRoles.includes("SEKRETARIS") ||
    userRoles.includes("BENDAHARA");

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings) setSettings(d.settings);
      });
  }, []);

  function handleChange(key: string, val: string) {
    setSettings((prev) => prev.map((s) => (s.key === key ? { ...s, value: val } : s)));
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          updates: settings
            .filter((s) => s.key !== "adArtDocumentUrl" && s.key !== "adArtDocumentName")
            .map((s) => ({ key: s.key, value: s.value })),
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setMsg({ type: "err", text: d.error || "Gagal menyimpan pengaturan" });
        return;
      }
      setMsg({ type: "ok", text: "Seluruh parameter AD/ART & operasional berhasil disimpan!" });
      onSettingsUpdated();
    } finally {
      setSaving(false);
    }
  }

  async function uploadAdArt(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("adart") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) {
      setMsg({ type: "err", text: "Pilih file PDF AD/ART terlebih dahulu." });
      return;
    }
    setUploading(true);
    setMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/ad-art", { method: "POST", body: fd });
      const d = await res.json();
      if (!res.ok) {
        setMsg({ type: "err", text: d.error || "Gagal mengunggah AD/ART" });
        return;
      }
      setSettings((prev) =>
        prev.map((s) =>
          s.key === "adArtDocumentUrl" ? { ...s, value: d.url } : s.key === "adArtDocumentName" ? { ...s, value: d.name } : s
        )
      );
      setMsg({ type: "ok", text: `AD/ART "${d.name}" berhasil diunggah. Anggota kini bisa mengunduhnya dari Portal Anggota.` });
      if (input) input.value = "";
      onSettingsUpdated();
    } finally {
      setUploading(false);
    }
  }

  const HIDDEN_KEYS = new Set(["adArtDocumentUrl", "adArtDocumentName"]);
  const visibleSettings = settings.filter((s) => !HIDDEN_KEYS.has(s.key));
  const categories = [...new Set(visibleSettings.map((s) => s.category))];
  const shuTotal =
    Math.round(
      settings.filter((s) => s.category === "SHU").reduce((sum, s) => sum + (Number(s.value) || 0), 0) * 100
    ) / 100;
  const adArtName = settings.find((s) => s.key === "adArtDocumentName")?.value;
  const adArtUrl = settings.find((s) => s.key === "adArtDocumentUrl")?.value;

  return (
    <div className="space-y-4">
      <div className="card-box rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-sm">Pengaturan Parameter AD/ART &amp; Serah Terima</h2>
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Ubah aturan koperasi kapan saja saat AD/ART baru berlaku tanpa menyentuh kode program.
          </p>
        </div>
        <a href="/api/backup" className="px-3 py-1.5 rounded-lg text-xs font-medium surface-box">
          Unduh Backup Data Lengkap (.json)
        </a>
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

      <div className="card-box rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-sm">Dokumen AD/ART (PDF)</h3>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              {adArtUrl ? (
                <>
                  Dokumen aktif: <strong>{adArtName || "AD/ART.pdf"}</strong> •{" "}
                  <a href="/api/ad-art" target="_blank" rel="noopener" className="underline" style={{ color: "var(--primary)" }}>
                    Lihat
                  </a>
                </>
              ) : (
                "Belum ada dokumen AD/ART yang diunggah."
              )}
            </p>
          </div>
          {canUploadAdArt && (
            <form onSubmit={uploadAdArt} className="flex flex-wrap items-center gap-2">
              <input
                name="adart"
                type="file"
                accept="application/pdf,.pdf"
                aria-label="Pilih file PDF AD/ART"
                className="text-xs file:mr-2 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:text-xs file:cursor-pointer"
              />
              <button
                type="submit"
                disabled={uploading}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
              >
                {uploading ? "Mengunggah..." : "Unggah PDF (maks 10 MB)"}
              </button>
            </form>
          )}
        </div>
      </div>

      <PositionEditor canEdit={canEditSettings} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={saveSettings} className="card-box rounded-xl p-5 space-y-4">
          {categories.map((cat) => (
            <div key={cat} className="space-y-2.5">
              <div className="text-xs font-bold tracking-wide" style={{ color: "var(--primary)" }}>
                KATEGORI: {cat.replace(/_/g, " ")}
                {cat === "SHU" && (
                  <span className="ml-2 font-semibold" style={{ color: shuTotal === 100 ? "var(--success)" : "var(--error)" }}>
                    (Total {shuTotal}% {shuTotal === 100 ? "✓" : "— harus 100%"})
                  </span>
                )}
              </div>
              {visibleSettings
                .filter((s) => s.category === cat)
                .map((s) => (
                  <div key={s.key} className="space-y-1">
                    <label className="block text-xs font-medium">{s.label}</label>
                    {s.valueType === "BOOLEAN" ? (
                      <select
                        disabled={!canEditSettings}
                        value={s.value}
                        onChange={(e) => handleChange(s.key, e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                        style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
                      >
                        <option value="true">Ya (Diizinkan)</option>
                        <option value="false">Tidak</option>
                      </select>
                    ) : (
                      <input
                        disabled={!canEditSettings}
                        type={s.valueType === "NUMBER" || s.valueType === "PERCENT" ? "number" : "text"}
                        step={s.valueType === "PERCENT" ? "0.1" : "1"}
                        value={s.value}
                        onChange={(e) => handleChange(s.key, e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                        style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)" }}
                      />
                    )}
                    <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                      {s.description}
                    </p>
                  </div>
                ))}
            </div>
          ))}
          {canEditSettings && (
            <button
              type="submit"
              disabled={saving || shuTotal !== 100}
              className="w-full py-2 rounded-lg text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
            >
              {saving ? "Menyimpan..." : "Simpan Semua Parameter AD/ART"}
            </button>
          )}
        </form>

      </div>
    </div>
  );
}
