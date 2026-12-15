"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  EllipsisVertical,
  Eye,
  FileBarChart,
  FileSignature,
  FolderOpen,
  Gauge,
  KeyRound,
  Landmark,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Palette,
  UserRound,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import type { AppRole, SessionUser } from "@/lib/auth";
import { ROLE_LABELS } from "@/lib/roles";
import PortalAnggotaTab from "./PortalAnggotaTab";
import WorkflowPengurusTab from "./WorkflowPengurusTab";
import AnggotaSimpananTab from "./AnggotaSimpananTab";
import PayrollKasTab from "./PayrollKasTab";
import LaporanTab from "./LaporanTab";
import PengawasPengaturanTab from "./PengawasPengaturanTab";
import ChangePasswordModal from "./ChangePasswordModal";
import PinjamanKantorTab from "./PinjamanKantorTab";
import FormulirSukarelaTab from "./FormulirSukarelaTab";
import DokumentasiTab from "./DokumentasiTab";
import PengawasanTab from "./PengawasanTab";
import AuditTrailTab from "./AuditTrailTab";
import AkunPenggunaTab from "./AkunPenggunaTab";
import BerandaTab from "./BerandaTab";
import KinerjaTab from "./KinerjaTab";
import KuasaTab from "./KuasaTab";
import { MemberAvatar } from "./MemberPhoto";

interface Notif {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
}

interface NavItem {
  id: string;
  label: string;
  desc: string;
  icon: LucideIcon;
  section: string;
}

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "Administrator",
  KETUA: "Ketua",
  WAKIL_KETUA: "Wakil Ketua",
  SEKRETARIS: "Sekretaris",
  BENDAHARA: "Bendahara",
  VERIFIKATUR: "Verifikatur",
  PENGAWAS: "Pengawas",
  ANGGOTA: "Anggota",
};

// Label pendek untuk navigasi bawah di HP
const SHORT_LABEL: Record<string, string> = {
  anggota: "Beranda", sukarela: "Sukarela", workflow: "Pinjaman", kantor: "Kantor", members: "Anggota",
  payroll: "Kas", laporan: "Laporan", dokumentasi: "Dokumen", pengawasan: "Ringkasan", audit: "Audit",
  pengaturan: "Pengaturan", akun: "Akun", beranda: "Beranda", kinerja: "Kinerja", kuasa: "Kuasa",
};

