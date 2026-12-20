import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { domainToUnicode } from "node:url";
import { connect, checkServerIdentity } from "node:tls";
import { X509Certificate } from "node:crypto";
import {
  acceptableTarget,
  brandSignals,
  isPublicIPv4,
} from "../lib/url-intelligence.ts";
import { cleanUrl, parseLink } from "../lib/links.ts";

type Rows = Record<string, string>;
type Keys = { vt?: string; google?: string; urlhaus?: string };
type Hop = { url: string; status: string };
type Resolver = (host: string) => Promise<string[]>;
type Head = (
  url: URL,
  ip: string,
  signal: AbortSignal,
) => Promise<{ status: number; location?: string }>;
const resolveV4: Resolver = async (host) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answers = await Promise.race([
      lookup(host, { family: 4, all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS timeout")), 1800);
      }),
    ]);
    return answers.map((a) => a.address);
  } finally {
    clearTimeout(timer);
  }
};
const head: Head = (url, ip, signal) =>
  new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      {
        method: "HEAD",
        agent: false,
        family: 4,
        signal,
        headers: { "User-Agent": "CYBERVISION-URL-Check/1.0", Accept: "*/*" },
        lookup: (_host, _options, cb) => cb(null, ip, 4),
      },
      (res) => {
        const result = {
          status: res.statusCode || 0,
          location: res.headers.location,
        };
        res.destroy();
        resolve(result);
      },
    );
    req.on("error", reject);
    req.setTimeout(2200, () => req.destroy(new Error("Timeout")));
    req.end();
  });
