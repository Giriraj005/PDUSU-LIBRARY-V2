# Existing content access

The V2 content reader uses the legacy Firestore collections in place:
- `books` for public catalogue metadata.
- `bookAssets` for private HTML / Drive content and password metadata.
- `purchases`, `manualAccess`, `manualPaidAccess`, and `ytAccessGrants` for existing access decisions.

Access is checked server-side using the verified Firebase UID. Existing direct purchases, approved combo purchases, unit bundles, manual grants and time-limited YouTube grants are recognized. Student profile role fields are not authorization sources.

PDF delivery is restricted to HTTPS sources on the built-in Google Drive host allowlist or exact hosts explicitly configured in `CONTENT_ALLOWED_HOSTS`. Redirects are revalidated, response size is bounded, and the response must begin with the PDF signature. Arbitrary student-supplied URLs are never fetched.

No Firebase Storage is used. Existing PDF/HTML source URLs remain in the existing `bookAssets` documents.
