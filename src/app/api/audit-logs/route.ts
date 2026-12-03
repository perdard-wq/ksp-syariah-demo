import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser, canView } from "@/lib/auth";

/**
 * GET /api/audit-logs?q=&action=&userId=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=1[&format=xlsx]
 * Jejak audit seluruh aksi (hanya baca) untuk Pengawas & Ketua.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!canView(user, ["PENGAWAS", "KETUA", "ADMIN"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim();
  const action = sp.get("action")?.trim();
  const userId = sp.get("userId")?.trim();
  const from = sp.get("from");
  const to = sp.get("to");
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const pageSize = 50;

  const where: Prisma.AuditLogWhereInput = {
    ...(action ? { action } : {}),
    ...(userId ? { userId } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? { gte: new Date(`${from}T00:00:00`) } : {}),
            ...(to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? { lte: new Date(`${to}T23:59:59`) } : {}),
          },
        }
      : {}),
    ...(q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { entityType: { contains: q, mode: "insensitive" } },
            { detailsJson: { contains: q, mode: "insensitive" } },
            { user: { fullName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  if (sp.get("format") === "xlsx") {
    const logs = await prisma.auditLog.findMany({ where, include: { user: { select: { fullName: true, username: true } } }, orderBy: { createdAt: "desc" }, take: 20000 });
    const ws = XLSX.utils.json_to_sheet(
      logs.map((l) => ({
        Waktu: l.createdAt.toLocaleString("id-ID"),
        Pengguna: l.user?.fullName ?? "Sistem",
        Username: l.user?.username ?? "",
        Peran: l.role,
        Aksi: l.action,
        Objek: l.entityType,
        "ID Objek": l.entityId ?? "",
        Rincian: l.detailsJson ?? "",
      }))
    );
    ws["!cols"] = [{ wch: 20 }, { wch: 28 }, { wch: 14 }, { wch: 22 }, { wch: 26 }, { wch: 22 }, { wch: 28 }, { wch: 80 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Audit_Trail");
    return new NextResponse(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Audit_Trail_${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  }

  const [total, logs, actions, users] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { username: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.auditLog.groupBy({ by: ["action"], _count: true, orderBy: { action: "asc" } }),
    prisma.user.findMany({ where: { auditLogs: { some: {} } }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }),
  ]);

  return NextResponse.json({ logs, total, page, pageSize, actions: actions.map((a) => ({ action: a.action, count: a._count })), users });
}
