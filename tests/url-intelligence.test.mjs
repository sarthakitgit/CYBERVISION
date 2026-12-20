import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptableTarget,
  isPublicIPv4,
  brandSignals,
} from "../lib/url-intelligence.ts";
import {
  validateTarget,
  trace,
  reputation,
  domainAge,
} from "../worker/url-intelligence.ts";
const signal = AbortSignal.timeout(5000);
test("blocks private, special, cloud and IPv6 addresses", () => {
  for (const ip of [
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "100.64.0.1",
    "169.254.169.254",
    "172.16.1.1",
    "192.168.1.1",
    "192.0.2.1",
    "198.18.0.1",
    "198.51.100.2",
    "203.0.113.5",
    "224.0.0.1",
    "168.63.129.16",
    "::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(isPublicIPv4(ip), false, ip);
  assert.equal(isPublicIPv4("8.8.8.8"), true);
  for (const url of [
    "http://2130706433",
    "http://0x7f000001",
    "http://127.1",
    "http://localhost",
    "http://x.local",
    "http://a.com:8080",
    "https://a:b@a.com",
    "file:///etc/passwd",
    "http://[::1]",
  ])
    assert.equal(acceptableTarget(new URL(url)), false, url);
});
test("blocks mixed DNS answers", async () => {
  await assert.rejects(
    validateTarget(new URL("https://example.com"), async () => [
      "8.8.8.8",
      "127.0.0.1",
    ]),
  );
});
test("passes only checked IP to HEAD and blocks redirect before next request", async () => {
  const calls = [];
  const result = await trace(
    new URL("https://example.com"),
    signal,
    async () => ["8.8.8.8"],
    async (url, ip) => {
      calls.push([url.href, ip]);
      return { status: 302, location: "http://169.254.169.254/" };
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "8.8.8.8");
  assert.match(result.note, /Blocked/);
});
test("follows relative redirects and removes query from displayed URL", async () => {
  const result = await trace(
    new URL("https://example.com"),
    signal,
    async () => ["8.8.8.8"],
    async (url) =>
      url.pathname === "/"
        ? { status: 302, location: "/next?secret=1" }
        : { status: 200 },
  );
  assert.equal(result.chain.length, 2);
  assert.equal(result.final, "https://example.com/next?…");
});
test("stops redirect loops", async () => {
  const result = await trace(
    new URL("https://example.com"),
    signal,
    async () => ["8.8.8.8"],
    async () => ({ status: 302, location: "/" }),
  );
  assert.equal(result.note, "Redirect loop");
});
test("brand heuristics distinguish exact and similar", () => {
  assert.equal(brandSignals("paypal.com").length, 0);
  assert.ok(brandSignals("paypa1.com").length);
  assert.ok(brandSignals("xn--test.com", "pаypal.com").length > 1);
});
test("provider absence and rejection never look clean", async () => {
  const missing = await reputation(
    "https://example.com",
    {},
    signal,
    async () => {
      throw Error("unexpected");
    },
  );
  assert.ok(Object.values(missing).every((s) => s === "Not configured"));
  const fail = await reputation(
    "https://example.com",
    { vt: "test", google: "test", urlhaus: "test" },
    signal,
    async () => new Response("{}", { status: 429 }),
  );
  assert.ok(Object.values(fail).every((s) => s === "Unavailable"));
});
test("provider responses distinguish records, matches and no match", async () => {
  const result = await reputation(
    "https://example.com",
    { vt: "test", google: "test", urlhaus: "test" },
    signal,
    async (url) =>
      Response.json(
        url.includes("virustotal")
          ? {
              data: {
                attributes: {
                  last_analysis_stats: { malicious: 2, suspicious: 1 },
                },
              },
            }
          : url.includes("googleapis")
            ? { matches: [{ threatType: "SOCIAL_ENGINEERING" }] }
            : { query_status: "no_results" },
      ),
  );
  assert.match(result.VirusTotal, /Match: 2/);
  assert.match(result["Google Safe Browsing"], /Match:/);
  assert.equal(result.URLhaus, "No match");
});
test("RDAP uses authoritative endpoint and registration event", async () => {
  const data = await domainAge("example.com", signal, async (url) =>
    Response.json(
      url.includes("iana.org")
        ? { services: [[["com"], ["https://registry.example/rdap/"]]] }
        : {
            events: [
              {
                eventAction: "registration",
                eventDate: "2020-01-01T00:00:00Z",
              },
            ],
          },
    ),
  );
  assert.equal(data.Registered, "2020-01-01");
  assert.match(data["Domain age"], /days/);
});
