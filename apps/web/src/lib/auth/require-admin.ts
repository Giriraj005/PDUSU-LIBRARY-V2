import "server-only";
import type { DecodedIdToken } from "firebase-admin/auth";
import { AuthenticationError, verifyRequestIdToken } from "./verify-id-token";

export class AuthorizationError extends Error {
  constructor(message = "Administrator access is required.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export async function requireAdmin(request: Request): Promise<DecodedIdToken> {
  let token: DecodedIdToken;
  try {
    token = await verifyRequestIdToken(request);
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError();
  }

  // Authorization is based only on server-issued Firebase custom claims.
  // User-editable profile fields and email-address fallbacks are deliberately not trusted.
  if (token.admin !== true && token.role !== "admin" && token.role !== "superadmin") {
    throw new AuthorizationError();
  }
  return token;
}
