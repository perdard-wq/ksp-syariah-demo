"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Logo & stempel koperasi pada dokumen cetak (perjanjian, kuitansi, formulir, kartu pinjaman, laporan).
 * Info ketersediaan diambil sekali dari /api/branding; preferensi tampil/sembunyi disimpan di browser
 * dan bisa diubah dari toolbar setiap dokumen (BrandingToggles).
 */
type Info = { logo: { exists: boolean; v: string }; stempel: { exists: boolean; v: string }; foto?: { exists: boolean; v: string } };
type Prefs = { logo: boolean; stamp: boolean };
type Snap = { info: Info | null; prefs: Prefs };

const PREF_KEY = "ksp-doc-branding";
/** <img src> tidak melewati fetch yang sudah diberi awalan sub-path, jadi tambahkan manual. */
export const BASE = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
let snap: Snap = { info: null, prefs: { logo: true, stamp: true } };
let loading: Promise<void> | null = null;
let prefsLoaded = false;
const listeners = new Set<() => void>();
const emit = (next: Partial<Snap>) => {
  snap = { ...snap, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const SERVER_SNAP: Snap = { info: null, prefs: { logo: true, stamp: true } };

function load() {
  if (!loading) {
    loading = fetch("/api/branding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((info) => emit({ info }));
  }
}

/** Panggil setelah unggah/hapus logo atau stempel. */
export function refreshBranding() {
  loading = null;
  load();
}

export function setBrandingPref(p: Partial<Prefs>) {
  const prefs = { ...snap.prefs, ...p };
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(prefs));
  } catch {
    /* mode privat: abaikan */
  }
  emit({ prefs });
}

export function useDocBranding() {
  const s = useSyncExternalStore(subscribe, () => snap, () => SERVER_SNAP);
  useEffect(() => {
    load();
    if (!prefsLoaded) {
      prefsLoaded = true;
      try {
        emit({ prefs: { ...snap.prefs, ...JSON.parse(localStorage.getItem(PREF_KEY) || "{}") } });
      } catch {
        /* abaikan */
      }
    }
  }, []);
  const hasLogo = !!s.info?.logo.exists;
  const hasStamp = !!s.info?.stempel.exists;
  const hasFoto = !!s.info?.foto?.exists;
  return {
    hasLogo,
    hasStamp,
    hasFoto,
    /** Foto koperasi (kantor/kegiatan) untuk Beranda & Portal — tidak dipengaruhi pilihan cetak. */
    fotoUrl: hasFoto ? `${BASE}/api/branding/foto?v=${s.info!.foto!.v}` : null,
    prefs: s.prefs,
    /** Logo apa adanya (tanpa pilihan per dokumen) — untuk Kartu Tanda Anggota. */
    anyLogoUrl: hasLogo ? `${BASE}/api/branding/logo?v=${s.info!.logo.v}` : null,
    logoUrl: hasLogo && s.prefs.logo ? `${BASE}/api/branding/logo?v=${s.info!.logo.v}` : null,
    stampUrl: hasStamp && s.prefs.stamp ? `${BASE}/api/branding/stempel?v=${s.info!.stempel.v}` : null,
  };
}

/** Kotak centang "Logo di kop" & "Bubuhkan stempel" — tidak ikut tercetak. */
export function BrandingToggles({ className = "" }: { className?: string }) {
  const b = useDocBranding();
  if (!b.hasLogo && !b.hasStamp) {
    return (
      <span className={`no-print text-[11px] ${className}`} style={{ color: "var(--muted)" }}>
        Logo/stempel belum diunggah (Pengaturan → Logo &amp; Stempel)
      </span>
    );
  }
  const box = "inline-flex items-center gap-1.5 cursor-pointer select-none";
  return (
    <span className={`no-print inline-flex items-center gap-3 text-xs ${className}`}>
      {b.hasLogo && (
        <label className={box}>
          <input type="checkbox" checked={b.prefs.logo} onChange={(e) => setBrandingPref({ logo: e.target.checked })} /> Logo di kop
        </label>
      )}
      {b.hasStamp && (
        <label className={box}>
          <input type="checkbox" checked={b.prefs.stamp} onChange={(e) => setBrandingPref({ stamp: e.target.checked })} /> Bubuhkan stempel
        </label>
      )}
    </span>
  );
}

/** Stempel menimpa sebagian ruang tanda tangan (posisi lazim cap basah: sepertiga kiri tanda tangan). */
export function DocStamp({ url }: { url: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="Stempel koperasi" className="doc-stamp" /> : null;
}

export function KopLogo({ url }: { url: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="Logo koperasi" className="kop-logo" /> : null;
}

/** Keterangan penanda tangan atas nama (kuasa), mis. "a.n. Ketua (Nama) - Kuasa KUASA/001/12/2026". */
export function OnBehalf({ text }: { text?: string | null }) {
  return text ? <div className="ttd-onbehalf">{text}</div> : null;
}
