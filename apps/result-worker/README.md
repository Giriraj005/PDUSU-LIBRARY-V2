# Existing result worker integration

V2 does **not** create a new Cloudflare Worker. The web application reuses the already-deployed legacy result worker using `RESULT_WORKER_URL` and `RESULT_WORKER_SECRET` (or the existing `WORKER_URL` / `WORKER_SECRET` aliases).

The V2 server:
- sends the worker secret only in the `x-worker-secret` header;
- maps stored form keys to fixed official Shekhawati result form URLs;
- never forwards a URL supplied by a student;
- supports the existing `/fetch-result`, `/captcha/start`, `/captcha/submit`, and `/captcha/close` endpoints.

The worker source in the supplied backup still needs to be ported into this directory and hardened before V2 can claim a self-contained monorepo deployment. Do not create or deploy a replacement worker. Do not change the existing worker's production configuration without explicit approval.
