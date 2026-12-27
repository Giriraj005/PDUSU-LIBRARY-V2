# Repository structure

- `apps/web`: Next.js student/admin application and API routes.
- `apps/result-worker`: independently deployed result automation service.
- `packages/shared-types`: shared domain contracts.
- `packages/validation`: reusable input validation.
- `docs/v2`: architecture, data model, legacy mapping, security and roadmap.
- `tests`: unit, integration, security and end-to-end suites.

Feature modules live under `apps/web/src/modules` and UI routes under `apps/web/src/app`. Keep business logic out of route components; routes should call module services.
