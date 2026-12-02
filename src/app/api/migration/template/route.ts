import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { MIGRATION_TEMPLATE_COLUMNS } from "@/lib/services/migration";

/** GET /api/migration/template -> file Excel template import massal anggota. */
export async function GET() {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["SEKRETARIS", "BENDAHARA"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const headers = MIGRATION_TEMPLATE_COLUMNS.map((c) => c.header);
  const example = MIGRATION_TEMPLATE_COLUMNS.map((c) => c.example);
  const ws = XLSX.utils.aoa_to_sheet([headers, example]);
  ws["!cols"] = headers.map((h) => ({ wch: Math.max(14, h.length + 2) }));

  const guide = XLSX.utils.aoa_to_sheet([
    ["Kolom", "Keterangan"],
    ...MIGRATION_TEMPLATE_COLUMNS.map((c) => [c.header, c.note]),
    [],
    ["Catatan", "Isi mulai baris ke-2 sheet 'Data Anggota'. Hapus baris contoh sebelum mengunggah."],
    ["Catatan", "Anggota yang No Anggota-nya sudah ada akan diperbarui saldo simpanannya (bukan ditambah)."],
  ]);
  guide["!cols"] = [{ wch: 26 }, { wch: 80 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data Anggota");
  XLSX.utils.book_append_sheet(wb, guide, "Petunjuk");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Template_Import_Anggota_KSP.xlsx"`,
    },
  });
}
