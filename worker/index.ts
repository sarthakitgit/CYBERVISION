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
    if (path === "/api/network") return network(request);
    return app.fetch(request, env, ctx);
  },
};
