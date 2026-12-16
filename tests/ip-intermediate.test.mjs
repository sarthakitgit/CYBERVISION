import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeIP,
  reverseName,
  parseIPCSV,
  csvOutput,
  LookupCache,
} from "../lib/ip-intermediate.ts";
import { network } from "../worker/network.ts";
const req = (host, mode = "intel") =>
  new Request("https://example.test/api/network", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cybervision": "1" },
    body: JSON.stringify({ host, mode }),
  });
const p = {
  country: "Country",
  region: "Region",
  city: "City",
  latitude: 0,
  longitude: 0,
  timezone: { id: "UTC" },
  connection: { asn: 12345, org: "Network owner", isp: "Provider" },
};

test("CSV parses headers, BOM, quoted cells, and deduplicates canonical addresses", () => {
  assert.deepEqual(
    parseIPCSV(
      '\uFEFFname,"IP address",notes\r\n"Example, Inc.","8.8.8.8","a, b"\r\nTest,2606:4700:4700::1111,test\r\nTest,2606:4700:4700:0:0:0:0:1111,test',
    ),
    ["8.8.8.8", "2606:4700:4700::1111"],
  );
  assert.deepEqual(parseIPCSV("8.8.8.8\n1.1.1.1\n8.8.8.8"), [
    "8.8.8.8",
    "1.1.1.1",
  ]);
});
test("CSV rejects oversized, malformed, invalid or excessively long lists", () => {
  for (const raw of [
    "",
    "ip\n",
    "ip\nhttps://example.com",
    "ip\n8.8.8.999",
    "ip\n127.1",
    "ip\n08.8.8.8",
    "ip\nfe80::1%eth0",
    'ip\n"8.8.8.8',
    "8.8.8.8,other",
    "x".repeat(65537),
    Array(26).fill("8.8.8.8").join("\n"),
  ])
    assert.throws(() => parseIPCSV(raw));
  assert.equal(normalizeIP("0x7f.0.0.1"), null);
  assert.equal(normalizeIP("1.2.3.4/24"), null);
});
test("CSV output quotes commas and prevents formula injection", () => {
  assert.equal(
    csvOutput([["a,b", 'a"b', "=2+2", "-12.5", " @SUM(A1)"]]),
    '"a,b","a""b","\'=2+2","-12.5","\' @SUM(A1)"',
  );
});
test("IPv4 and IPv6 reverse query names expand and reverse correctly", () => {
  assert.equal(reverseName("8.8.4.4"), "4.4.8.8.in-addr.arpa");
  const expect =
    "26064700470000000000000000001111".split("").reverse().join(".") +
    ".ip6.arpa";
  assert.equal(reverseName("2606:4700:4700::1111"), expect);
  assert.throws(() => reverseName("example.com"));
});
test("cache expiration and bounded size", () => {
  let now = 0;
  const cache = new LookupCache(2, 100, () => now);
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.get("a"), 1);
  cache.set("c", 3);
  assert.equal(cache.get("b"), undefined);
  now = 101;
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("c"), undefined);
});
test("Intermediate combines real provider ownership and PTR, and caches repeat normalized IP", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.startsWith("https://dns.google/")) {
      assert.equal(
        new URL(url).searchParams.get("name"),
        reverseName("2606:4700:4700::1111"),
      );
      assert.equal(new URL(url).searchParams.get("type"), "PTR");
      assert.equal(init.headers["X-API-Key"], undefined);
      return Response.json({
        Status: 0,
        Answer: [
          { type: 12, data: "dns.example.net." },
          { type: 12, data: "dns.example.net." },
          { type: 1, data: "bogus.example.net." },
          { type: 12, data: "<script>" },
        ],
      });
    }
    assert.equal(url, "https://ipwho.is/2606%3A4700%3A4700%3A%3A1111");
    return Response.json({ ...p, ip: "2606:4700:4700::1111" });
  });
  const first = await (await network(req("2606:4700:4700::1111"))).json();
  assert.equal(first.rows["ASN owner"], "Network owner");
  assert.equal(first.rows["ASN number"], "AS12345");
  assert.equal(first.rows["Reverse DNS"], "dns.example.net");
  assert.equal(first.rows.Lookup, "Fresh");
  const second = await (
    await network(req("2606:4700:4700:0:0:0:0:1111"))
  ).json();
  assert.match(second.rows.Lookup, /Cached/);
  assert.equal(second.rows["Reverse DNS"], first.rows["Reverse DNS"]);
  assert.equal(spy.mock.calls.length, 2);
});
test("Intermediate private and non-IP inputs do not reach providers", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () =>
    assert.fail("Unexpected request"),
  );
  for (const ip of ["10.0.0.1", "192.0.2.1", "::1"])
    assert.match((await (await network(req(ip))).json()).rows.Scope, /Private/);
  assert.equal((await network(req("example.com"))).status, 400);
  assert.equal(spy.mock.calls.length, 0);
});
test("DNS errors are not cached, geo data remains cached, no fabricated PTR", async (t) => {
  let dns = 0,
    geo = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("dns.google")) {
      dns++;
      return dns === 1
        ? new Response("", { status: 503 })
        : Response.json({ Status: 3 });
    }
    geo++;
    return Response.json({ ...p, ip: "8.8.4.4" });
  });
  const first = await (await network(req("8.8.4.4"))).json();
  assert.equal(first.rows["Reverse DNS"], "Unavailable");
  const second = await (await network(req("8.8.4.4"))).json();
  assert.equal(second.rows["Reverse DNS"], "No PTR record");
  assert.equal(geo, 1);
  assert.equal(dns, 2);
});
test("Geo failures are not cached, PTR can still be returned", async (t) => {
  let geo = 0,
    dns = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.includes("dns.google")) {
      dns++;
      return Response.json({
        Status: 0,
        Answer: [{ type: 12, data: "dns.example.net." }],
      });
    }
    geo++;
    return geo === 1
      ? new Response("", { status: 429 })
      : Response.json({ ...p, ip: "1.0.0.1" });
  });
  const first = await (await network(req("1.0.0.1"))).json();
  assert.equal(first.limited, true);
  assert.equal(first.rows["Reverse DNS"], "dns.example.net");
  const second = await (await network(req("1.0.0.1"))).json();
  assert.equal(second.limited, false);
  assert.equal(geo, 2);
  assert.equal(dns, 1);
});
