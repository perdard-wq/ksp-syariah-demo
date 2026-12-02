import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { transitionLoan } from "@/lib/services/loans";
import { errorResponse } from "@/lib/api";

const transitionSchema = z.object({
  action: z.enum(["VERIFY", "APPROVE", "REJECT", "DISBURSE", "EARLY_PAYOFF", "PAY_INSTALLMENT"]),
  rejectionReason: z.string().optional(),
  transferRef: z.string().optional(),
  supplierName: z.string().optional(),
  purchaseReceiptNo: z.string().optional(),
  paymentMethod: z.enum(["TUNAI", "TRANSFER"]).optional(),
  cashAccountCode: z.string().max(10).optional(),
  incomeConfirmed: z.boolean().optional(),
  verificationNote: z.string().max(300).optional(),
  serviceFeeMethod: z.enum(["TUNAI", "POTONG_GAJI"]).optional(),
  disbursedDate: z.string().optional(),
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const parsed = transitionSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Aksi tidak valid" }, { status: 400 });
  }
  const { disbursedDate, ...rest } = parsed.data;

  try {
    const loan = await prisma.$transaction((tx) =>
      transitionLoan(tx, {
        actor: user,
        loanId: id,
        ...rest,
        at: rest.action === "DISBURSE" && disbursedDate ? new Date(disbursedDate) : undefined,
      })
    );
    // Peringatan bila rekap payroll DRAFT jadi usang karena pembayaran di luar payroll
    const staleBatches =
      rest.action === "EARLY_PAYOFF" || rest.action === "PAY_INSTALLMENT"
        ? await prisma.payrollBatch.findMany({ where: { status: "DRAFT", needsRecalc: true }, select: { period: true } })
        : [];
    return NextResponse.json({ loan, stalePeriods: staleBatches.map((b) => b.period) });
  } catch (err) {
    return errorResponse(err, "Gagal memproses transaksi");
  }
}
