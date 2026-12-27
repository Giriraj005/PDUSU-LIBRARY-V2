import { NextResponse } from "next/server";
import { getResultOptions } from "@/modules/result-alerts/options";

export const runtime = "nodejs";
export const revalidate = 120;

export async function GET() {
  const options = await getResultOptions();
  return NextResponse.json({ success: true, options }, {
    headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600" }
  });
}