export default function AppShell({ user, initialSettings, needsPrivacyAck = false }: { user: SessionUser; initialSettings: Record<string, string>; needsPrivacyAck?: boolean }) {
  const [privacyPending, setPrivacyPending] = useState(needsPrivacyAck);
  const [privacyChecked, setPrivacyChecked] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const router = useRouter();
  const [settings, setSettings] = useState(initialSettings);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [palette, setPalette] = useState<"biru" | "vice">("biru");
  const [myPhotoV, setMyPhotoV] = useState<string | null>(null);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [openPanel, setOpenPanel] = useState<"notif" | "user" | null>(null);
  const [showChangePw, setShowChangePw] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // ADMIN hanya melihat menu yang mencantumkan "ADMIN" (pemisahan tugas; lihat roles.ts)
  // ADMIN = peninjau: melihat seluruh menu (hanya-baca); tombol aksi di tiap menu tetap memakai peran asli
  const reviewer = user.roles.includes("ADMIN");
  const hasRole = (allowed: AppRole[]) => reviewer || user.roles.some((r) => allowed.includes(r));
  /*
   * Otoritas menu per kelompok peran (seorang pengguna bisa punya beberapa peran, menu digabung):
   * - ANGGOTA  : Portal Anggota (ajukan pinjaman, lihat simpanan & pinjaman) + Formulir Sukarela miliknya
   * - PENGURUS : penatausahaan (workflow, pinjaman kantor, anggota/simpanan, payroll/kas, laporan, dokumentasi, pengaturan)
   * - PENGAWAS : ringkasan pengawasan + audit trail, laporan & dokumentasi hanya-baca (tanpa menu transaksi)
   */
  const isPengurus = hasRole(["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "VERIFIKATUR"]);
  const isPengawas = hasRole(["PENGAWAS"]);

  const A = "Layanan Anggota";
  const P = "Penatausahaan";
  const W = "Pengawasan & Kinerja";
  const S = "Pengaturan Sistem";
  const navItems: NavItem[] = [
    ...(user.memberId ? [{ id: "anggota", label: "Portal Anggota", desc: "Simpanan, pinjaman, dan pengajuan pinjaman Anda", icon: UserRound, section: A }] : []),
    ...(user.memberId || hasRole(["BENDAHARA", "SEKRETARIS"])
      ? [{ id: "sukarela", label: "Ubah Simpanan Sukarela", desc: "Ajukan mulai, ubah, atau hentikan potongan sukarela; disetujui Bendahara", icon: FileSignature, section: A }]
      : []),
    ...(isPengurus ? [{ id: "workflow", label: "Workflow Pinjaman", desc: "Verifikasi, persetujuan, pencairan, dan angsuran pinjaman anggota", icon: ClipboardCheck, section: P }] : []),
    ...(isPengurus || isPengawas ? [{ id: "kuasa", label: "Kuasa Persetujuan", desc: "Limpahkan kewenangan approval saat pejabat berhalangan (maks. 30 hari)", icon: FileSignature, section: P }] : []),
    ...(isPengurus ? [{ id: "kantor", label: "Pinjaman Kantor", desc: "Pinjaman unit kerja untuk keperluan dinas", icon: Building2, section: P }] : []),
    ...(hasRole(["SEKRETARIS", "BENDAHARA"]) ? [{ id: "members", label: "Anggota & Simpanan", desc: "Data pegawai, jabatan, simpanan, import, dan pegawai keluar", icon: Users, section: P }] : []),
    ...(hasRole(["BENDAHARA", "KETUA", "WAKIL_KETUA"]) ? [{ id: "payroll", label: "Payroll & Buku Kas", desc: "Rekap potongan gaji, buku kas, rekening bank, dan rekonsiliasi", icon: Wallet, section: P }] : []),
    ...(isPengurus || isPengawas ? [{ id: "laporan", label: "Laporan", desc: "Laporan keuangan lengkap, tutup buku, daftar potongan, kartu anggota, dan SHU", icon: FileBarChart, section: P }] : []),
    ...(isPengurus || isPengawas ? [{ id: "dokumentasi", label: "Dokumentasi Kegiatan", desc: "Bukti approval, pencairan, rapat, dan kegiatan pengurus", icon: FolderOpen, section: P }] : []),
    ...(hasRole(["KETUA", "WAKIL_KETUA", "BENDAHARA", "SEKRETARIS", "PENGAWAS"]) ? [{ id: "kinerja", label: "Kinerja Koperasi", desc: "Rasio keuangan, kualitas pinjaman, pertumbuhan, dan kepatuhan", icon: Gauge, section: W }] : []),
    ...(hasRole(["PENGAWAS", "KETUA"]) ? [{ id: "pengawasan", label: "Ringkasan Pengawasan", desc: "Indikator utama dan temuan otomatis (hanya baca)", icon: Eye, section: W }] : []),
    ...(hasRole(["PENGAWAS", "KETUA", "ADMIN"]) ? [{ id: "audit", label: "Audit Trail", desc: "Jejak seluruh aksi pengguna aplikasi", icon: ScrollText, section: W }] : []),
    ...(hasRole(["KETUA", "WAKIL_KETUA", "SEKRETARIS", "BENDAHARA", "ADMIN"]) ? [{ id: "pengaturan", label: "Pengaturan", desc: "Parameter AD/ART, jabatan, dan dokumen AD/ART", icon: Settings, section: S }] : []),
    ...(hasRole(["SEKRETARIS", "ADMIN"]) ? [{ id: "akun", label: "Akun Pengguna", desc: "Buat akun anggota, reset password, buka kunci, dan peran pengurus", icon: ShieldCheck, section: S }] : []),
  ];
  // Beranda (kartu modul) untuk pengurus/pengawas/admin; anggota biasa langsung ke Portal Anggota
  const showBeranda = user.roles.some((r) => r !== "ANGGOTA") && navItems.length > 1;
  const moduleItems = [...navItems];
  if (showBeranda) navItems.unshift({ id: "beranda", label: "Beranda", desc: "Ruang kerja sesuai peran dan pekerjaan yang menunggu", icon: LayoutGrid, section: "Utama" });
  const sections = [...new Set(navItems.map((n) => n.section))];

  const [activeTab, setActiveTab] = useState<string>(navItems[0]?.id || "anggota");
  const active = navItems.find((n) => n.id === activeTab);
  const roleText = user.roles.filter((r) => r !== "ANGGOTA" || user.roles.length === 1).map((r) => ROLE_LABEL[r] ?? r).join(", ");
  const initial = user.fullName.trim().charAt(0).toUpperCase() || "A";

  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    if (current === "dark" || current === "light") setTheme(current);
    if (document.documentElement.getAttribute("data-palette") === "vice") setPalette("vice");
    try {
      setCollapsed(localStorage.getItem("ksp-sidebar") === "collapsed");
    } catch {
      // localStorage bisa diblokir (mode privat): pengaturan tampilan cukup tidak diingat
    }
    if (user.memberId) {
      fetch(`/api/members/${user.memberId}/photo?check=1`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.v && setMyPhotoV(d.v))
        .catch(() => {}); // foto hanya hiasan; tanpa foto tampil inisial nama
    }
    fetch("/api/notifications")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.notifications && setNotifs(d.notifications))
      .catch(() => {}); // notifikasi dimuat ulang saat panel dibuka; gagal di sini tidak menghalangi kerja
  }, [user.memberId]);

  useEffect(() => {
    if (!openPanel) return;
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpenPanel(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenPanel(null);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [openPanel]);

  async function refreshSettings() {
    const res = await fetch("/api/settings");
    if (res.ok) {
      const data = await res.json();
      const map: Record<string, string> = {};
      for (const s of data.settings || []) map[s.key] = s.value;
      setSettings(map);
    }
  }

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("ksp-sidebar", next ? "collapsed" : "open");
    } catch {
      // localStorage bisa diblokir (mode privat): pengaturan tampilan cukup tidak diingat
    }
  }

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("ksp-theme", next);
    } catch {
      // localStorage bisa diblokir (mode privat): pengaturan tampilan cukup tidak diingat
    }
  }

  /** Tema warna pilihan per pengguna (tersimpan di browser): biru-putih (bawaan) atau Vice City. */
  function togglePalette() {
    const next = palette === "biru" ? "vice" : "biru";
    setPalette(next);
    if (next === "vice") document.documentElement.setAttribute("data-palette", "vice");
    else document.documentElement.removeAttribute("data-palette");
    try {
      localStorage.setItem("ksp-palette", next);
    } catch {
      // localStorage bisa diblokir (mode privat): pengaturan tampilan cukup tidak diingat
    }
  }

  async function toggleNotifs() {
    setOpenPanel(openPanel === "notif" ? null : "notif");
    if (notifs.some((n) => !n.isRead)) {
      await fetch("/api/notifications", { method: "POST" });
      setNotifs((prev) => prev.map((n) => ({ ...n, isRead: true })));
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  function go(id: string) {
    setActiveTab(id);
    setMobileOpen(false);
  }

  // Wajib ganti password (akun baru / setelah reset): tidak ada menu lain sebelum password diganti
  if (user.mustChangePassword) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: "var(--bg)" }}>
        <div className="w-full max-w-sm space-y-3">
          <div className="card-box rounded-xl p-4 text-xs space-y-1">
            <div className="font-semibold text-sm">Selamat datang, {user.fullName}</div>
            <p style={{ color: "var(--muted)" }}>
              Demi keamanan, ganti password sementara Anda sebelum memakai aplikasi. Gunakan minimal 8 karakter berisi huruf dan angka, dan jangan dibagikan kepada siapa pun.
            </p>
          </div>
          <ChangePasswordModal forced onClose={handleLogout} onChanged={() => window.location.reload()} />
        </div>
      </div>
    );
  }

  // UU 27/2022 (PDP): pengguna membaca & menyetujui pemberitahuan privasi sebelum memakai aplikasi (dicatat di audit trail)
  if (privacyPending) {
    const accept = async () => {
      setPrivacySaving(true);
      const r = await fetch("/api/privacy-ack", { method: "POST" });
      setPrivacySaving(false);
      if (r.ok) setPrivacyPending(false);
    };
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: "var(--bg)" }}>
        <div className="card-box rounded-xl p-5 w-full max-w-md space-y-3 text-sm">
          <div className="font-semibold">Pemberitahuan Privasi Data Anggota</div>
          <p style={{ color: "var(--muted)" }}>
            Aplikasi ini memproses data pribadi dan data keuangan anggota (simpanan, pinjaman, potongan gaji) untuk menjalankan kegiatan koperasi.
            Bacalah pemberitahuan privasi tentang data yang diproses, siapa yang dapat melihatnya, lama penyimpanan, dan hak Anda.
          </p>
          <a href="/privasi" target="_blank" rel="noopener" className="underline font-medium">Baca Pemberitahuan Privasi</a>
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={privacyChecked} onChange={(e) => setPrivacyChecked(e.target.checked)} className="mt-0.5" />
            <span>Saya telah membaca dan memahami pemberitahuan privasi tersebut.</span>
          </label>
          <div className="flex gap-2 justify-end">
            <button onClick={handleLogout} className="px-3 py-1.5 rounded-lg text-xs surface-box">Keluar</button>
            <button onClick={accept} disabled={!privacyChecked || privacySaving} className="px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>
              {privacySaving ? "Menyimpan..." : "Lanjutkan"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const unreadCount = notifs.filter((n) => !n.isRead).length;
  const iconBtn = "w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer hover:opacity-80";

  const Sidebar = ({ compact, onClose }: { compact: boolean; onClose?: () => void }) => (
    <div className="flex flex-col h-full gap-3" style={{ color: "var(--sidebar-fg)" }}>
      <div className="flex items-center justify-end">
        {onClose ? (
          <button onClick={onClose} className={iconBtn} aria-label="Tutup menu"><X size={18} /></button>
        ) : (
          <button
            onClick={toggleCollapsed}
            className={`h-8 rounded-lg flex items-center justify-center cursor-pointer ${compact ? "w-10 mx-auto" : "w-full"}`}
            style={{ backgroundColor: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.10)" }}
            aria-label={compact ? "Tampilkan menu" : "Sembunyikan menu"}
          >
            {compact ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
        )}
      </div>

      <div className={`flex items-center gap-2.5 ${compact ? "justify-center" : "px-1"}`}>
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: "rgba(255,255,255,0.10)", border: "1px solid rgba(255,255,255,0.15)" }}>
          <Landmark size={20} />
        </div>
        {!compact && (
          <div className="min-w-0 leading-tight">
            <div className="font-extrabold text-[13px] tracking-wide uppercase line-clamp-2">{settings.coopName || "KSP Syariah"}</div>
            <div className="text-[10px] font-semibold tracking-[0.15em] uppercase" style={{ color: "var(--sidebar-muted)" }}>Simpan Pinjam</div>
          </div>
        )}
      </div>

      <nav aria-label="Menu utama" className="flex-1 overflow-y-auto pr-0.5 space-y-3">
        {sections.map((sec) => (
          <div key={sec} className="space-y-1">
            {!compact && (
              <div className="px-2 pt-1 text-[10px] font-bold tracking-[0.14em] uppercase" style={{ color: "var(--sidebar-muted)" }}>{sec}</div>
            )}
            {navItems
              .filter((n) => n.section === sec)
              .map((t) => {
                const Icon = t.icon;
                const isActive = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => go(t.id)}
                    title={compact ? t.label : undefined}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-lg text-[13px] font-semibold cursor-pointer transition w-full ${compact ? "justify-center h-10" : "px-3 py-2"}`}
                    style={isActive ? { backgroundColor: "var(--sidebar-active)", color: "#fff" } : { color: "var(--sidebar-fg)" }}
                  >
                    <Icon size={17} aria-hidden="true" className="shrink-0" />
                    {!compact && <span className="truncate text-left">{t.label}</span>}
                  </button>
                );
              })}
          </div>
        ))}
      </nav>

      <div
        className={`flex items-center gap-2.5 rounded-xl ${compact ? "justify-center p-1.5" : "p-2.5"}`}
        style={{ backgroundColor: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.10)" }}
      >
        {user.memberId && myPhotoV ? (
          <MemberAvatar memberId={user.memberId} photoV={myPhotoV} name={user.fullName} size={32} />
        ) : (
          <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0" style={{ backgroundColor: "#fff", color: "var(--sidebar)" }}>{initial}</div>
        )}
        {!compact && (
          <div className="min-w-0 leading-tight">
            <div className="text-xs font-bold truncate">{user.fullName}</div>
            <div className="text-[10px] font-semibold uppercase tracking-wider truncate" style={{ color: "var(--sidebar-muted)" }}>{roleText}</div>
          </div>
        )}
      </div>
      <div className="mt-1.5 text-center text-[10px] tabular-nums" style={{ color: "var(--sidebar-muted)" }} title="Riwayat perubahan: CHANGELOG.md">
        v{process.env.NEXT_PUBLIC_APP_VERSION}{!compact && process.env.NEXT_PUBLIC_APP_RELEASE ? ` · ${process.env.NEXT_PUBLIC_APP_RELEASE}` : ""}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      <aside className={`hidden md:block shrink-0 sticky top-0 h-screen p-3 no-print transition-all ${collapsed ? "w-[72px]" : "w-64"}`} style={{ backgroundColor: "var(--sidebar)" }}>
        <Sidebar compact={collapsed} />
      </aside>

      {/* Navigasi bawah khusus HP: menu utama sebagai tab; bila menu > 4, tab terakhir membuka daftar lengkap */}
      <nav aria-label="Navigasi bawah" className="fixed bottom-0 inset-x-0 z-30 md:hidden no-print border-t" style={{ backgroundColor: "var(--card)", borderColor: "var(--border)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid" style={{ gridTemplateColumns: `repeat(${Math.min(navItems.length, 4)}, minmax(0, 1fr))` }}>
          {(navItems.length > 4 ? navItems.slice(0, 3) : navItems).map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => go(t.id)}
                aria-current={isActive ? "page" : undefined}
                className="flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-semibold cursor-pointer"
                style={{ color: isActive ? "var(--primary)" : "var(--muted)" }}
              >
                <Icon size={21} aria-hidden="true" />
                <span className="truncate max-w-full px-1">{SHORT_LABEL[t.id] ?? t.label}</span>
              </button>
            );
          })}
          {navItems.length > 4 && (
            <button onClick={() => setMobileOpen(true)} className="flex flex-col items-center justify-center gap-0.5 h-16 text-[11px] font-semibold cursor-pointer" style={{ color: navItems.slice(0, 3).some((n) => n.id === activeTab) ? "var(--muted)" : "var(--primary)" }}>
              <Menu size={21} aria-hidden="true" />
              <span>Menu</span>
            </button>
          )}
        </div>
      </nav>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden no-print" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0" style={{ backgroundColor: "rgba(0,0,0,0.45)" }} onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 p-3" style={{ backgroundColor: "var(--sidebar)" }}>
            <Sidebar compact={false} onClose={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="p-4 md:p-6 pb-0 md:pb-0 max-w-7xl w-full mx-auto no-print">
          <header className="card-box rounded-2xl px-4 md:px-5 py-3 flex items-center gap-3">
            <button onClick={() => setMobileOpen(true)} className={`${iconBtn} md:hidden`} aria-label="Buka menu">
              <Menu size={20} />
            </button>
            <div className="flex-1 min-w-0">
              <h1 className="font-bold text-base md:text-lg truncate">{active?.label}</h1>
              <p className="text-xs truncate" style={{ color: "var(--muted)" }}>{active?.desc}</p>
            </div>

            <div className="flex items-center gap-1.5 relative" ref={panelRef}>
              <button onClick={toggleNotifs} className={`${iconBtn} relative`} aria-label={`Notifikasi${unreadCount ? `, ${unreadCount} belum dibaca` : ""}`}>
                <Bell size={18} />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center" style={{ backgroundColor: "var(--error)", color: "#fff" }}>
                    {unreadCount}
                  </span>
                )}
              </button>
              <div className="hidden sm:flex items-center gap-2 pl-1">
                {user.memberId && myPhotoV ? (
                  <MemberAvatar memberId={user.memberId} photoV={myPhotoV} name={user.fullName} size={32} />
                ) : (
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold" style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}>{initial}</div>
                )}
                <div className="leading-tight max-w-44">
                  <div className="text-xs font-bold truncate">{user.fullName}</div>
                  <div className="text-[10px] truncate" style={{ color: "var(--muted)" }}>{roleText}</div>
                </div>
              </div>
              <button onClick={() => setOpenPanel(openPanel === "user" ? null : "user")} className={iconBtn} aria-label="Menu pengguna" aria-expanded={openPanel === "user"}>
                <EllipsisVertical size={18} />
              </button>
              <button onClick={handleLogout} className="hidden sm:flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-semibold cursor-pointer" style={{ border: "1px solid var(--border)" }}>
                <LogOut size={15} /> Keluar
              </button>

              {openPanel === "notif" && (
                <div className="absolute right-0 top-11 w-80 card-box rounded-xl p-3 shadow-lg z-40 space-y-2">
                  <div className="text-xs font-semibold">Notifikasi Terbaru</div>
                  {notifs.length === 0 ? (
                    <p className="text-xs" style={{ color: "var(--muted)" }}>Belum ada notifikasi.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                      {notifs.map((n) => (
                        <div key={n.id} className="p-2 rounded-lg text-xs surface-box">
                          <div className="font-semibold">{n.title}</div>
                          <div style={{ color: "var(--muted)" }}>{n.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {openPanel === "user" && (
                <div className="absolute right-0 top-11 w-60 card-box rounded-xl p-2 shadow-lg z-40 text-sm" role="menu">
                  <button role="menuitem" onClick={toggleTheme} className="w-full flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer hover:opacity-80">
                    {theme === "light" ? <Moon size={16} /> : <Sun size={16} />} {theme === "light" ? "Mode gelap" : "Mode terang"}
                  </button>
                  <button role="menuitem" onClick={togglePalette} className="w-full flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer hover:opacity-80">
                    <Palette size={16} /> {palette === "biru" ? "Tema Vice City" : "Tema biru-putih"}
                  </button>
                  <button role="menuitem" onClick={() => { setShowChangePw(true); setOpenPanel(null); }} className="w-full flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer hover:opacity-80">
                    <KeyRound size={16} /> Ganti password
                  </button>
                  <button role="menuitem" onClick={handleLogout} className="w-full flex items-center gap-2 px-2 py-2 rounded-lg cursor-pointer hover:opacity-80 sm:hidden" style={{ color: "var(--error)" }}>
                    <LogOut size={16} /> Keluar
                  </button>
                </div>
              )}
            </div>
          </header>
        </div>

        {showChangePw && <ChangePasswordModal onClose={() => setShowChangePw(false)} />}

        <main className="p-4 md:p-6 pb-24 md:pb-6 max-w-7xl w-full mx-auto">
          {process.env.NEXT_PUBLIC_DEMO_MODE === "1" && (
            <div className="mb-4 text-xs px-3 py-2 rounded-lg font-medium no-print" style={{ backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)", color: "var(--warning)" }}>
              Mode demo: seluruh data adalah data dummy dan direset otomatis setiap hari. Ketentuan simpan pinjam di aplikasi ini hanya contoh (referensi), bukan ketentuan resmi koperasi mana pun.
            </div>
          )}
          {reviewer && activeTab !== "akun" && activeTab !== "pengaturan" && (
            <div className="mb-4 text-xs px-3 py-2 rounded-lg font-medium no-print flex items-center gap-2" style={{ backgroundColor: "color-mix(in srgb, var(--info) 10%, transparent)", color: "var(--info)", border: "1px solid color-mix(in srgb, var(--info) 25%, transparent)" }}>
              <Eye size={14} /> Mode Tinjau Admin (hanya-baca): Anda dapat melihat seluruh menu; pencatatan, persetujuan, dan pencairan tetap dilakukan pengurus sesuai perannya.
            </div>
          )}
          {(user.delegated ?? []).length > 0 && (
            <div className="mb-4 text-xs px-3 py-2 rounded-lg font-medium no-print flex items-center gap-2" style={{ backgroundColor: "color-mix(in srgb, var(--primary) 9%, transparent)", color: "var(--primary)", border: "1px solid color-mix(in srgb, var(--primary) 25%, transparent)" }}>
              <FileSignature size={14} /> Anda memegang kuasa: {user.delegated!.map((d) => `a.n. ${ROLE_LABELS[d.role]} (${d.fromName}) s.d. ${new Date(d.endDate).toLocaleDateString("id-ID")}`).join("; ")}. Persetujuan Anda tercatat atas nama pemberi kuasa.
            </div>
          )}
          {activeTab === "kuasa" && <KuasaTab userRoles={user.roles} readOnly={reviewer} />}
          {activeTab === "beranda" && <BerandaTab user={user} items={moduleItems} coopName={settings.coopName || "KSP Syariah"} onOpen={go} />}
          {activeTab === "anggota" && <PortalAnggotaTab memberId={user.memberId} settings={settings} memberName={user.fullName} onOpen={go} />}
          {activeTab === "sukarela" && <FormulirSukarelaTab user={user} settings={settings} />}
          {activeTab === "workflow" && <WorkflowPengurusTab userRoles={user.roles} userMemberId={user.memberId} settings={settings} />}
          {activeTab === "kantor" && <PinjamanKantorTab userRoles={user.roles} userId={user.id} settings={settings} />}
          {activeTab === "members" && <AnggotaSimpananTab userRoles={user.roles} />}
          {activeTab === "payroll" && <PayrollKasTab userRoles={user.roles} />}
          {activeTab === "laporan" && <LaporanTab settings={settings} userRoles={user.roles} />}
          {activeTab === "dokumentasi" && <DokumentasiTab user={user} />}
          {activeTab === "kinerja" && <KinerjaTab />}
          {activeTab === "pengawasan" && <PengawasanTab onOpenAudit={() => go("audit")} />}
          {activeTab === "audit" && <AuditTrailTab />}
          {activeTab === "pengaturan" && <PengawasPengaturanTab userRoles={user.roles} onSettingsUpdated={refreshSettings} />}
          {activeTab === "akun" && <AkunPenggunaTab />}
        </main>
      </div>
    </div>
  );
}
