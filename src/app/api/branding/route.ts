import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { brandingInfo } from "@/lib/branding";

export const dynamic = "force-dynamic";

// GET /api/branding — apakah logo & stempel sudah diunggah (+ versi untuk cache-busting)
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await brandingInfo(), { headers: { "Cache-Control": "no-store" } });
}
