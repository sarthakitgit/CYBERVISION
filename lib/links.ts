export function parseLink(raw: string) {
  const s = raw.trim();
  if (!s || s.length > 4096 || /[\s\\]/.test(s))
    throw Error("Enter a single web address without spaces or backslashes.");
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(s) ? s : "https://" + s);
  } catch {
    throw Error("Enter a valid HTTP or HTTPS address.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    (!url.hostname.includes(".") &&
      !url.hostname.includes(":") &&
      url.hostname !== "localhost")
  )
    throw Error("Enter a full HTTP or HTTPS web address.");
  const flags: string[] = [];
  if (url.protocol === "http:") flags.push("The link uses unencrypted HTTP.");
  if (url.username || url.password)
    flags.push("The URL contains embedded credentials.");
  if (url.hostname.includes("xn--"))
    flags.push(
      "The hostname uses encoded international characters. Check the spelling.",
    );
  if (/^\[|^\d+\.\d+\.\d+\.\d+$/.test(url.hostname))
    flags.push("The host is a numeric address.");
  if (url.hostname.split(".").length > 5)
    flags.push("The hostname has many subdomains.");
  if (url.port) flags.push("The URL specifies a non-default port.");
  if (/\.(?:exe|scr|bat|msi|apk|ps1|vbs|cmd|dmg|jar)$/i.test(url.pathname))
    flags.push("The path ends in an executable or installer extension.");
  if (/(https?:\/\/|https?%3a|%2f%2f)/i.test(url.search))
    flags.push("A parameter appears to contain another destination.");
  if (/(^|\.)(bit\.ly|tinyurl\.com|t\.co|is\.gd|rb\.gy)$/.test(url.hostname))
    flags.push("This is a link shortener. The destination is hidden.");
  if (s.length > 200)
    flags.push("Long URL. Check the hostname and parameters carefully.");
  const target = (url.hostname + url.pathname).toLowerCase();
  const category =
    /movies?|video|youtube|netflix|music|spotify|stream|cinema/.test(target)
      ? "Media and entertainment"
      : /github|gitlab|stackoverflow|developer|docs\./.test(target)
        ? "Technology and development"
        : /shop|store|amazon|cart|checkout/.test(target)
          ? "Shopping"
          : /login|signin|sign-in|account/.test(target)
            ? "Account access"
            : /\.edu\b|education|learn|wikipedia/.test(target)
              ? "Education and reference"
              : "Unclassified";
  return { url, flags, category };
}
export function publicDomain(host: string) {
  return (
    host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host) &&
    !/\.(?:internal|test|local|localhost|lan|invalid|example|onion|home|arpa)$/i.test(
      host,
    )
  );
}
export function cleanUrl(url: URL) {
  return (
    url.origin +
    url.pathname +
    (url.search ? "?…" : "") +
    (url.hash ? "#…" : "")
  );
}
type HarEntry = {
  request?: { url?: string };
  response?: { status?: number; redirectURL?: string };
  serverIPAddress?: string;
  startedDateTime?: string;
  time?: number;
};
export function harRecord(raw: string, original: URL) {
  let entries: HarEntry[];
  try {
    entries = JSON.parse(raw).log.entries;
    if (!Array.isArray(entries)) throw Error();
  } catch {
    throw Error("Choose a valid HTTP Archive (.har) file.");
  }
  let next = new URL(original);
  next.hash = "";
  const map = new Map<string, HarEntry>();
  for (const row of entries) {
    const s = row?.request?.url;
    if (typeof s !== "string" || s.length > 8192) continue;
    try {
      const u = new URL(s);
      u.hash = "";
      map.set(u.href, row);
    } catch {}
  }
  const seen = new Set<string>();
  for (let i = 0; i < 24; i++) {
    if (seen.has(next.href))
      throw Error("The archive contains a redirect loop.");
    seen.add(next.href);
    const e = map.get(next.href);
    if (!e)
      throw Error(
        i
          ? "The archive is missing a redirect destination."
          : "No matching request in this archive. Check the exact URL.",
      );
    const status = Number(e.response?.status);
    if (!Number.isInteger(status) || status < 100 || status > 599)
      throw Error("The matching request has no HTTP response.");
    if ([301, 302, 303, 307, 308].includes(status)) {
      if (!e.response?.redirectURL)
        throw Error("The redirect destination is missing from this archive.");
      next = new URL(e.response.redirectURL, next);
      next.hash = "";
      if (!["https:", "http:"].includes(next.protocol))
        throw Error("Unsupported redirect destination.");
    } else {
      const stamp = Date.parse(e.startedDateTime || "");
      return {
        "Final URL": cleanUrl(next),
        "Serving IP": String(e.serverIPAddress || "Unavailable").slice(0, 70),
        "HTTP status (recorded)": String(status),
        Redirects: String(i),
        "Recorded at": Number.isFinite(stamp)
          ? new Date(stamp).toLocaleString()
          : "Unknown",
        Source: "Imported HTTP Archive",
      };
    }
  }
  throw Error("Too many redirects in this archive.");
}
