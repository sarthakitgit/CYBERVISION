import { isIP } from "node:net";
import { privacySignals, riskRows } from "../lib/ip-advanced.ts";
import { advancedLimiter } from "./ip-rate-limit.ts";
import { reverseName, LookupCache } from "../lib/ip-intermediate.ts";
import { publicDomain, cleanUrl } from "../lib/links.ts";

const fixedHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: fixedHeaders });
const reject = (message: string, status = 400) =>
  json({ error: message }, status);
const text = (v: unknown, max = 180) =>
  typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : "";
const join = (...v: unknown[]) =>
  v
    .map((s) => text(s))
    .filter(Boolean)
    .join(", ");
function reserved(ip: string) {
  if (ip.includes("%")) return true;
  if (isIP(ip) === 6) {
    const v = new URL("https://[" + ip + "]/").hostname.slice(1, -1);
    return (
      !/^[23]/.test(v) ||
      v.startsWith("2001:db8:") ||
      /^3fff:(?:[0-9a-f]{1,3}:|:)/.test(v)
    );
  }
  const [a, b, c] = ip.split(".").map(Number);
  return (
    [0, 10, 127].includes(a) ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 2 || c === 0)))) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}
async function fixedJson(url: string, key?: string) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), 5600);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Cybervision/3.0 (public record lookup)",
        ...(key ? { "X-API-Key": key } : {}),
      },
      redirect: "error",
      signal: stop.signal,
    });
    if (!res.ok) throw Error("Provider unavailable");
    return (await res.json()) as Record<string, any>;
  } finally {
    clearTimeout(timer);
  }
}
async function dns(host: string) {
  const lookup = async (type: "A" | "AAAA") => {
    const data = await fixedJson(
      "https://dns.google/resolve?name=" +
        encodeURIComponent(host) +
        "&type=" +
        type +
        "&edns_client_subnet=0.0.0.0%2F0",
    );
    return (data.Answer || [])
      .map((a: { data: string }) => a.data)
      .filter((v: string) => typeof v === "string" && isIP(v) && !reserved(v))
      .slice(0, 6) as string[];
  };
  return (
    await Promise.all([
      lookup("A").catch(() => []),
      lookup("AAAA").catch(() => []),
    ])
  ).flat();
}
// Only fixed provider hosts are contacted. No URL from a user is fetched.
async function existing(host: string) {
  const result = await fixedJson(
    "https://urlscan.io/api/v1/search/?q=" +
      encodeURIComponent('task.domain:"' + host + '"') +
      "&size=8",
  );
  const records = [];
  for (const hit of result.results || []) {
    try {
      const original = new URL(hit.task.url),
        end = new URL(hit.page.url);
      if (
        original.hostname !== host ||
        original.username ||
        original.password ||
        original.search ||
        original.hash ||
        !["http:", "https:"].includes(end.protocol)
      )
        continue;
      if (!/^[1-5]\d\d$/.test(String(hit.page.status))) continue;
      records.push({
        original: original.href.slice(0, 4097),
        final: cleanUrl(end).slice(0, 800),
        ip: isIP(hit.page.ip || "") ? hit.page.ip : "",
        status: text(hit.page.status),
        time: text(hit.task.time),
      });
    } catch {}
  }
  return records;
}
type Platform = {
  clientIp?: string;
  hosting?: "vercel";
  ipLocateKey?: string;
  forceAdvanced?: boolean;
  localDevelopment?: boolean;
};
function coordinates(value: unknown, max: number) {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= max
    ? String(value)
    : "Unavailable";
}
function canonicalIP(ip: string) {
  return isIP(ip) === 6 && !ip.includes("%")
    ? new URL("https://[" + ip + "]/").hostname.slice(1, -1)
    : ip;
}
function asnLabel(value: unknown) {
  const v = text(value);
  return /^(AS)?[0-9]+$/i.test(v) ? "AS" + v.replace(/^AS/i, "") : "";
}
type GeoResult = { rows: Record<string, string>; limited: boolean };
const geoCache = new LookupCache<GeoResult>();
const ptrCache = new LookupCache<string>();
async function reverseDNS(address: string): Promise<string> {
  const cached = ptrCache.get(address);
  if (cached !== undefined) return cached;
  try {
    const data = await fixedJson(
      "https://dns.google/resolve?name=" +
        encodeURIComponent(reverseName(address)) +
        "&type=PTR&edns_client_subnet=0.0.0.0%2F0",
    );
    if (data.Status !== 0 && data.Status !== 3) return "Unavailable";
    const answers = Array.isArray(data.Answer) ? data.Answer : [];
    const names = [
      ...new Set(
        answers
          .filter(
            (row: any) => row?.type === 12 && typeof row.data === "string",
          )
          .map((row: any) => row.data.replace(/\.$/, ""))
          .filter((name: string) => publicDomain(name)),
      ),
    ].slice(0, 6);
    const result = names.join(", ") || "No PTR record";
    ptrCache.set(address, result);
    return result;
  } catch {
    return "Unavailable";
  }
}
export async function network(request: Request, platform?: Platform) {
  if (request.method !== "POST") return reject("Use POST.", 405);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    !request.headers.get("x-cybervision")
  )
    return reject("Invalid request.", 415);
  if (Number(request.headers.get("content-length")) > 2048)
    return reject("Input too long.", 413);
  let body;
  try {
    const data = await request.text();
    if (data.length > 2048) return reject("Input too long.", 413);
    body = JSON.parse(data);
  } catch {
    return reject("Invalid input.");
  }
  if (!body || typeof body.host !== "string" || body.host.length > 255)
    return reject("Enter a valid IP address or hostname.");
  const host = body.host.toLowerCase().trim().replace(/\.$/, "");
  const mode = platform?.forceAdvanced ? "advanced" : body.mode;
  const advanced = mode === "advanced",
    countryCheck = mode === "country-check";
  let rateHeaders: Record<string, string> = {};
  const respond = (value: unknown, status = 200) =>
    Response.json(value, {
      status,
      headers: { ...fixedHeaders, ...rateHeaders },
    });
  if (advanced || countryCheck) {
    const raw =
      platform?.hosting === "vercel"
        ? platform.clientIp
        : request.headers.get("cf-connecting-ip");
    const caller =
      raw && isIP(raw) && !raw.includes("%")
        ? canonicalIP(raw)
        : platform?.localDevelopment
          ? "local-dev"
          : null;
    if (!caller) return reject("Trusted client address unavailable.", 503);
    const rate = advancedLimiter.take(caller);
    rateHeaders = rate.headers as Record<string, string>;
    if (!rate.allowed)
      return respond({ error: "Rate limit reached. Try again shortly." }, 429);
  }
  if (mode === "record") {
    if (!publicDomain(host))
      return reject("Public records require a public domain.");
    const [addresses, records] = await Promise.all([
      dns(host),
      existing(host).catch(() => null),
    ]);
    return json({ addresses, records });
  }
  const intermediate = mode === "intel";
  if (
    mode !== "ip" &&
    mode !== "mine" &&
    !intermediate &&
    !advanced &&
    !countryCheck
  )
    return reject("Unknown lookup.");
  const mine = mode === "mine" || countryCheck;
  let address = mine
    ? platform?.hosting === "vercel"
      ? platform.clientIp || ""
      : request.headers.get("cf-connecting-ip") || ""
    : host;
  let resolved: string[] = [];
  if (mine && (!isIP(address) || reserved(address)))
    return reject(
      "The hosting network did not provide your public address.",
      503,
    );
  if (!isIP(address)) {
    if (intermediate || advanced)
      return respond({ error: "Enter a valid IPv4 or IPv6 address." }, 400);
    if (!publicDomain(host))
      return reject("Use a valid IPv4, IPv6 or public domain name.");
    resolved = await dns(host);
    if (!resolved.length)
      return reject(
        "No public DNS address returned. Check the domain or try again.",
        404,
      );
    address = resolved[0];
  }
  address = canonicalIP(address);
  const rows: Record<string, string> = {
    "IP address": address,
    "IP version": "IPv" + isIP(address),
  };
  if (resolved.length)
    Object.assign(rows, { Domain: host, "DNS addresses": resolved.join(", ") });
  if (reserved(address))
    return respond({
      rows: {
        ...rows,
        Scope: "Private or reserved address",
        Location: "Public geolocation does not apply.",
        ...(advanced
          ? {
              "Risk assessment":
                "Not applicable to private or reserved addresses",
            }
          : {}),
      },
    });
  // Exactly one geolocation provider per lookup. No browser fallback or retries.
  // IPLocate is preferred when the deployment owner configures a secret key.
  // Existing installations without a key keep their legacy HTTPS provider.
  const key = platform?.ipLocateKey?.trim();
  const provider = key ? "IPLocate" : "IPWhois";
  const cacheKey = provider + ":" + (advanced ? "advanced:" : "") + address;
  const cached = intermediate || advanced ? geoCache.get(cacheKey) : undefined;
  if (cached)
    return respond({
      rows: {
        ...cached.rows,
        ...(intermediate ? { "Reverse DNS": await reverseDNS(address) } : {}),
        Lookup: "Cached (up to 15 min)",
      },
      limited: cached.limited,
    });
  const ptr = intermediate ? reverseDNS(address) : undefined;
  let data: Record<string, any> | undefined;
  try {
    const url = key
      ? "https://iplocate.io/api/lookup/" + encodeURIComponent(address)
      : "https://ipwho.is/" + encodeURIComponent(address);
    const value = await fixedJson(url, key);
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      value.success !== false &&
      !value.error &&
      (!value.ip ||
        (typeof value.ip === "string" &&
          isIP(value.ip) &&
          canonicalIP(value.ip) === address))
    )
      data = value;
  } catch {
    // Provider errors (including quota/auth failures) never expose credentials.
  }
  if (countryCheck) {
    const code =
      typeof data?.country_code === "string" &&
      /^[A-Z]{2}$/.test(data.country_code)
        ? data.country_code
        : "Unavailable";
    const name = text(data?.country);
    return respond({
      rows: {
        Country: name || "Unavailable",
        "Country code": code,
        Source: provider,
      },
      limited: code === "Unavailable" || !name,
    });
  }
  const country = text(data?.country || data?.country_code),
    region = text(key ? data?.subdivision : data?.region),
    city = text(data?.city),
    latitude = coordinates(data?.latitude, 90),
    longitude = coordinates(data?.longitude, 180),
    timezone = text(key ? data?.time_zone : data?.timezone?.id),
    org = text(key ? data?.asn?.name : data?.connection?.org),
    asn = asnLabel(key ? data?.asn?.asn : data?.connection?.asn);
  // An ASN owner or hosting provider isn't necessarily an ISP.
  const isp = text(
    key
      ? data?.company?.type === "isp"
        ? data.company.name
        : data?.asn?.type === "isp"
          ? data.asn.name
          : ""
      : data?.connection?.isp,
  );
  const location = join(city, region, country);
  Object.assign(rows, {
    Country: country || "Unavailable",
    Region: region || "Unavailable",
    City: city || "Unavailable",
    "Approximate location": location || "Unavailable",
    Latitude: latitude,
    Longitude: longitude,
    ISP: isp || "Unavailable",
    "Time zone": timezone || "Unavailable",
    // Preserve legacy fields; no new advanced intelligence has been introduced.
    ASN: asn ? asn + (org ? " — " + org : "") : "Unavailable",
    "Network organization": org || "Unavailable",
    Source: provider + (resolved.length ? " + Google Public DNS" : ""),
  });
  if (!key && data?.connection?.type)
    rows["Network type"] = text(data.connection.type);
  const limited =
    !location &&
    !asn &&
    !isp &&
    !timezone &&
    latitude === "Unavailable" &&
    longitude === "Unavailable";
  if (intermediate) {
    rows["ASN owner"] = org || "Unavailable";
    rows["ASN number"] = asn || "Unavailable";
    if (!limited) geoCache.set(cacheKey, { rows: { ...rows }, limited });
    rows["Reverse DNS"] = await ptr!;
    rows["Lookup"] = "Fresh";
  }
  if (advanced) {
    Object.assign(rows, riskRows(privacySignals(data, provider)));
    rows["Intelligence source"] = provider;
    if (!limited && data)
      geoCache.set(cacheKey, { rows: { ...rows }, limited });
    rows.Lookup = "Fresh";
  }
  return respond({ rows, limited });
}
