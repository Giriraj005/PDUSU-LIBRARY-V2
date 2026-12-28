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
  if (!hasAdminAccess(token)) {
    const email = String(token.email || "").trim().toLowerCase();
    const isAllowlisted = configuredAdminEmails().has(email);

    if (isAllowlisted && token.email_verified !== true) {
      throw new AuthorizationError("The signed-in admin email is not verified in Firebase Authentication. Verify that account's email, then sign out and sign in again.");
    }

    if (email && !isAllowlisted) {
      throw new AuthorizationError("The signed-in Firebase email does not match the server admin allowlist. Check that you are signing in with the intended admin account.");
    }

    throw new AuthorizationError("No server-issued administrator claim was found for this account. The account must be granted admin access by a trusted server-side process.");
  }
  return token;
}
