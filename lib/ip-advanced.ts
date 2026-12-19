import { normalizeIP, reverseName } from "./ip-intermediate.ts";

export type Signal = boolean | null;
export type PrivacySignals = {
  vpn: Signal;
  proxy: Signal;
  tor: Signal;
  hosting: Signal;
  abuse: Signal;
};
const flag = (value: unknown): Signal =>
  typeof value === "boolean" ? value : null;
// Only documented, explicit provider booleans are evidence; never infer from ASN name.
export function privacySignals(
  value: unknown,
  provider: "IPLocate" | "IPWhois",
): PrivacySignals {
  const row = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const source = provider === "IPLocate" ? row.privacy : row.security;
  const data = (source && typeof source === "object" ? source : {}) as Record<
    string,
    unknown
  >;
  const prefix = provider === "IPLocate" ? "is_" : "";
  return {
    vpn: flag(data[prefix + "vpn"]),
    proxy: flag(data[prefix + "proxy"]),
    tor: flag(data[prefix + "tor"]),
    hosting: flag(data[prefix + "hosting"]),
    abuse: provider === "IPLocate" ? flag(data.is_abuser) : null,
  };
}
export function riskRows(s: PrivacySignals): Record<string, string> {
  const describe = (v: Signal) =>
    v === null ? "Unavailable" : v ? "Detected" : "Not detected";
  // Score only on complete evidence, not a probability or verdict. Hosting is context only.
  const complete = [s.abuse, s.vpn, s.proxy, s.tor].every((v) => v !== null);
  const score = complete
    ? (s.abuse ? 70 : 0) +
      (s.tor ? 15 : 0) +
      (s.proxy ? 10 : 0) +
      (s.vpn ? 5 : 0)
    : null;
  return {
    VPN: describe(s.vpn),
    Proxy: describe(s.proxy),
    Tor: describe(s.tor),
    Hosting: describe(s.hosting),
    "Reported abuse":
      s.abuse === null
        ? "Unavailable"
        : s.abuse
          ? "Reported on blocklist"
          : "Not reported by provider",
    "Risk signal score": score === null ? "Unavailable" : score + " / 100",
    "Risk assessment":
      score === null
        ? "Insufficient provider data"
        : s.abuse
          ? "Reported abuse — review"
          : score
            ? "Privacy signals — not proof of abuse"
            : "No listed signals detected",
    "Signal coverage":
      Object.values(s).filter((v) => v !== null).length + " / 5",
  };
}
function ipNumber(ip: string): bigint {
  if (!ip.includes(":"))
    return ip
      .split(".")
      .reduce((n, v) => (n << BigInt(8)) + BigInt(v), BigInt(0));
  return BigInt(
    "0x" +
      reverseName(ip).replace(".ip6.arpa", "").split(".").reverse().join(""),
  );
}
function formatIP(value: bigint, version: 4 | 6): string {
  if (version === 4)
    return [24, 16, 8, 0]
      .map((b) => String((value >> BigInt(b)) & BigInt(255)))
      .join(".");
  const full = value.toString(16).padStart(32, "0").match(/.{4}/g)!.join(":");
  return normalizeIP(full)!;
}
export function calculateCIDR(input: string): Record<string, string> {
  const match = /^([^/]+)\/(\d{1,3})$/.exec(input.trim());
  if (!match) throw Error("Enter an IPv4 or IPv6 CIDR, e.g. 192.168.1.0/24.");
  const ip = normalizeIP(match[1]),
    prefix = Number(match[2]);
  if (!ip) throw Error("Enter a valid IP address.");
  const version = ip.includes(":") ? 6 : 4,
    bits = version === 6 ? 128 : 32;
  if (prefix > bits) throw Error("Prefix must be between 0 and " + bits + ".");
  const size = BigInt(1) << BigInt(bits - prefix),
    all = (BigInt(1) << BigInt(bits)) - BigInt(1);
  const mask = all ^ (size - BigInt(1)),
    first = ipNumber(ip) & mask,
    last = first + size - BigInt(1);
  const usable = version === 4 && prefix <= 30;
  const rows: Record<string, string> = {
    "IP version": "IPv" + version,
    Network: formatIP(first, version) + "/" + prefix,
    "First address": formatIP(first, version),
    "Last address": formatIP(last, version),
    "Total addresses": size.toString(),
  };
  if (version === 4)
    Object.assign(rows, {
      "Subnet mask": formatIP(mask, 4),
      "Wildcard mask": formatIP(all ^ mask, 4),
      Broadcast: prefix <= 30 ? formatIP(last, 4) : "Not applicable",
      "First usable": formatIP(usable ? first + BigInt(1) : first, 4),
      "Last usable": formatIP(usable ? last - BigInt(1) : last, 4),
      "Usable addresses": (usable ? size - BigInt(2) : size).toString(),
    });
  else rows.Broadcast = "Not applicable to IPv6";
  return rows;
}
export type CountryObservation = {
  code: string;
  country: string;
  date: string;
};
export function countryObservation(
  code: unknown,
  country: unknown,
  date = new Date().toISOString(),
): CountryObservation | null {
  if (
    typeof code !== "string" ||
    !/^[A-Z]{2}$/.test(code) ||
    typeof country !== "string" ||
    !country.trim() ||
    country === "Unavailable" ||
    country.length > 180 ||
    !Number.isFinite(Date.parse(date))
  )
    return null;
  return { code, country, date };
}
export function countryChange(
  baseline: CountryObservation | null,
  current: CountryObservation,
) {
  return baseline === null
    ? "first"
    : baseline.code === current.code
      ? "same"
      : "changed";
}
