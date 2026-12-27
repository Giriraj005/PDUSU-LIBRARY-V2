import "server-only";
import type { DecodedIdToken } from "firebase-admin/auth";
import { adminAuth } from "@/lib/firebase/admin";

export class AuthenticationError extends Error {
  constructor(message = "A valid Firebase sign-in is required.") {
    super(message);
    this.name = "AuthenticationError";
  }
}

export async function verifyRequestIdToken(request: Request): Promise<DecodedIdToken> {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) throw new AuthenticationError();
  const auth = adminAuth();
  try {
    return await auth.verifyIdToken(match[1], true);
  } catch {
    throw new AuthenticationError("Your session is invalid or expired. Please sign in again.");
  }
}
