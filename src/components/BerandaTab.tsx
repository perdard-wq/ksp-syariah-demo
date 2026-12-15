"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { ArrowRight, CalendarClock, Hourglass, Lock, type LucideIcon } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { useDocBranding } from "./DocBranding";

export type BerandaItem = { id: string; label: string; desc: string; icon: LucideIcon; section: string };
type Task = { module: string; count: number; text: string };

/**
 * Gaya per modul: warna (kelas .tone-*), animasi ikon (kelas .anim-*), dan label submenu singkat.
 * Animasi CSS murni pada ikon lucide: bergerak saat kartu disorot & sesekali saat diam; mati bila
 * pengguna memilih "kurangi animasi" di perangkatnya (lihat globals.css).
 */
const MODULE_STYLE: Record<string, { tone: string; anim: string; badge: string; chips: string[] }> = {
  anggota: { tone: "blue", anim: "bob", badge: "Layanan Anggota", chips: ["Simpanan Saya", "Pinjaman Saya", "Ajukan Pinjaman"] },
  sukarela: { tone: "indigo", anim: "write", badge: "Formulir", chips: ["Pernyataan Sukarela", "Tanda Tangan", "Persetujuan"] },
  workflow: { tone: "sky", anim: "pop", badge: "Pinjaman Anggota", chips: ["Verifikasi", "Persetujuan", "Pencairan", "Angsuran"] },
  kantor: { tone: "navy", anim: "rise", badge: "Pinjaman Dinas", chips: ["Pengajuan", "Persetujuan", "Pembayaran"] },
  members: { tone: "cyan", anim: "bob", badge: "Data Anggota", chips: ["Data Pegawai", "Simpanan", "Impor Excel", "Pegawai Keluar"] },
  payroll: { tone: "blue", anim: "wiggle", badge: "Kas & Bank", chips: ["Rekap Potongan", "Buku Kas", "Rekening", "Rekonsiliasi"] },
  laporan: { tone: "sky", anim: "grow", badge: "Pelaporan", chips: ["Laporan Keuangan", "Tutup Buku", "SHU", "Pelaporan ODS"] },
  dokumentasi: { tone: "steel", anim: "tilt", badge: "Arsip", chips: ["Bukti Approval", "Pencairan", "Rapat"] },
  kinerja: { tone: "blue", anim: "grow", badge: "Kinerja", chips: ["Rasio Keuangan", "Kolektibilitas", "Pertumbuhan", "Kepatuhan"] },
  kuasa: { tone: "sky", anim: "write", badge: "Kuasa", chips: ["Beri Kuasa", "Ajukan Kuasa", "a.n. Pejabat", "Maks. 30 Hari"] },
  pengawasan: { tone: "indigo", anim: "blink", badge: "Pengawasan", chips: ["Indikator Utama", "Temuan Otomatis", "Rekonsiliasi"] },
  audit: { tone: "steel", anim: "bob", badge: "Jejak Audit", chips: ["Aksi Pengguna", "Filter & Ekspor"] },
  pengaturan: { tone: "steel", anim: "spin", badge: "Pengaturan", chips: ["Parameter AD/ART", "Jabatan", "Backup"] },
  akun: { tone: "navy", anim: "pulse", badge: "Keamanan", chips: ["Akun Anggota", "Reset Password", "Peran Pengurus"] },
};
const FALLBACK = { tone: "blue", anim: "bob", badge: "Modul", chips: [] as string[] };
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const periodLabel = (p: string) => `${MONTHS[Number(p.slice(5, 7)) - 1] ?? p.slice(5, 7)} ${p.slice(0, 4)}`;

