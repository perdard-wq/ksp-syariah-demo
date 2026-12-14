import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KSP Syariah — Penatausahaan & Workflow Koperasi",
  description: "Aplikasi penatausahaan, pembiayaan syariah, payroll, dan akuntansi PSAK 101/102 koperasi",
};

// Dijalankan sebelum React hydrate agar tema tersimpan langsung dipakai (tanpa kedip).
const themeInitScript = `(function(){try{var t=localStorage.getItem('ksp-theme');if(t!=='light'&&t!=='dark'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);if(localStorage.getItem('ksp-palette')==='vice')document.documentElement.setAttribute('data-palette','vice');}catch(e){}})();`;

// Bila aplikasi dipasang di sub-path (NEXT_PUBLIC_BASE_PATH), tambahkan awalan itu ke fetch("/api/...") dan tautan "/..."
// sebelum kode aplikasi berjalan. Router & aset Next sudah otomatis memakai basePath.
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
const basePathScript = BASE_PATH
  ? `(function(){var B=${JSON.stringify(BASE_PATH)};function fix(u){return typeof u==="string"&&u.charAt(0)==="/"&&u.charAt(1)!=="/"&&u!==B&&u.indexOf(B+"/")!==0?B+u:u}window.__withBase=fix;var f=window.fetch;window.fetch=function(i,o){return f.call(this,fix(i),o)};document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(a){var h=a.getAttribute("href");var n=fix(h);if(n!==h)a.setAttribute("href",n)}},true)})();`
  : "";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {basePathScript && <script dangerouslySetInnerHTML={{ __html: basePathScript }} />}
      </head>
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
