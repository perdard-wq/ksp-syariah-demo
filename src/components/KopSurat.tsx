"use client";

/** Kop surat resmi — hanya muncul saat dicetak / disimpan PDF. */
export default function KopSurat({
  settings,
  title,
  subtitle,
}: {
  settings: Record<string, string>;
  title?: string;
  subtitle?: string;
}) {
  const printedAt = new Date().toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" });
  return (
    <div className="print-only">
      <div className="kop-surat">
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

export function TandaTangan({ leftRole = "Bendahara", rightRole = "Ketua" }: { leftRole?: string; rightRole?: string }) {
  return (
    <div className="print-only">
      <div className="ttd-block">
        <div>
          <div>{leftRole}</div>
          <div className="ttd-space" />
          <div>(...............................)</div>
        </div>
        <div>
          <div>{rightRole}</div>
          <div className="ttd-space" />
          <div>(...............................)</div>
        </div>
      </div>
    </div>
  );
}
