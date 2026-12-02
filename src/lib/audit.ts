import { Prisma } from "@prisma/client";

export async function logAudit(
  tx: Prisma.TransactionClient,
  params: {
    userId?: string | null;
    role: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Record<string, unknown>;
  }
) {
  await tx.auditLog.create({
    data: {
      userId: params.userId ?? undefined,
      role: params.role,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? undefined,
      detailsJson: params.details ? JSON.stringify(params.details) : undefined,
    },
  });
}

export async function notifyUser(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    title: string;
    message: string;
  }
) {
  await tx.notification.create({
    data: {
      userId: params.userId,
      title: params.title,
      message: params.message,
    },
  });
}
