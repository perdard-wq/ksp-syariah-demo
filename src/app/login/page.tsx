"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Tombol akun demo HANYA tampil bila NEXT_PUBLIC_DEMO_MODE=1 (database demo/uji). Jangan aktifkan di server produksi.
const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
const DEMO_ACCOUNTS = [
  { username: "ketua", label: "Ketua (Budi)" },
  { username: "wakilketua", label: "Wakil Ketua (Rina)" },
  { username: "bendahara", label: "Bendahara (Ahmad)" },
  { username: "sekretaris", label: "Sekretaris (Dewi)" },
  { username: "verifikatur", label: "Verifikatur (Hendra)" },
  { username: "pengawas", label: "Pengawas (Sutrisno)" },
  { username: "siti", label: "Anggota (Siti)" },
  { username: "admin", label: "Admin Sistem" },
];

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [coopName, setCoopName] = useState("KSP Syariah");

  useEffect(() => {
    fetch("/api/public-info")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.coopName && setCoopName(d.coopName))
      .catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal login");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: "var(--bg)" }}>
      <div className="w-full max-w-md card-box rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center font-bold text-lg"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            KS
          </div>
          <div>
            <h1 className="font-bold text-lg">{coopName}</h1>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Sistem Penatausahaan, Pembiayaan &amp; Payroll Koperasi
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              placeholder="Masukkan username"
              className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
              style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: "var(--muted)" }}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="Masukkan password"
              className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
              style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
            />
          </div>

          {error && (
            <div
              className="text-xs px-3 py-2 rounded-lg font-medium"
              style={{ backgroundColor: "color-mix(in srgb, var(--error) 12%, transparent)", color: "var(--error)" }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer transition"
            style={{ backgroundColor: "var(--primary)", color: "var(--primary-fg)" }}
          >
            {loading ? "Memproses..." : "Masuk ke Aplikasi"}
          </button>
        </form>

        {!DEMO_MODE ? (
          <p className="text-xs pt-3" style={{ borderTop: "1px solid var(--border)", color: "var(--muted)" }}>
            Username anggota = NIP. Lupa password atau akun terkunci? Hubungi Sekretaris/Admin koperasi.{" "}
            <a href="/privasi" className="underline">Pemberitahuan privasi</a>
          </p>
        ) : (
        <div className="pt-3" style={{ borderTop: "1px solid var(--border)" }}>
          <div className="text-xs font-medium mb-2" style={{ color: "var(--muted)" }}>
            Akun Demo Cepat (Password: <code className="font-mono">ksp12345</code>):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.username}
                type="button"
                onClick={() => {
                  setUsername(acc.username);
                  setPassword("ksp12345");
                }}
                className="px-2.5 py-1 rounded-md text-xs surface-box cursor-pointer hover:opacity-85"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
