import { NextResponse } from "next/server";
import { ServiceError } from "./services/errors";

/** Ubah error dari service menjadi respons JSON yang konsisten. */
export function errorResponse(err: unknown, fallback = "Gagal memproses permintaan") {
  if (err instanceof ServiceError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  // Detail teknis hanya ke log server; pengguna menerima pesan umum.
  console.error(err);
  return NextResponse.json({ error: `${fallback}. Silakan coba lagi atau hubungi PJ aplikasi.` }, { status: 500 });
}
