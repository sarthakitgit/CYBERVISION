// Local, explainable signals; never a claim that a site is malicious.
const brands = [
  "paypal",
  "microsoft",
  "google",
  "apple",
  "amazon",
  "netflix",
  "github",
  "facebook",
  "instagram",
  "whatsapp",
  "dropbox",
];
const lookalikes: Record<string, string> = {
  а: "a",
  е: "e",
  о: "o",
  р: "p",
  с: "c",
  х: "x",
  у: "y",
  і: "i",
  ј: "j",
  ѕ: "s",
  α: "a",
  ο: "o",
  ρ: "p",
  ι: "i",
  ν: "v",
  "0": "o",
  "1": "l",
  ı: "i",
};
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(
        Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(a[i] !== b[j])),
      );
    row = next;
  }
  return row[b.length];
}
export function brandSignals(host: string, unicode = host) {
  const flags: string[] = [];
  const labels = unicode.toLowerCase().replace(/\.$/, "").split(".");
  for (const label of labels.slice(0, -1)) {
    const scripts = [
      /\p{Script=Latin}/u,
      /\p{Script=Cyrillic}/u,
      /\p{Script=Greek}/u,
    ].filter((r) => r.test(label));
    if (scripts.length > 1)
      flags.push("Mixed Latin, Cyrillic or Greek scripts in hostname.");
    const normalized = Array.from(
      label.normalize("NFKC"),
      (c) => lookalikes[c] || c,
    )
      .join("")
      .replace(/rn/g, "m");
    for (const brand of brands) {
      if (label === brand) continue;
      if (
        normalized === brand ||
        (label.length >= 5 && distance(label, brand) === 1)
      )
        flags.push(
          "Hostname resembles " + brand + " (heuristic; verify independently).",
        );
    }
  }
  return [...new Set(flags)];
}
// IPv4 only for active requests; reject special-purpose and cloud-internal addresses.
export function isPublicIPv4(ip: string) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  const [a, b, c, d] = ip.split(".").map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    ip === "168.63.129.16"
  );
}
export function acceptableTarget(url: URL) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  return (
    ["http:", "https:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.hostname.endsWith(".") &&
    (isPublicIPv4(host) ||
      (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
        host,
      ) &&
        !/\.(?:internal|test|local|localhost|lan|invalid|example|onion|home|arpa)$/i.test(
          host,
        )))
  );
}
