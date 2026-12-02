/** Error bisnis yang membawa kode status HTTP agar route handler bisa memetakannya. */
export class ServiceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ServiceError";
  }
}

export const badRequest = (msg: string) => new ServiceError(400, msg);
export const forbidden = (msg: string) => new ServiceError(403, msg);
export const notFound = (msg: string) => new ServiceError(404, msg);

/** Opsi standar transaksi interaktif Prisma (proses payroll/migrasi bisa > 5 detik). */
export const LONG_TX = { timeout: 60_000, maxWait: 10_000 } as const;
