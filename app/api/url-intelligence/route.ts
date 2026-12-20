import { analyze } from "../../../worker/url-intelligence.ts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;
const counts = new Map<string, number>();
let windowId = 0,
  total = 0;
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const reply = (body: unknown, status = 200) =>
    Response.json(body, { status, headers });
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
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== windowId) {
    windowId = minute;
    total = 0;
    counts.clear();
  }
  const caller =
    process.env.VERCEL === "1"
      ? request.headers.get("x-forwarded-for") || "unknown"
      : "local";
  if (total >= 12 || (counts.get(caller) || 0) >= 3)
    return Response.json(
      { error: "Too many lookups. Try again in a minute." },
      {
        status: 429,
        headers: {
          ...headers,
          "Retry-After": String(60 - (Math.floor(Date.now() / 1000) % 60)),
        },
      },
    );
  total++;
  counts.set(caller, (counts.get(caller) || 0) + 1);
  try {
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 18000) return reply({ error: "Input too large" }, 413);
    const body = (await request.json()) as { url?: unknown } | null;
    if (!body || typeof body.url !== "string" || body.url.length > 4096)
      return reply({ error: "Enter a URL" }, 400);
    const result = await analyze(
      body.url,
      {
        vt: process.env.VIRUSTOTAL_API_KEY,
        google: process.env.GOOGLE_SAFE_BROWSING_API_KEY,
        urlhaus: process.env.URLHAUS_AUTH_KEY,
      },
      AbortSignal.timeout(10500),
    );
    return reply(result);
  } catch {
    return reply({ error: "Invalid URL or lookup unavailable" }, 400);
  }
}
