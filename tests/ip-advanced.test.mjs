import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCIDR,
  countryObservation,
  countryChange,
  privacySignals,
  riskRows,
} from "../lib/ip-advanced.ts";
import { RateLimiter } from "../worker/ip-rate-limit.ts";
import { network } from "../worker/network.ts";
import { POST } from "../app/api/ip-intelligence/route.ts";
const make = (host, mode = "advanced", h = {}) =>
  new Request("https://cybervision.test/api/network", {
    method: "POST",
    headers: { "content-type": "application/json", "x-cybervision": "1", ...h },
    body: JSON.stringify({ host, mode }),
  });
const platform = {
  hosting: "vercel",
  clientIp: "8.8.8.9",
  ipLocateKey: "mock-only",
};
const row = {
  ip: "8.8.8.8",
  city: "City",
  country: "Country",
  country_code: "US",
  privacy: {
    is_vpn: true,
    is_tor: false,
    is_proxy: false,
    is_hosting: true,
    is_abuser: false,
  },
};
test("CIDR calculates IPv4 addresses and edge prefixes without enumerating", () => {
  let r = calculateCIDR("192.168.1.123/24");
  assert.equal(r.Network, "192.168.1.0/24");
  assert.equal(r.Broadcast, "192.168.1.255");
  assert.equal(r["Subnet mask"], "255.255.255.0");
  assert.equal(r["Usable addresses"], "254");
  r = calculateCIDR("10.0.0.1/31");
  assert.equal(r["Usable addresses"], "2");
  assert.equal(r["First usable"], "10.0.0.0");
  r = calculateCIDR("10.0.0.1/32");
  assert.equal(r["Total addresses"], "1");
  assert.equal(r["Last usable"], "10.0.0.1");
  r = calculateCIDR("255.255.255.255/0");
  assert.equal(r.Network, "0.0.0.0/0");
  assert.equal(r["Total addresses"], "4294967296");
});
test("CIDR handles IPv6 huge ranges and invalid prefix inputs", () => {
  const r = calculateCIDR("2001:db8:abcd:1234::ff/64");
  assert.equal(r.Network, "2001:db8:abcd:1234::/64");
  assert.equal(r["Last address"], "2001:db8:abcd:1234:ffff:ffff:ffff:ffff");
  assert.equal(r["Total addresses"], "18446744073709551616");
  assert.equal(
    calculateCIDR("::/0")["Total addresses"],
    "340282366920938463463374607431768211456",
  );
  assert.equal(calculateCIDR("::1/128")["Total addresses"], "1");
  for (const invalid of [
    "abc",
    "10.0.0.1/33",
    "::/129",
    "::/-1",
    "1.2.3.4/2.5",
    "1.2.3.999/24",
    "https://example.com/24",
  ])
    assert.throws(() => calculateCIDR(invalid));
});
test("risk signals only accept explicit booleans; missing coverage cannot be scored", () => {
  const s = privacySignals(
    {
      privacy: {
        is_vpn: "false",
        is_tor: false,
        is_proxy: true,
        is_hosting: true,
      },
    },
    "IPLocate",
  );
  assert.equal(s.vpn, null);
  assert.equal(s.tor, false);
  assert.equal(riskRows(s)["Risk signal score"], "Unavailable");
  assert.equal(riskRows(s)["Signal coverage"], "3 / 5");
  const detected = riskRows(
    privacySignals(
      {
        privacy: {
          is_vpn: true,
          is_proxy: true,
          is_tor: true,
          is_hosting: true,
          is_abuser: true,
        },
      },
      "IPLocate",
    ),
  );
  assert.equal(detected["Risk signal score"], "100 / 100");
  const safe = riskRows(
    privacySignals(
      {
        privacy: {
          is_vpn: false,
          is_proxy: false,
          is_tor: false,
          is_hosting: true,
          is_abuser: false,
        },
      },
      "IPLocate",
    ),
  );
  assert.equal(safe["Risk signal score"], "0 / 100");
  assert.equal(
    riskRows(
      privacySignals(
        { security: { vpn: false, proxy: false, tor: false, hosting: true } },
        "IPWhois",
      ),
    )["Risk signal score"],
    "Unavailable",
  );
});
test("country alert fails safely on missing data and distinguishes first/same/changed", () => {
  const a = countryObservation("IN", "India", "2026-12-01T00:00:00Z"),
    b = countryObservation("US", "United States");
  assert.equal(countryChange(null, a), "first");
  assert.equal(countryChange(a, a), "same");
  assert.equal(countryChange(a, b), "changed");
  assert.equal(countryObservation("Unavailable", "Unavailable"), null);
  assert.equal(countryObservation("IN", "India", "invalid"), null);
});
test("fixed-window per-client and aggregate quota; resets after minute", () => {
  const r = new RateLimiter();
  for (let i = 0; i < 8; i++)
    assert.equal(r.take("caller", 1000).allowed, true);
  const blocked = r.take("caller", 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.headers["Retry-After"], "59");
  for (let i = 0; i < 52; i++)
    assert.equal(r.take("other" + i, 1000).allowed, true);
  assert.equal(r.take("new", 1000).allowed, false);
  assert.equal(r.take("caller", 60000).allowed, true);
});
test("advanced query uses configured provider once, reports and caches real signals", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://iplocate.io/api/lookup/8.8.8.8");
    assert.equal(init.headers["X-API-Key"], "mock-only");
    return Response.json(row);
  });
  const response = await network(make("8.8.8.8"), platform);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("ratelimit-remaining"), "7");
  const data = await response.json();
  assert.equal(data.rows.VPN, "Detected");
  assert.equal(data.rows.Tor, "Not detected");
  assert.equal(data.rows["Risk signal score"], "5 / 100");
  assert.equal(data.rows["Reported abuse"], "Not reported by provider");
  assert.ok(!JSON.stringify(data).includes("mock-only"));
  const repeat = await (await network(make("8.8.8.8"), platform)).json();
  assert.match(repeat.rows.Lookup, /Cached/);
  assert.equal(spy.mock.calls.length, 1);
});
test("unconfigured provider shows unavailable and never infers abuse from ISP", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://ipwho.is/1.1.1.1");
    return Response.json({
      ip: "1.1.1.1",
      city: "City",
      connection: { org: "VPN hosting name" },
    });
  });
  const r = await (
    await network(make("1.1.1.1"), { hosting: "vercel", clientIp: "8.8.4.4" })
  ).json();
  assert.equal(r.rows.VPN, "Unavailable");
  assert.equal(r.rows["Reported abuse"], "Unavailable");
  assert.equal(r.rows["Risk signal score"], "Unavailable");
});
test("private ranges and missing trusted source do not request providers", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected"),
  );
  assert.equal(
    (
      await network(
        make("8.8.8.8", "advanced", { "cf-connecting-ip": "1.1.1.1" }),
        { hosting: "vercel" },
      )
    ).status,
    503,
  );
  const res = await network(make("10.0.0.1"), {
    hosting: "vercel",
    clientIp: "9.9.9.9",
  });
  assert.match((await res.json()).rows.Scope, /reserved/);
  assert.equal(
    (
      await network(make("example.org"), {
        hosting: "vercel",
        clientIp: "9.9.9.9",
      })
    ).status,
    400,
  );
  assert.equal(spy.mock.calls.length, 0);
});
test("country check looks up trusted visitor and returns only country metadata", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://iplocate.io/api/lookup/8.8.8.9");
    return Response.json({ ...row, ip: "8.8.8.9" });
  });
  const r = await (
    await network(make("1.1.1.1", "country-check"), platform)
  ).json();
  assert.deepEqual(r.rows, {
    Country: "Country",
    "Country code": "US",
    Source: "IPLocate",
  });
});
test("developer route fixes mode, rate-limits before provider, and rejects spoofed caller", async (t) => {
  const prior = process.env.VERCEL;
  t.after(() => {
    if (prior === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prior;
  });
  const spy = t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected"),
  );
  delete process.env.VERCEL;
  assert.equal(
    (await POST(make("10.0.0.1", "record", { "x-forwarded-for": "9.9.9.10" })))
      .status,
    503,
  );
  process.env.VERCEL = "1";
  for (let i = 0; i < 8; i++) {
    const r = await POST(
      make("10.0.0.1", "record", { "x-forwarded-for": "9.9.9.10" }),
    );
    assert.equal(r.status, 200);
    assert.match((await r.json()).rows.Scope, /reserved/);
  }
  const limited = await POST(
    make("10.0.0.1", "record", { "x-forwarded-for": "9.9.9.10" }),
  );
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get("retry-after"));
  assert.equal(spy.mock.calls.length, 0);
});
