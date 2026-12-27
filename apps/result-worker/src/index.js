import { DurableObject } from "cloudflare:workers";

const PORT = 3000;
const INACTIVITY_TIMEOUT_MS = 6 * 60 * 1000;

export class ResultWorker extends DurableObject {
  starting;

  constructor(ctx, env) {
    super(ctx, env);
    if (ctx.container?.running) {
      void ctx.blockConcurrencyWhile(() => ctx.container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
    }
  }

  async fetch(request) {
    this.starting ??= this.startAndWaitForPort().finally(() => { this.starting = undefined; });
    await this.starting;
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async startAndWaitForPort() {
    const container = this.ctx.container;
    if (!container.running) {
      // Keep the existing default-scheduling Container application. Its image,
      // instance size and network policy remain managed by Wrangler.
      container.start({
        enableInternet: true,
        env: {
          WORKER_SECRET: this.env.WORKER_SECRET,
          INCLUDE_SCREENSHOT: "false",
          PORT: String(PORT)
        }
      });
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    const port = container.getTcpPort(PORT);
    for (let attempt = 0; attempt < 90; attempt++) {
      try {
        const response = await port.fetch("http://container/health", { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Result worker container did not become ready.");
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" && url.hostname !== "localhost") return new Response("HTTPS required", { status: 400 });
    return env.RESULT_WORKER.getByName("cf-singleton-container").fetch(request);
  }
};
