import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser, hasAnyRole } from "@/lib/auth";
import { errorResponse } from "@/lib/api";
import { updateMember } from "@/lib/services/members";

const patchSchema = z.object({
  fullName: z.string().min(2).optional(),
  employeeId: z.string().trim().min(3).optional(),
  payrollGroup: z.enum(["BSI", "BRI", "MANDIRI", "OUTSOURCING", "TRANSFER"]).nullable().optional(),
  department: z.string().min(1).optional(),
  phone: z.string().optional(),
  status: z.enum(["ACTIVE", "LEAVE"]).optional(),
  roles: z.array(z.string()).optional(),
  employmentType: z.enum(["ASN", "PPNPN", "OUTSOURCING"]).optional(),
  positionCode: z.string().nullable().optional(),
  contractEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  monthlyVoluntarySaving: z.number().int().min(0).optional(),
  plannedExitReason: z.enum(["PENSIUN", "PINDAH", "KONTRAK_BERAKHIR", "MENGUNDURKAN_DIRI", "LAINNYA"]).nullable().optional(),
});

/**
 * PATCH /api/members/:id
 * Sekretaris: semua data pegawai & peran. Bendahara: hanya sukarela bulanan & jabatan (memengaruhi potongan).
 */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || !hasAnyRole(user, ["SEKRETARIS", "BENDAHARA"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await context.params;
  const parsed = patchSchema.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Data tidak valid" }, { status: 400 });

  let data = parsed.data;
  // Peran pengurus hanya ditetapkan Admin (menu Akun Pengguna)
  if (!user.roles.includes("ADMIN")) delete data.roles;
  if (!hasAnyRole(user, ["SEKRETARIS"])) {
    data = { monthlyVoluntarySaving: data.monthlyVoluntarySaving, positionCode: data.positionCode };
  }

  try {
    const member = await prisma.$transaction((tx) =>
      updateMember(tx, {
        actor: user,
        memberId: id,
        ...data,
        contractEndDate:
          data.contractEndDate === undefined ? undefined : data.contractEndDate ? new Date(`${data.contractEndDate}T23:59:59`) : null,
      })
    );
    return NextResponse.json({ member });
  } catch (err) {
    return errorResponse(err, "Gagal memperbarui data anggota");
  }
}
