// Shared, browser-safe IP normalization and bounded CSV handling.
export function normalizeIP(raw: string): string | null {
  const ip = raw.trim().replace(/^\[|\]$/g, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".");
    if (parts.every((p) => Number(p) <= 255 && String(Number(p)) === p))
      return ip;
  }
  if (ip.includes(":") && /^[a-f0-9:.]+$/i.test(ip)) {
    try {
      return new URL("https://[" + ip + "]/").hostname.slice(1, -1);
    } catch {}
  }
  return null;
}
export function reverseName(ip: string) {
  const normalized = normalizeIP(ip);
  if (!normalized) throw Error("Invalid IP address.");
  if (!normalized.includes(":"))
    return normalized.split(".").reverse().join(".") + ".in-addr.arpa";
  const halves = normalized.split("::");
  const left = halves[0].split(":").filter(Boolean);
  const right = halves.length === 2 ? halves[1].split(":").filter(Boolean) : [];
  const parts =
    halves.length === 2
      ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
      : left;
  return (
    parts
      .map((p) => p.padStart(4, "0"))
      .join("")
      .split("")
      .reverse()
      .join(".") + ".ip6.arpa"
  );
}
export const BULK_LIMIT = 25;
export const CSV_BYTES = 65536;
function splitRow(line: string) {
  const values: string[] = [];
  let field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else field += c;
    } else if (c === ",") {
      values.push(field.trim());
      field = "";
      closed = false;
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (c === '"' || (closed && c.trim()))
      throw Error("Invalid CSV quoting.");
    else if (!closed) field += c;
  }
  if (quoted) throw Error("Multiline or unclosed CSV field.");
  values.push(field.trim());
  return values;
}
export function parseIPCSV(raw: string): string[] {
  if (new TextEncoder().encode(raw).length > CSV_BYTES)
    throw Error("CSV must be 64 KB or smaller.");
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((s) => s.trim());
  if (!lines.length) throw Error("CSV is empty.");
  let start = 0,
    column = 0;
  const first = splitRow(lines[0]);
  const header = first.findIndex((v) =>
    /^(ip|ip address|ip_address|address)$/i.test(v),
  );
  if (header >= 0) {
    start = 1;
    column = header;
  } else if (first.length !== 1)
    throw Error("Use one IP per row or an IP address header.");
  if (lines.length - start > BULK_LIMIT)
    throw Error("Maximum 25 IP addresses per CSV.");
  const ips = new Set<string>();
  for (let i = start; i < lines.length; i++) {
    const fields = splitRow(lines[i]);
    const ip = normalizeIP(fields[column] || "");
    if (!ip || (start === 0 && fields.length !== 1))
      throw Error("Invalid IP on CSV row " + (i + 1) + ".");
    ips.add(ip);
  }
  if (!ips.size) throw Error("No IP addresses found.");
  return [...ips];
}
export function csvOutput(rows: string[][]) {
  // Prevent spreadsheet formula injection, including provider-controlled strings.
  return rows
    .map((row) =>
      row
        .map((value) => {
          const guarded =
            /^[\s]*[=+\-@\t\r\n]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value)
              ? "'" + value
              : value;
          return '"' + guarded.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
}
export const CACHE_TTL = 15 * 60 * 1000;
export class LookupCache<T> {
  private values = new Map<string, { value: T; expires: number }>();
  private limit: number;
  private ttl: number;
  private now: () => number;
  constructor(limit = 128, ttl = CACHE_TTL, now = () => Date.now()) {
    this.limit = limit;
    this.ttl = ttl;
    this.now = now;
  }
  get(key: string): T | undefined {
    const found = this.values.get(key);
    if (!found) return undefined;
    if (found.expires <= this.now()) {
      this.values.delete(key);
      return undefined;
    }
    this.values.delete(key);
    this.values.set(key, found);
    return found.value;
  }
  set(key: string, value: T) {
    this.values.delete(key);
    this.values.set(key, { value, expires: this.now() + this.ttl });
    while (this.values.size > this.limit)
      this.values.delete(this.values.keys().next().value!);
  }
}
