import Link from "next/link";
import { getSettingsMap } from "@/lib/settings";
import { PRIVACY_NOTICE_VERSION, privacySections } from "@/lib/privacy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pemberitahuan Privasi" };

export default async function PrivasiPage() {
  const settings = await getSettingsMap().catch(() => ({} as Record<string, string>));
  const coop = settings.coopName || "Koperasi";
  return (
    <main className="min-h-screen p-4 sm:p-8" style={{ backgroundColor: "var(--bg)" }}>
      <article className="card-box rounded-xl p-5 sm:p-8 max-w-3xl mx-auto space-y-5 text-sm">
        <header className="space-y-1">
          <h1 className="text-xl font-bold">Pemberitahuan Privasi Data Anggota</h1>
          <p style={{ color: "var(--muted)" }}>
            {coop} · versi {PRIVACY_NOTICE_VERSION} · berdasarkan Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi
          </p>
        </header>
        {privacySections(coop).map((s) => (
          <section key={s.title} className="space-y-1.5">
            <h2 className="font-semibold">{s.title}</h2>
            <ul className="list-disc pl-5 space-y-1">
              {s.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
        ))}
        <footer className="pt-3 text-xs" style={{ borderTop: "1px solid var(--border)", color: "var(--muted)" }}>
          <Link href="/" className="underline">Kembali ke aplikasi</Link>
        </footer>
      </article>
    </main>
  );
}
