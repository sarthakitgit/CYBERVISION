import app from "vinext/server/fetch-handler";
import { network } from "./network";

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext) {
    const path = new URL(request.url).pathname;
    if (path === "/api/ping")
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    if (path === "/api/network" || path === "/api/ip-intelligence")
      return network(request, {
        forceAdvanced: path === "/api/ip-intelligence",
        ipLocateKey: (env as { IPLOCATE_API_KEY?: string } | undefined)
          ?.IPLOCATE_API_KEY,
      });
    return app.fetch(request, env, ctx);
  },
};
