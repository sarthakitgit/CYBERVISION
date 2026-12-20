import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { createHash } from "node:crypto";
import { validateTarget } from "./url-intelligence.ts";
import { acceptableTarget } from "../lib/url-intelligence.ts";
import {
  canonicalSnapshotURL,
  selectSnapshot,
  compareIcon,
  type ReferenceIcon,
} from "../lib/url-tier3.ts";
const LIMIT = 256 * 1024;
const SHOT_LIMIT = 2 * 1024 * 1024;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export function imageFormat(data: Buffer) {
  if (data.subarray(0, 8).equals(PNG)) return "png";
  if (
    data.length >= 6 &&
    data[0] === 0 &&
    data[1] === 0 &&
    data[2] === 1 &&
    data[3] === 0
  )
    return "ico";
  if (
    data.subarray(0, 6).toString() === "GIF87a" ||
    data.subarray(0, 6).toString() === "GIF89a"
  )
    return "gif";
  if (data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255)
    return "jpeg";
  if (
    data.subarray(0, 4).toString() === "RIFF" &&
    data.subarray(8, 12).toString() === "WEBP"
  )
    return "webp";
  return null;
}
async function limited(response: Response, limit: number) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length") || 0) > limit
  )
    throw Error("Provider response unavailable");
  const reader = response.body.getReader();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw Error("Provider response too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
type Fetcher = typeof fetch;
export async function historicalScreenshot(
  url: URL,
  signal: AbortSignal,
  fetcher: Fetcher = fetch,
) {
  if (!canonicalSnapshotURL(url.href) || !acceptableTarget(url))
    return {
      status:
        "Unavailable: use a public HTTP(S) URL without query or fragment.",
    };
  try {
    // Only the public hostname is sent to search. Match the full non-sensitive URL locally.
    const search =
      "https://urlscan.io/api/v1/search/?q=" +
      encodeURIComponent('task.domain:"' + url.hostname + '"') +
      "&size=30";
    const res = await fetcher(search, {
      signal,
      redirect: "error",
      cache: "no-store",
    });
    const record = selectSnapshot(
      JSON.parse((await limited(res, 768 * 1024)).toString("utf8")),
      url.href,
    );
    if (!record)
      return { status: "No exact public capture in recent search results" };
    const shot = await fetcher(
      "https://urlscan.io/screenshots/" + record.uuid + ".png",
      { signal, redirect: "error", cache: "no-store" },
    );
    if (
      !shot.headers.get("content-type")?.toLowerCase().startsWith("image/png")
    )
      throw Error("Not PNG");
    const data = await limited(shot, SHOT_LIMIT);
    if (imageFormat(data) !== "png") throw Error("Not PNG");
    return {
      status: "Historical public capture",
      date: record.date,
      final: record.final,
      image: "data:image/png;base64," + data.toString("base64"),
    };
  } catch {
    return {
      status: "Public capture unavailable (provider, quota or image size)",
    };
  }
}
// No HTML parsing or rendering, no redirects, fixed port, public IPv4 pinned.
export async function fetchIcon(url: URL, signal: AbortSignal) {
  try {
    const ip = await validateTarget(url);
    if (signal.aborted) return null;
    const data = await new Promise<Buffer>((resolve, reject) => {
      const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
        url,
        {
          method: "GET",
          agent: false,
          family: 4,
          signal,
          lookup: (_h, _o, cb) => cb(null, ip, 4),
          headers: {
            "User-Agent": "CYBERVISION-Favicon/1.0",
            Accept: "image/*",
            "Accept-Encoding": "identity",
          },
        },
        (res) => {
          if (
            res.statusCode !== 200 ||
            Number(res.headers["content-length"] || 0) > LIMIT ||
            (res.headers["content-encoding"] &&
              res.headers["content-encoding"] !== "identity")
          ) {
            res.destroy();
            reject(Error("Unavailable"));
            return;
          }
          let length = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            length += chunk.length;
            if (length > LIMIT) {
              res.destroy();
              reject(Error("Too large"));
            } else chunks.push(chunk);
          });
          res.on("end", () => resolve(Buffer.concat(chunks)));
          res.on("error", reject);
          res.on("aborted", () => reject(Error("Aborted")));
        },
      );
      req.on("error", reject);
      req.setTimeout(2400, () => req.destroy(Error("Timeout")));
      req.end();
    });
    if (!imageFormat(data)) return null;
    return createHash("sha256").update(data).digest("hex");
  } catch {
    return null;
  }
}
const brandURLs = [
  {
    brand: "Google",
    domain: "google.com",
    url: "https://www.google.com/favicon.ico",
  },
  {
    brand: "GitHub",
    domain: "github.com",
    url: "https://github.githubassets.com/favicons/favicon.png",
  },
  {
    brand: "Microsoft",
    domain: "microsoft.com",
    url: "https://www.microsoft.com/favicon.ico",
  },
  {
    brand: "PayPal",
    domain: "paypal.com",
    url: "https://www.paypal.com/favicon.ico",
  },
];
let refsCache: ReferenceIcon[] = [];
let expires = 0;
let pending: Promise<ReferenceIcon[]> | undefined;
async function references() {
  if (Date.now() < expires) return refsCache;
  if (pending) return pending;
  pending = (async () => {
    const signal = AbortSignal.timeout(6000);
    const refs = await Promise.all(
      brandURLs.map(async (b) => {
        const hash = await fetchIcon(new URL(b.url), signal);
        return hash ? { brand: b.brand, domain: b.domain, hash } : null;
      }),
    );
    refsCache = refs.filter((r): r is ReferenceIcon => !!r);
    expires = Date.now() + (refsCache.length ? 3600000 : 120000);
    return refsCache;
  })();
  try {
    return await pending;
  } finally {
    pending = undefined;
  }
}
export async function faviconIntelligence(url: URL, signal: AbortSignal) {
  if (!acceptableTarget(url))
    return { status: "Blocked: unsupported or restricted URL" };
  // Validate original destination before requesting its fixed favicon path.
  try {
    await validateTarget(url);
  } catch {
    return { status: "Blocked or unresolved public destination" };
  }
  const [hash, refs] = await Promise.all([
    fetchIcon(new URL("/favicon.ico", url.origin), signal),
    references(),
  ]);
  if (!hash)
    return {
      status: "No supported favicon at /favicon.ico (redirects not followed)",
      coverage: refs.length,
    };
  const result = compareIcon(url.hostname, hash, refs);
  return {
    status: result.foreign.length
      ? "Brand icon match on another hostname — review"
      : result.matches.length
        ? "Known brand icon byte match"
        : refs.length
          ? "No exact match in available references"
          : "Reference icons unavailable",
    hash,
    ...result,
  };
}
