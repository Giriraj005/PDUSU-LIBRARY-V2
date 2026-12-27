import "server-only";
import type { DecodedIdToken } from "firebase-admin/auth";
import { AuthenticationError, verifyRequestIdToken } from "./verify-id-token";

export class AuthorizationError extends Error {
  constructor(message = "Administrator access is required.") {
    super(message);
    this.name = "AuthorizationError";
  }
}

function configuredAdminEmails(): Set<string> {
  const configured = [process.env.ADMIN_EMAIL, process.env.ADMIN_EMAILS || ""]
    .filter(Boolean)
    .flatMap((value) => String(value).split(","));
  return new Set(configured.map((value) => value.trim().toLowerCase()).filter(Boolean));
}

export function hasAdminAccess(token: DecodedIdToken): boolean {
  const hasAdminClaim = token.admin === true || token.role === "admin" || token.role === "superadmin";
  const isConfiguredAdmin = token.email_verified === true && Boolean(token.email) && configuredAdminEmails().has(String(token.email).toLowerCase());
  return hasAdminClaim || isConfiguredAdmin;
}

export async function requireAdmin(request: Request): Promise<DecodedIdToken> {
  let token: DecodedIdToken;
  try {
    token = await verifyRequestIdToken(request);
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError();
  }

  // Server-issued claims are preferred. The legacy ADMIN_EMAIL setting remains
  // supported as a server-controlled compatibility allowlist; profile fields
  // and client-provided role values are never authorization sources.
  if (!hasAdminAccess(token)) throw new AuthorizationError();
  return token;
}
