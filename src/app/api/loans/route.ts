import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { applyLoan } from "@/lib/services/loans";
import { errorResponse } from "@/lib/api";

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const scope = req.nextUrl.searchParams.get("scope");
  const isOfficer = hasAnyRole(user, [
    "ADMIN",
    "SEKRETARIS",
    "VERIFIKATUR",
    "KETUA",
    "WAKIL_KETUA",
    "BENDAHARA",
    "PENGAWAS",
  ]);

  const where =
    !isOfficer || scope === "mine"
      ? { memberId: user.memberId ?? "__none__" }
      : {};

  const loans = await prisma.loan.findMany({
    where,
    include: {
      member: {
        select: { id: true, memberNumber: true, employeeId: true, fullName: true, department: true, employmentType: true },
      },
      installments: {
        orderBy: { installmentNo: "asc" },
      },
    },
    orderBy: { appliedAt: "desc" },
  });

  return NextResponse.json({ loans });
}

const applyLoanSchema = z.object({
  type: z.enum(["CASH", "GOODS"]),
  memberId: z.string().optional(),
  amount: z.number().int().positive(),
  tenorMonths: z.number().int().min(1).max(60),
  goodsName: z.string().optional(),
  productUrl: z.string().max(1000).optional(),
  downPayment: z.number().int().min(0).optional(),
  notes: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = applyLoanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data pengajuan pinjaman tidak valid" }, { status: 400 });
  }

  try {
    const loan = await prisma.$transaction((tx) => applyLoan(tx, { actor: user, ...parsed.data }));
    return NextResponse.json({ loan }, { status: 201 });
  } catch (err) {
    return errorResponse(err, "Gagal mengajukan pinjaman");
  }
}
