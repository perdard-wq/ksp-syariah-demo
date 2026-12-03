"use client";

import { DocStamp, KopLogo, OnBehalf, useDocBranding } from "./DocBranding";

/** Kop surat resmi — hanya muncul saat dicetak / disimpan PDF. Logo koperasi tampil bila sudah diunggah. */
export default function KopSurat({
  settings,
  title,
  subtitle,
}: {
  settings: Record<string, string>;
  title?: string;
  subtitle?: string;
}) {
  const { logoUrl } = useDocBranding();
  const printedAt = new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" });
  return (
    <div className="print-only">
      <div className={`kop-surat${logoUrl ? " has-logo" : ""}`}>
        <KopLogo url={logoUrl} />
        <h1>{settings.coopName || "KSP Syariah Unit Kerja"}</h1>
        <p>{settings.coopAddress || ""}</p>
        <p>
          {settings.coopLegalNumber || ""}
          {settings.adArtReference ? ` • ${settings.adArtReference}` : ""}
        </p>
      </div>
      {title && (
        <div style={{ textAlign: "center", marginBottom: 10 }}>
          <div style={{ fontWeight: 700, fontSize: "12pt", textTransform: "uppercase" }}>{title}</div>
          {subtitle && <div style={{ fontSize: "9.5pt" }}>{subtitle}</div>}
          <div style={{ fontSize: "8.5pt", color: "#444" }}>Dicetak: {printedAt}</div>
        </div>
      )}
    </div>
  );
}

/**
 * Blok tanda tangan. Stempel koperasi dibubuhkan pada sisi pengurus (default kanan) bila diunggah & dicentang.
 * onBehalf* = keterangan "a.n." bila penanda tangan bertindak atas dasar kuasa.
 */
export function TandaTangan({
  leftRole = "Bendahara",
  rightRole = "Ketua",
  stampOn = "right",
  leftOnBehalf,
  rightOnBehalf,
}: {
  leftRole?: string;
  rightRole?: string;
  stampOn?: "left" | "right" | "none";
  leftOnBehalf?: string | null;
  rightOnBehalf?: string | null;
}) {
  const { stampUrl } = useDocBranding();
  return (
    <div className="print-only">
      <div className="ttd-block">
        <div className="ttd-cell">
          <div>{leftRole}</div>
          {stampOn === "left" && <DocStamp url={stampUrl} />}
          <div className="ttd-space" />
          <div>(...............................)</div>
          <OnBehalf text={leftOnBehalf} />
        </div>
        <div className="ttd-cell">
          <div>{rightRole}</div>
          {stampOn === "right" && <DocStamp url={stampUrl} />}
          <div className="ttd-space" />
          <div>(...............................)</div>
          <OnBehalf text={rightOnBehalf} />
        </div>
      </div>
    </div>
  );
}
