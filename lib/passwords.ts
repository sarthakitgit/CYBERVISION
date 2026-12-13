import { words } from "./words.ts";

export function generate(length: number) {
  const chars =
    "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*?_-+=";
  let result = "";
  const bytes = new Uint8Array(128);
  const cutoff = 256 - (256 % chars.length);
  while (result.length < length) {
    crypto.getRandomValues(bytes);
    for (const n of bytes) {
      if (n < cutoff) result += chars[n % chars.length];
      if (result.length === length) break;
    }
  }
  return result;
}
export function passphrase() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(10)),
    (n) => words[n],
  ).join("-");
}
export async function breachCheck(secret: string, signal: AbortSignal) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-1", new TextEncoder().encode(secret)),
  );
  const digest = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  const res = await fetch(
    "https://api.pwnedpasswords.com/range/" + digest.slice(0, 5),
    {
      signal,
      headers: { "Add-Padding": "true" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    },
  );
  if (!res.ok) throw Error("Unavailable");
  const lines = (await res.text()).split(/\r?\n/);
  if (!lines.some((line) => /^[A-F0-9]{35}:\d+$/i.test(line)))
    throw Error("Invalid response");
  return Number(
    lines
      .find((line) => line.toUpperCase().startsWith(digest.slice(5) + ":"))
      ?.split(":")[1] || 0,
  );
}
