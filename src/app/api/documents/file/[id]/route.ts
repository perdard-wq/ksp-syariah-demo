import { promises as fs } from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";

const DOC_DIR = path.join(process.cwd(), "storage", "dokumentasi");

/** GET — tampilkan/unduh lampiran dokumentasi (pengurus & pengawas yang login). */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!hasAnyRole(user, ["BENDAHARA", "SEKRETARIS", "VERIFIKATUR", "KETUA", "WAKIL_KETUA", "PENGAWAS"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await context.params;
  const file = await prisma.activityFile.findUnique({ where: { id } });
  if (!file) return NextResponse.json({ error: "File tidak ditemukan" }, { status: 404 });
  const full = path.resolve(DOC_DIR, file.storedName);
  if (!full.startsWith(DOC_DIR + path.sep)) return NextResponse.json({ error: "Path tidak valid" }, { status: 400 });
  try {
    const data = await fs.readFile(full);
    const download = req.nextUrl.searchParams.get("download") === "1";
    const safeName = file.originalName.replace(/[^\w.\- ]/g, "_");
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Berkas hilang dari penyimpanan server" }, { status: 404 });
  }
}