export async function validateTarget(url: URL, resolve: Resolver = resolveV4) {
  if (!acceptableTarget(url))
    throw new Error("Blocked: non-public or unsupported destination.");
  const addresses = isPublicIPv4(url.hostname)
    ? [url.hostname]
    : await resolve(url.hostname);
  if (!addresses.length || addresses.some((ip) => !isPublicIPv4(ip)))
    throw new Error("Blocked: non-public or unsupported DNS address.");
  return addresses[0];
}
export async function trace(
  url: URL,
  signal: AbortSignal,
  resolve: Resolver = resolveV4,
  request: Head = head,
) {
  const chain: Hop[] = [];
  const visited = new Set<string>();
  let current = new URL(url);
  for (let i = 0; i < 5; i++) {
    current.hash = "";
    if (visited.has(current.href))
      return { chain, note: "Redirect loop", final: "Not established" };
    visited.add(current.href);
    let ip: string;
    try {
      ip = await validateTarget(current, resolve);
    } catch {
      return {
        chain,
        note: "Blocked or unresolved destination",
        final: "Not established",
      };
    }
    if (signal.aborted)
      return { chain, note: "Trace timed out", final: "Not established" };
    try {
      const response = await request(current, ip, signal);
      chain.push({ url: cleanUrl(current), status: String(response.status) });
      if (![301, 302, 303, 307, 308].includes(response.status))
        return {
          chain,
          note: "HEAD response; GET may differ",
          final: cleanUrl(current),
        };
      if (!response.location)
        return {
          chain,
          note: "Redirect missing Location",
          final: "Not established",
        };
      current = new URL(response.location, current);
    } catch {
      return {
        chain,
        note: "Destination unavailable or timed out",
        final: "Not established",
      };
    }
  }
  return { chain, note: "Redirect limit reached", final: "Not established" };
}
type Fetcher = typeof fetch;
async function json(
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  fetcher: Fetcher,
) {
  const r = await fetcher(url, {
    ...init,
    signal,
    redirect: "error",
    cache: "no-store",
  });
  if (!r.ok) return { status: r.status, data: null };
  // Providers are fixed, and responses are parsed only as JSON.
  return { status: r.status, data: (await r.json()) as any };
}
export async function reputation(
  url: string,
  keys: Keys,
  signal: AbortSignal,
  fetcher: Fetcher = fetch,
) {
  const safe = async (task: () => Promise<string>) => {
    try {
      return await task();
    } catch {
      return "Unavailable";
    }
  };
  const [vt, google, urlhaus] = await Promise.all([
    keys.vt
      ? safe(async () => {
          const { status, data } = await json(
            "https://www.virustotal.com/api/v3/urls/" +
              Buffer.from(url).toString("base64url"),
            { headers: { "x-apikey": keys.vt! } },
            signal,
            fetcher,
          );
          if (status === 404) return "No existing report";
          const s = data?.data?.attributes?.last_analysis_stats;
          if (
            !s ||
            !Number.isFinite(s.malicious) ||
            !Number.isFinite(s.suspicious)
          )
            return "Unavailable";
          return s.malicious || s.suspicious
            ? `Match: ${s.malicious} malicious, ${s.suspicious} suspicious`
            : "No matching detections in existing report";
        })
      : "Not configured",
    keys.google
      ? safe(async () => {
          const { data } = await json(
            "https://safebrowsing.googleapis.com/v4/threatMatches:find?key=" +
              encodeURIComponent(keys.google!),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                client: { clientId: "cybervision", clientVersion: "1.0" },
                threatInfo: {
                  threatTypes: [
                    "MALWARE",
                    "SOCIAL_ENGINEERING",
                    "UNWANTED_SOFTWARE",
                    "POTENTIALLY_HARMFUL_APPLICATION",
                  ],
                  platformTypes: ["ANY_PLATFORM"],
                  threatEntryTypes: ["URL"],
                  threatEntries: [{ url }],
                },
              }),
            },
            signal,
            fetcher,
          );
          if (!data || typeof data !== "object") return "Unavailable";
          return Array.isArray(data.matches) && data.matches.length
            ? "Match: " +
                [
                  ...new Set(
                    data.matches.map(
                      (m: { threatType?: string }) => m.threatType || "Threat",
                    ),
                  ),
                ].join(", ")
            : "No match";
        })
      : "Not configured",
    keys.urlhaus
      ? safe(async () => {
          const { data } = await json(
            "https://urlhaus-api.abuse.ch/v1/url/",
            {
              method: "POST",
              headers: {
                "Auth-Key": keys.urlhaus!,
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({ url }),
            },
            signal,
            fetcher,
          );
          return data?.query_status === "ok"
            ? "Match: malware URL record"
            : data?.query_status === "no_results"
              ? "No match"
              : "Unavailable";
        })
      : "Not configured",
  ]);
  return { VirusTotal: vt, "Google Safe Browsing": google, URLhaus: urlhaus };
}
export async function domainAge(
  host: string,
  signal: AbortSignal,
  fetcher: Fetcher = fetch,
): Promise<Rows> {
  const unavailable = {
    Registered: "Unavailable",
    "Domain age": "Unavailable",
    Registrar: "Unavailable",
  };
  if (isPublicIPv4(host)) return unavailable;
  try {
    const { data } = await json(
      "https://data.iana.org/rdap/dns.json",
      {},
      signal,
      fetcher,
    );
    const parts = host.split(".");
    const tld = parts.at(-1);
    const service = (
      data?.services as [string[], string[]][] | undefined
    )?.find((s) => s[0].includes(tld || ""));
    const base = service?.[1].find((s) => s.startsWith("https://"));
    if (!base) return unavailable;
    for (let i = 0; i < Math.min(parts.length - 1, 4); i++) {
      const domain = parts.slice(i).join(".");
      const endpoint = new URL(
        "domain/" + encodeURIComponent(domain),
        base.endsWith("/") ? base : base + "/",
      );
      const { status, data: record } = await json(
        endpoint.href,
        {},
        signal,
        fetcher,
      );
      if (status === 404) continue;
      if (!record) return unavailable;
      const date = record.events?.find(
        (e: { eventAction: string }) => e.eventAction === "registration",
      )?.eventDate;
      const ts = Date.parse(date || "");
      const age =
        Number.isFinite(ts) && ts <= Date.now()
          ? Math.floor((Date.now() - ts) / 86400000)
          : null;
      const entity = record.entities?.find((e: { roles?: string[] }) =>
        e.roles?.includes("registrar"),
      );
      const name = entity?.vcardArray?.[1]?.find(
        (v: unknown[]) => v[0] === "fn",
      )?.[3];
      return {
        "RDAP domain": domain,
        Registered:
          age === null
            ? "Unavailable"
            : new Date(ts).toISOString().slice(0, 10),
        "Domain age":
          age === null
            ? "Unavailable"
            : age +
              " days" +
              (age < 90 ? " (recent registration; contextual signal)" : ""),
        Registrar:
          typeof name === "string" ? name.slice(0, 200) : "Unavailable",
      };
    }
  } catch {}
  return unavailable;
}
export async function inspectTLS(
  url: URL,
  ip: string,
  signal: AbortSignal,
): Promise<Rows> {
  if (url.protocol !== "https:")
    return { "TLS status": "Not applicable (HTTP)" };
  if (!acceptableTarget(url) || !isPublicIPv4(ip) || signal.aborted)
    return { "TLS status": "Unavailable" };
  return new Promise((resolve) => {
    let done = false;
    let socket: ReturnType<typeof connect>;
    const finish = (rows: Rows) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      socket?.destroy();
      resolve(rows);
    };
    const unavailable = () =>
      finish({ "TLS status": "Unavailable (handshake failed or timed out)" });
    const abort = () => unavailable();
    const timer = setTimeout(unavailable, 3000);
    signal.addEventListener("abort", abort, { once: true });
    try {
      // Only a TLS handshake to the previously validated IP. No application data is sent.
      socket = connect(
        {
          host: ip,
          port: 443,
          servername: isPublicIPv4(url.hostname) ? undefined : url.hostname,
          rejectUnauthorized: false,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate();
            if (!cert.raw) return unavailable();
            const x509 = new X509Certificate(cert.raw);
            const now = Date.now(),
              from = Date.parse(cert.valid_from),
              to = Date.parse(cert.valid_to);
            const mismatch = checkServerIdentity(url.hostname, cert);
            const selfSigned =
              x509.checkIssued(x509) && x509.verify(x509.publicKey);
            const problems = [
              !socket.authorized
                ? String(socket.authorizationError || "Untrusted chain")
                : null,
              mismatch ? "Hostname mismatch" : null,
              now < from ? "Not yet valid" : null,
              now > to ? "Expired" : null,
            ].filter(Boolean);
            finish({
              "TLS status": problems.length
                ? "Invalid: " + problems.join("; ")
                : "Valid certificate (not a safety guarantee)",
              "TLS issuer": x509.issuer.slice(0, 500),
              "TLS subject": x509.subject.slice(0, 500),
              "TLS SAN": (x509.subjectAltName || "Unavailable").slice(0, 1200),
              "TLS valid from": cert.valid_from,
              "TLS valid until": cert.valid_to,
              "TLS hostname match": mismatch ? "Mismatch" : "Match",
              "TLS self-signed": selfSigned ? "Yes" : "No",
              "TLS protocol": socket.getProtocol() || "Unavailable",
            });
          } catch {
            unavailable();
          }
        },
      );
      socket.on("error", unavailable);
    } catch {
      unavailable();
    }
  });
}
export async function analyze(raw: string, keys: Keys, signal: AbortSignal) {
  const { url } = parseLink(raw);
  url.hash = "";
  const rows: Rows = {
    "Unicode hostname": domainToUnicode(url.hostname),
    "Brand checks":
      brandSignals(url.hostname, domainToUnicode(url.hostname)).join("\n") ||
      "No matching brand patterns",
  };
  let ip: string;
  try {
    ip = await validateTarget(url);
  } catch {
    return {
      rows: {
        ...rows,
        "Online checks": "Blocked or unresolved public destination",
        "SSRF protection": "Blocked or unresolved: no active connection made",
        "TLS status": "Not checked",
      },
      chain: [],
    };
  }
  const [rep, rdap, redirects, tls] = await Promise.all([
    reputation(url.href, keys, signal),
    domainAge(url.hostname, signal),
    trace(url, signal),
    inspectTLS(url, ip, signal),
  ]);
  return {
    rows: {
      ...rows,
      ...rep,
      ...rdap,
      ...tls,
      "SSRF protection":
        "Public IPv4 validated; each redirect revalidated and pinned",
      "Reputation summary": Object.values(rep).some((s) =>
        s.startsWith("Match:"),
      )
        ? "One or more sources report a match"
        : Object.values(rep).every(
              (s) =>
                s === "Not configured" ||
                s === "Unavailable" ||
                s === "No existing report",
            )
          ? "No usable reputation result"
          : "No match from responding sources; not a safety guarantee",
      "Live final URL": redirects.final,
      "Redirect trace": redirects.note,
    },
    chain: redirects.chain,
  };
}
