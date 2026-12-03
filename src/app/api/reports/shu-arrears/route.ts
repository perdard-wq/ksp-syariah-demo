import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole, canView } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { LONG_TX } from "@/lib/services/errors";
import {
  ARREAR_BASIS,
  ARREAR_SOURCES,
  approveShuArrearBatch,
  rejectShuArrearBatch,
  ARREAR_TARGETS,
  cancelShuArrearBatch,
  importShuArrears,
  listShuArrears,
  payShuArrears,
  transferUnclaimedArrears,
} from "@/lib/services/shuArrears";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = { BELUM: "Belum diambil", DIBAYAR: "Dibayar", DIALIHKAN: "Dialihkan" };

/**
 * GET /api/reports/shu-arrears — daftar SHU tertunda per tahun buku.
 * ?format=template → template Excel impor; ?format=xlsx → rekap untuk pengawas/RAT.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, ["BENDAHARA", "KETUA", "WAKIL_KETUA", "PENGAWAS", "SEKRETARIS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const format = req.nextUrl.searchParams.get("format");
  const xlsxResponse = (wb: XLSX.WorkBook, name: string) =>
    new NextResponse(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"` },
    });

  if (format === "template") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["No Anggota/NIP", "Nama", "SHU"],
        ["(isi No. anggota atau NIP)", "(nama sesuai daftar RAT)", 0],
      ]),
      "SHU_Tertunda"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ["Petunjuk"],
        ["1. Satu file = satu tahun buku. Isi sesuai daftar pembagian SHU yang ditetapkan RAT."],
        ["2. Cantumkan juga anggota yang sudah keluar/pensiun; bila No./NIP tidak ada di aplikasi, dicatat sebagai eks-anggota."],
        ["3. Kolom SHU berupa angka rupiah tanpa titik/koma. Hapus baris contoh sebelum diimpor."],
      ]),
      "Petunjuk"
    );
    return xlsxResponse(wb, "Template_SHU_Tertunda.xlsx");
  }

  const data = await listShuArrears(prisma);
  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.map((b) => ({
          "Tahun Buku": b.year,
          Dasar: b.basisType === "BERITA_ACARA" ? "Berita acara (disetujui Pengawas)" : "Keputusan RAT",
          "No. Keputusan/BA": b.ratDecisionNo,
          "Status Persetujuan": b.approvalStatus === "DISETUJUI" ? "Disetujui" : "Menunggu Pengawas",
          "Tgl Keputusan": new Date(b.ratDecisionDate).toLocaleDateString("id-ID"),
          "Batas Pengambilan": b.claimDeadline ? new Date(b.claimDeadline).toLocaleDateString("id-ID") : "-",
          Total: b.total,
          Dibayar: b.paid,
          Dialihkan: b.transferred,
          "Belum Diambil": b.outstanding,
        }))
      ),
      "Rekap"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.flatMap((b) =>
          b.items.map((i) => ({
            "Tahun Buku": b.year,
            "No Anggota/NIP": i.memberRef,
            Nama: i.fullName,
            Keterangan: i.isExMember ? "Eks-anggota" : "Anggota aktif",
            SHU: i.amount,
            Status: STATUS_LABEL[i.status] ?? i.status,
            Tanggal: i.paidAt ? new Date(i.paidAt).toLocaleDateString("id-ID") : "",
            "Cara/Tujuan": i.status === "DIALIHKAN" ? ARREAR_TARGETS[i.transferredTo as keyof typeof ARREAR_TARGETS] ?? "" : i.paidMethod === "SUKARELA" ? "Simpanan Sukarela" : i.paidMethod === "KAS" ? "Tunai/Transfer" : "",
            "No. Bukti": i.paidRef ?? "",
          }))
        )
      ),
      "Rincian"
    );
    return xlsxResponse(wb, `Rekap_SHU_Tertunda_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  return NextResponse.json({ batches: data, sources: ARREAR_SOURCES, targets: ARREAR_TARGETS, bases: ARREAR_BASIS });
}

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("import"),
    year: z.number().int().min(1990).max(2100),
    ratDecisionNo: z.string().min(3).max(100),
    ratDecisionDate: dateStr,
    sourceAccount: z.enum(["3301", "3201", "3202", "2104"]),
    basisType: z.enum(["RAT", "BERITA_ACARA"]).default("RAT"),
    claimDeadline: dateStr.optional().nullable(),
    items: z.array(z.object({ memberRef: z.string().min(1).max(50), fullName: z.string().min(1).max(150), amount: z.number().int().positive().max(1_000_000_000) })).min(1).max(3000),
  }),
  z.object({
    action: z.literal("pay"),
    ids: z.array(z.string().min(1).max(40)).min(1).max(3000),
    method: z.enum(["SUKARELA", "KAS"]),
    referenceNo: z.string().max(100).optional(),
    cashAccountCode: z.string().max(10).optional(),
  }),
  z.object({ action: z.literal("transfer"), year: z.number().int(), target: z.enum(["2103", "3202"]), decisionNo: z.string().min(3).max(100) }),
  z.object({ action: z.literal("cancel"), year: z.number().int(), reason: z.string().min(10).max(300) }),
  z.object({ action: z.literal("approve"), year: z.number().int(), note: z.string().max(300).optional() }),
  z.object({ action: z.literal("reject"), year: z.number().int(), reason: z.string().min(10).max(300) }),
]);

/** POST /api/reports/shu-arrears — import (Ketua/Bendahara) | pay (Bendahara) | transfer & cancel (Ketua) | approve & reject (Pengawas). Peran dicek di service. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["KETUA", "BENDAHARA", "PENGAWAS"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = actionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const row = issue?.path[0] === "items" && typeof issue.path[1] === "number" ? `Baris ${issue.path[1] + 1}: ` : "";
    return NextResponse.json({ error: `${row}Data tidak valid${issue?.path.length ? ` (${issue.path.join(".")})` : ""}` }, { status: 400 });
  }
  const d = parsed.data;
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (d.action === "import") {
        return importShuArrears(tx, {
          actor: user!,
          year: d.year,
          ratDecisionNo: d.ratDecisionNo,
          ratDecisionDate: new Date(`${d.ratDecisionDate}T00:00:00`),
          sourceAccount: d.sourceAccount,
          claimDeadline: d.claimDeadline ? new Date(`${d.claimDeadline}T00:00:00`) : null,
          basisType: d.basisType,
          items: d.items,
        });
      }
      if (d.action === "pay") return payShuArrears(tx, { actor: user!, ids: d.ids, method: d.method, referenceNo: d.referenceNo, cashAccountCode: d.cashAccountCode });
      if (d.action === "approve") return approveShuArrearBatch(tx, { actor: user!, year: d.year, note: d.note });
      if (d.action === "reject") return rejectShuArrearBatch(tx, { actor: user!, year: d.year, reason: d.reason });
      if (d.action === "transfer") return transferUnclaimedArrears(tx, { actor: user!, year: d.year, target: d.target, decisionNo: d.decisionNo });
      return cancelShuArrearBatch(tx, { actor: user!, year: d.year, reason: d.reason });
    }, LONG_TX);
    return NextResponse.json({ result, batches: await listShuArrears(prisma) });
  } catch (err) {
    return errorResponse(err, "Gagal memproses SHU tertunda");
  }
}
