import { isIP } from "node:net";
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
  if (isIP(ip) === 6) {
    const v = new URL("https://[" + ip + "]/").hostname.slice(1, -1);
    return !/^[23]/.test(v) || v.startsWith("2001:db8:");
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
async function fixedJson(url: string) {
  const stop = new AbortController(),
    timer = setTimeout(() => stop.abort(), 5600);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Cybervision/1.0 (public record lookup)",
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
type Meta = {
  city?: string;
  region?: string;
  country?: string;
  asn?: number;
  asOrganization?: string;
  timezone?: string;
};
export async function network(request: Request, platform?: { clientIp: string; hosting: "vercel" }) {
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
  if (body.mode === "record") {
    if (!publicDomain(host))
      return reject("Public records require a public domain.");
    const [addresses, records] = await Promise.all([
      dns(host),
      existing(host).catch(() => null),
    ]);
    return json({ addresses, records });
  }
  if (body.mode !== "ip" && body.mode !== "mine")
    return reject("Unknown lookup.");
  const mine = body.mode === "mine";
  const cf = platform ? undefined : (request as Request & { cf?: Meta }).cf;
  let address = mine ? (platform ? platform.clientIp : request.headers.get("cf-connecting-ip") || "") : host;
  let resolved: string[] = [];
  if (mine && (!isIP(address) || reserved(address)))
    return reject(
      "The hosting network did not provide your public address.",
      503,
    );
  if (!isIP(address)) {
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
  const rows: Record<string, string> = {
    "IP address": address,
    "IP version": "IPv" + isIP(address),
  };
  if (resolved.length)
    Object.assign(rows, { Domain: host, "DNS addresses": resolved.join(", ") });
  if (reserved(address))
    return json({
      rows: {
        ...rows,
        Scope: "Private or reserved address",
        Location: "Public geolocation does not apply.",
      },
    });
  let data;
  if (!mine || !cf?.asn || !cf.city) {
    try {
      data = await fixedJson("https://ipwho.is/" + encodeURIComponent(address));
      if (data.success === false) data = null;
    } catch {}
  }
  const edge = mine ? cf : undefined;
  const org = edge?.asOrganization || data?.connection?.org,
    asn = edge?.asn || data?.connection?.asn;
  const location = join(
    edge?.city || data?.city,
    edge?.region || data?.region,
    edge?.country || data?.country_code,
  );
  rows["Approximate location"] = location || "Unavailable";
  rows["ASN"] = asn
    ? "AS" + text(asn) + (org ? " — " + text(org) : "")
    : "Unavailable";
  rows["Network organization"] = text(org) || "Unavailable";
  rows["ISP"] = text(data?.connection?.isp || org) || "Unavailable";
  rows["Time zone"] =
    text(edge?.timezone || data?.timezone?.id) || "Unavailable";
  if (data?.connection?.type) rows["Network type"] = text(data.connection.type);
  rows["Source"] =
    [
      resolved.length ? "Google Public DNS" : "",
      edge?.asn ? "Hosting network" : "",
      data ? "IPWhois" : "",
    ]
      .filter(Boolean)
      .join(" + ") || "Address format only";
  return json({ rows, limited: !location && !asn });
}
