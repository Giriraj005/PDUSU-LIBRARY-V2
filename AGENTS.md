# Repository implementation guardrails

- Read docs/v2 before changing domain behavior.
- Keep student, admin and worker boundaries explicit.
- Verify Firebase ID tokens server-side; never trust client-supplied UID.
- Never authorize admins using editable user profile fields.
- Do not use Firebase Storage.
- Never commit secrets, service-account JSON, private keys or production data.
- Treat both legacy ZIPs as read-only references.
- Add tests for security-sensitive behavior.
- Do not change live Firebase rules/data or deploy production without explicit approval.