export default function BerandaTab({
  user,
  items,
  coopName,
  onOpen,
}: {
  user: SessionUser;
  items: BerandaItem[];
  coopName: string;
  onOpen: (id: string) => void;
}) {
  const [data, setData] = useState<{ context: { year: number; lastLockedPeriod: string | null }; tasks: Task[] } | null>(null);
  const { fotoUrl } = useDocBranding();

  useEffect(() => {
    fetch("/api/dashboard")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setData(d))
      .catch(() => {}); // hanya angka "pekerjaan menunggu"; kartu menu tetap bisa dipakai tanpa data ini
  }, []);

  const tasksOf = (id: string) => data?.tasks.filter((t) => t.module === id) ?? [];
  const totalTasks = data?.tasks.reduce((s, t) => s + t.count, 0) ?? 0;
  const sections = [...new Set(items.map((i) => i.section))];
  let order = 0;

  return (
    <div className="space-y-5">
      {/* Sambutan + konteks kerja */}
      <section className="card-box rounded-2xl p-5 sm:p-6 beranda-hero overflow-hidden">
        {fotoUrl && (
          <div className="relative -mx-5 -mt-5 sm:-mx-6 sm:-mt-6 mb-5 h-36 sm:h-48 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fotoUrl} alt={`Foto ${coopName}`} className="w-full h-full object-cover" style={{ objectPosition: "center 30%" }} />
            <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent 45%, color-mix(in srgb, var(--card) 92%, transparent) 100%)" }} />
          </div>
        )}
        <div className="flex flex-col lg:flex-row lg:items-end gap-4 justify-between">
          <div className="space-y-1">
            <div className="text-xs font-medium" style={{ color: "var(--muted)" }}>Selamat datang, {user.fullName}</div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Pilih Ruang Kerja</h1>
            <p className="text-sm max-w-2xl" style={{ color: "var(--muted)" }}>
              Menu {coopName} yang dapat Anda buka sesuai peran. Angka pada kartu adalah pekerjaan yang sedang menunggu Anda.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="ctx-chip"><CalendarClock size={14} /> Tahun Buku {data?.context.year ?? new Date().getFullYear()}</span>
            <span className="ctx-chip">
              <Lock size={14} /> {data?.context.lastLockedPeriod ? `Terkunci s.d. ${periodLabel(data.context.lastLockedPeriod)}` : "Belum ada periode terkunci"}
            </span>
            <span className={`ctx-chip ${totalTasks ? "ctx-chip-warn" : ""}`}>
              <Hourglass size={14} /> {data ? (totalTasks ? `${totalTasks} pekerjaan menunggu` : "Tidak ada pekerjaan menunggu") : "Memuat..."}
            </span>
          </div>
        </div>
      </section>

      {sections.map((section) => (
        <section key={section} className="space-y-2.5">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider px-1" style={{ color: "var(--muted)" }}>{section}</h2>
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {items
              .filter((i) => i.section === section)
              .map((item) => {
                const st = MODULE_STYLE[item.id] ?? FALLBACK;
                const tasks = tasksOf(item.id);
                const count = tasks.reduce((s, t) => s + t.count, 0);
                const Icon = item.icon;
                const delay = (order++ % 6) * 0.9; // gerak diam bergiliran antar-kartu
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpen(item.id)}
                    className={`mod-card tone-${st.tone} anim-${st.anim}`}
                    style={{ "--ico-delay": `${delay}s` } as CSSProperties}
                    aria-label={`Buka ${item.label}${count ? `, ${count} pekerjaan menunggu` : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="mod-badge">{st.badge}</span>
                      <span className="mod-ico" aria-hidden>
                        <Icon size={20} strokeWidth={2.1} />
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold tracking-tight">{item.label}</h3>
                        {count > 0 && <span className="mod-count">{count}</span>}
                      </div>
                      <p className="text-[13px] leading-snug line-clamp-2 mod-desc">{item.desc}</p>
                    </div>
                    {tasks.length > 0 && (
                      <ul className="space-y-0.5">
                        {tasks.map((t) => (
                          <li key={t.text} className="mod-task">
                            <b>{t.count}</b> {t.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {st.chips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {st.chips.map((c) => (
                          <span key={c} className="mod-chip">{c}</span>
                        ))}
                      </div>
                    )}
                    <div className="mod-foot">
                      Buka {item.label} <ArrowRight size={14} className="mod-arrow" />
                    </div>
                  </button>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
