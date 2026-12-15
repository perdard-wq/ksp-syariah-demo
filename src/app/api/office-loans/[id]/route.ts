import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { transitionOfficeLoan } from "@/lib/services/officeLoans";

const schema = z.object({
  action: z.enum(["APPROVE", "REJECT", "DISBURSE", "PAY"]),
  amount: z.number().int().positive().optional(),
  note: z.string().max(300).optional(),
  rejectionReason: z.string().max(300).optional(),
  transferRef: z.string().max(100).optional(),
  cashAccountCode: z.string().max(20).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** POST /api/office-loans/:id — setujui / tolak / cairkan / catat pembayaran. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });
  const { date, ...rest } = parsed.data;
  try {
    const loan = await prisma.$transaction((tx) =>
      transitionOfficeLoan(tx, { actor: user, id, ...rest, at: date ? new Date(`${date}T12:00:00`) : undefined })
    );
    return NextResponse.json({ loan });
  } catch (err) {
    return errorResponse(err, "Gagal memproses pinjaman kantor");
  }
}
