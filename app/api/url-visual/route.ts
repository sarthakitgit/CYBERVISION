import {
  historicalScreenshot,
  faviconIntelligence,
} from "../../../worker/url-visual.ts";
import { parseLink } from "../../../lib/links.ts";
import { acceptableTarget } from "../../../lib/url-intelligence.ts";
import { validateTarget } from "../../../worker/url-intelligence.ts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;
let minute = -1,
  total = 0;
const callers = new Map<string, number>();
export async function POST(request: Request) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers });
  if (
    request.headers.get("x-cybervision") !== "1" ||
    !request.headers.get("content-type")?.startsWith("application/json")
  )
    return reply({ error: "Invalid request" }, 400);
  const origin = request.headers.get("origin");
  if (
    origin &&
    origin !== new URL(request.url).origin &&
    origin !== "https://" + request.headers.get("host")
  )
    return reply({ error: "Invalid origin" }, 403);
  const current = Math.floor(Date.now() / 60000);
  if (current !== minute) {
    minute = current;
    total = 0;
    callers.clear();
  }
  const caller =
    process.env.VERCEL === "1"
      ? request.headers.get("x-forwarded-for") || "unknown"
      : "local";
  if (total >= 12 || (callers.get(caller) || 0) >= 3)
    return reply({ error: "Rate limit. Try again in a minute." }, 429);
  total++;
  callers.set(caller, (callers.get(caller) || 0) + 1);
  try {
    if (Number(request.headers.get("content-length") || 0) > 18000)
      return reply({ error: "Input too large" }, 413);
    const body = (await request.json()) as {
      url?: unknown;
      mode?: unknown;
    } | null;
    if (
      !body ||
      typeof body.url !== "string" ||
      body.url.length > 4096 ||
      !["screenshot", "favicon"].includes(String(body.mode))
    )
      return reply({ error: "Invalid input" }, 400);
    const { url } = parseLink(body.url);
    if (!acceptableTarget(url))
      return reply({ error: "Blocked: restricted or unsupported URL" }, 400);
    const signal = AbortSignal.timeout(9500);
    if (body.mode === "screenshot") {
      try {
        await validateTarget(url);
      } catch {
        return reply(
          { error: "Blocked or unresolved public destination" },
          400,
        );
      }
      return reply(await historicalScreenshot(url, signal));
    }
    return reply(await faviconIntelligence(url, signal));
  } catch {
    return reply({ error: "Invalid URL or provider unavailable" }, 400);
  }
}
