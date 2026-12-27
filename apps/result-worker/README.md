# Existing PDUSU result worker — hardened monorepo implementation

This workspace reimplements the API contract of the already-deployed legacy result worker using a hardened Playwright/Express Cloudflare Container service. It preserves the server API routes, official form mapping, result lookup flow and manual CAPTCHA lifecycle. The internal browser parser has been simplified and strengthened; it is not a byte-for-byte copy of the original fetcher, so a live portal smoke test is mandatory before any production cutover.

Preserve the existing Cloudflare Worker name, Durable Object class, binding, migration tag and production service until an explicitly approved cutover.

The manual CAPTCHA session API supports manual admin handling in the existing CAPTCHA queue; the worker does not automate CAPTCHA solving. Do not create or deploy a replacement worker while the current production service remains in use.

## Contract
- `POST /fetch-result`: server-to-server result lookup.
- `GET /fetch-result`: legacy-compatible query payload; authentication remains header-only.
- `GET /fetch-options`: fetch dropdown options from an approved form.
- `POST /captcha/start`, `/captcha/submit`, `/captcha/close`: human-entered CAPTCHA session lifecycle.
- `GET /health`: container readiness probe.

## Security
- Worker secret is accepted only in `x-worker-secret`; query-string and JSON-body secrets are rejected.
- Form URLs must exactly match one of the six canonical Shekhawati result form URLs. Browser navigations stay on the official HTTPS host and approved form paths; off-host requests are aborted.
- Roll number, year option, result type, DOB and CAPTCHA inputs are validated.
- CAPTCHA remains human-entered; no OCR or automated CAPTCHA solving is used.
- Logs do not include student identifiers, DOB, CAPTCHA text, result HTML or marks.
- Result responses use no-store; worker errors are generic.

## Runtime
The Playwright Chromium container listens on port 3000. Requests route to the existing singleton Durable Object name `cf-singleton-container`, preserving the name used by the legacy `getContainer(env.RESULT_WORKER)` helper. The existing `ResultWorker` class and `v1` migration tag are preserved. The old `@cloudflare/containers` wrapper is replaced by Cloudflare's Durable Object Container API while retaining the existing default scheduling policy and image definition.

## Local verification
From repository root: `npm test`. Container smoke testing additionally requires Docker, Playwright Chromium and outbound access to the official university result portal. Never test with student-supplied URLs.

## Deployment gate
Do not run `wrangler deploy`, alter Cloudflare secrets, or switch the existing production worker until the owner approves a cutover window and the current production configuration, migration, image and rollback plan are verified.
