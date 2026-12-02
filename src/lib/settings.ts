import { prisma } from "./prisma";

export async function getSettingsMap(): Promise<Record<string, string>> {
  const rows = await prisma.cooperativeSetting.findMany();
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export async function getSettingNumber(key: string, fallback: number): Promise<number> {
  const row = await prisma.cooperativeSetting.findUnique({ where: { key } });
  if (!row || row.value.trim() === "") return fallback;
  const num = Number(row.value);
  return Number.isNaN(num) ? fallback : num;
}

export async function getSettingBoolean(key: string, fallback: boolean): Promise<boolean> {
  const row = await prisma.cooperativeSetting.findUnique({ where: { key } });
  if (!row) return fallback;
  return row.value.toLowerCase() === "true";
}

/** Pos alokasi SHU (urutan tampil + akun tujuan saat penetapan SHU). */
export const SHU_ALLOCATION_KEYS = [
  { key: "shuReservePercent", label: "Cadangan Koperasi", accountCode: "3202", fallback: 25 },
  { key: "shuSavingServicePercent", label: "Jasa Simpanan Anggota", accountCode: "2104", fallback: 20 },
  { key: "shuLoanServicePercent", label: "Jasa Pinjaman Anggota", accountCode: "2104", fallback: 25 }, // dasar: biaya admin yang dibayar
  { key: "shuBoardPercent", label: "Dana Pengurus & Pengelola", accountCode: "2105", fallback: 10 },
  { key: "shuEducationPercent", label: "Dana Pendidikan", accountCode: "2106", fallback: 10 },
  { key: "shuSocialPercent", label: "Dana Sosial", accountCode: "2103", fallback: 5 },
  { key: "shuDevelopmentPercent", label: "Dana Pembangunan Daerah Kerja", accountCode: "2107", fallback: 5 },
] as const;
