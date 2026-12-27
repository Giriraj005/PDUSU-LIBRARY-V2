import { NextResponse } from "next/server";
import { AuthenticationError } from "@/lib/auth/verify-id-token";
import { AuthorizationError, requireAdmin } from "@/lib/auth/require-admin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const token = await requireAdmin(request);
    return NextResponse.json({ ok: true, uid: token.uid, email: token.email || null });
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: "Unable to verify administrator access." }, { status: 500 });
  }
}
