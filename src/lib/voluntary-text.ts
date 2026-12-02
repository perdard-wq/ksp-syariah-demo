// Teks pernyataan formulir simpanan sukarela — dipakai server (dibekukan di DB) dan client (pratinjau).

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return `${MONTHS[m - 1] ?? ""} ${y}`;
};
const rp = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

export function buildVoluntaryStatement(p: {
  coopName: string;
  fullName: string;
  memberNumber: string;
  employeeId: string;
  requestType: "SET" | "STOP";
  monthlyAmount: number;
  previousAmount: number;
  effectivePeriod: string;
}) {
  const nip = p.employeeId.startsWith("BELUM-NIP") ? "-" : p.employeeId;
  const who = `Saya yang bertanda tangan di bawah ini, ${p.fullName}, Nomor Anggota ${p.memberNumber}, NIP ${nip}, anggota ${p.coopName},`;
  if (p.requestType === "STOP") {
    return (
      `${who} dengan ini menyatakan menghentikan potongan Simpanan Sukarela bulanan dari gaji/tunjangan kinerja saya ` +
      `(sebelumnya ${rp(p.previousAmount)} per bulan) mulai bulan ${periodLabel(p.effectivePeriod)}. ` +
      `Saldo Simpanan Sukarela yang telah terkumpul tetap tercatat atas nama saya dan dapat ditarik sesuai ketentuan koperasi.`
    );
  }
  return (
    `${who} dengan ini menyatakan secara sadar dan tanpa paksaan bersedia dan memberikan persetujuan kepada Pengurus ` +
    `untuk memotong gaji/tunjangan kinerja saya setiap bulan sebesar ${rp(p.monthlyAmount)} sebagai Simpanan Sukarela, ` +
    `mulai bulan ${periodLabel(p.effectivePeriod)}` +
    (p.previousAmount > 0 ? ` (menggantikan potongan sebelumnya ${rp(p.previousAmount)} per bulan)` : "") +
    `, sampai saya mengajukan perubahan atau penghentian secara tertulis. Saya memahami bahwa Simpanan Sukarela ` +
    `dapat ditarik sewaktu-waktu sesuai ketentuan koperasi dan potongan diproses melalui bagian penggajian.`
  );
}
