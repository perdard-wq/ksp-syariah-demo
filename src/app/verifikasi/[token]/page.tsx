import { prisma } from "@/lib/prisma";
import { getSettingsMap } from "@/lib/settings";
import { verifyCardToken, maskName } from "@/lib/memberCard";
import { memberStatusInfo } from "@/lib/memberStatus";
import { formatDateId } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Verifikasi Kartu Anggota", robots: { index: false, follow: false } };

/**
 * Halaman publik hasil pindai QR Kartu Tanda Anggota. Sengaja hanya menampilkan data minimum
 * (nomor anggota, nama disamarkan, status terkini, tanggal terbit) — tanpa NIP, unit kerja, nominal, atau keterangan keluar.
 */
export default async function VerifikasiKartuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const settings = await getSettingsMap().catch(() => ({} as Record<string, string>));
  const coop = settings.coopName || "Koperasi";
  const parsed = verifyCardToken(decodeURIComponent(token));
  const member = parsed
    ? await prisma.member.findUnique({
        where: { id: parsed.memberId },
        select: { memberNumber: true, fullName: true, status: true, exitReason: true, exitDate: true, contractEndDate: true, plannedExitReason: true, employmentType: true },
      })
    : null;
  const info = member ? memberStatusInfo(member) : null;
  const valid = Boolean(member && info?.isMember);

  const tone = !member ? "#b42318" : valid ? "#067647" : "#b54708";
  const headline = !member ? "Kartu tidak dikenali" : valid ? "Kartu sah — anggota aktif" : "Kartu sah, tetapi tidak berlaku lagi";
  const note = !member
    ? "Kode pada QR tidak cocok dengan tanda tangan elektronik koperasi, atau datanya tidak ada. Kartu mungkin palsu atau sudah diubah."
    : valid
      ? "Kartu diterbitkan oleh aplikasi koperasi dan tanda tangan elektroniknya cocok."
      : "Kartu asli, tetapi pemegangnya sudah tidak tercatat sebagai anggota aktif.";

  return (
    <main className="min-h-screen p-4 sm:p-8 flex items-start justify-center" style={{ backgroundColor: "var(--bg)" }}>
      <article className="card-box rounded-xl p-5 sm:p-7 w-full max-w-md space-y-4 text-sm">
        <header className="space-y-1">
          <div className="text-xs" style={{ color: "var(--muted)" }}>{coop} · Verifikasi Kartu Tanda Anggota</div>
          <h1 className="text-lg font-bold" style={{ color: tone }}>{valid ? "✓ " : "✕ "}{headline}</h1>
          <p style={{ color: "var(--muted)" }}>{note}</p>
        </header>
        {member && parsed && info && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            <dt style={{ color: "var(--muted)" }}>Nomor anggota</dt>
            <dd className="font-semibold">{member.memberNumber}</dd>
            <dt style={{ color: "var(--muted)" }}>Nama</dt>
            <dd className="font-semibold">{maskName(member.fullName)}</dd>
            <dt style={{ color: "var(--muted)" }}>Status saat ini</dt>
            <dd className="font-semibold">{info.label}</dd>
            <dt style={{ color: "var(--muted)" }}>Kartu diterbitkan</dt>
            <dd>{formatDateId(parsed.issuedAt.toISOString())}</dd>
            <dt style={{ color: "var(--muted)" }}>Ditandatangani</dt>
            <dd>secara elektronik oleh Ketua Koperasi</dd>
          </dl>
        )}
        <footer className="pt-3 text-xs space-y-1" style={{ borderTop: "1px solid var(--border)", color: "var(--muted)" }}>
          <p>Nama sengaja disamarkan. Cocokkan nomor anggota dan foto pada kartu dengan pemegangnya.</p>
          <p>Tanda tangan elektronik internal koperasi (tidak tersertifikasi PSrE).</p>
        </footer>
      </article>
    </main>
  );
}
