import test from "node:test";
import assert from "node:assert/strict";
import { network } from "../worker/network.ts";
const key = "test-key-not-real";
const query = (host, mode = "ip", headers = {}) =>
  new Request("https://example.test/api/network", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-cybervision": "1",
      ...headers,
    },
    body: JSON.stringify({ host, mode }),
  });
const fixture = {
  ip: "8.8.8.8",
  country: "Test country",
  subdivision: "Test region",
  city: "Test city",
  latitude: 0,
  longitude: 77.5,
  time_zone: "Asia/Kolkata",
  company: { type: "isp", name: "Example ISP" },
  asn: { asn: "AS1234", name: "Example network", type: "isp" },
};
test("Tier 1 normalizes IPLocate fields and keeps the key server-side", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://iplocate.io/api/lookup/8.8.8.8");
    assert.equal(init.headers["X-API-Key"], key);
    assert.equal(init.redirect, "error");
    return Response.json(fixture);
  });
  const res = await network(query("8.8.8.8"), { ipLocateKey: key });
  const result = await res.json();
  assert.equal(result.rows.Country, "Test country");
  assert.equal(result.rows.Region, "Test region");
  assert.equal(result.rows.City, "Test city");
  assert.equal(result.rows.Latitude, "0");
  assert.equal(result.rows.Longitude, "77.5");
  assert.equal(result.rows.ISP, "Example ISP");
  assert.equal(result.rows["Time zone"], "Asia/Kolkata");
  assert.equal(result.rows.Source, "IPLocate");
  assert.equal(result.limited, false);
  assert.equal(spy.mock.calls.length, 1);
  assert.ok(!JSON.stringify(result).includes(key));
});
test("provider rejection does not retry with a different provider", async (t) => {
  for (const status of [401, 429, 503]) {
    const spy = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("", { status }),
    );
    const result = await (
      await network(query("8.8.8.8"), { ipLocateKey: key })
    ).json();
    assert.equal(result.limited, true);
    assert.equal(result.rows.Country, "Unavailable");
    assert.equal(spy.mock.calls.length, 1);
    spy.mock.restore();
  }
});
test("private, documentation and scoped addresses never contact providers", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected request"),
  );
  for (const ip of [
    "10.39.51.225",
    "192.0.2.4",
    "::1",
    "2001:db8::1",
    "fe80::1%wlan0",
    "3fff::1",
  ]) {
    const res = await network(query(ip), { ipLocateKey: key });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).rows.Scope, "Private or reserved address");
  }
  assert.equal(spy.mock.calls.length, 0);
});
test("canonical IPv6 response, invalid coordinates and hosting organization", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(
      url,
      "https://iplocate.io/api/lookup/2606%3A4700%3A4700%3A%3A1111",
    );
    return Response.json({
      ...fixture,
      ip: "2606:4700:4700:0:0:0:0:1111",
      latitude: 91,
      longitude: -181,
      company: { type: "hosting", name: "Hosting co" },
      asn: { asn: 1234, name: "Hosting network", type: "hosting" },
    });
  });
  const { rows } = await (
    await network(query("2606:4700:4700::1111"), { ipLocateKey: key })
  ).json();
  assert.equal(rows.Latitude, "Unavailable");
  assert.equal(rows.Longitude, "Unavailable");
  assert.equal(rows.ISP, "Unavailable");
  assert.equal(rows.ASN, "AS1234 — Hosting network");
});
test("mismatched IP response is not displayed", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ...fixture, ip: "1.1.1.1" }),
  );
  const result = await (
    await network(query("8.8.8.8"), { ipLocateKey: key })
  ).json();
  assert.equal(result.limited, true);
  assert.equal(result.rows.Country, "Unavailable");
});
test("unconfigured deployment uses only the existing provider including visitor IP", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://ipwho.is/8.8.8.8");
    assert.equal(init.headers["X-API-Key"], undefined);
    return Response.json({
      ip: "8.8.8.8",
      success: true,
      country: "Test country",
      region: "Test region",
      city: "Test city",
      latitude: 12.5,
      longitude: 0,
      timezone: { id: "UTC" },
      connection: { isp: "Test ISP", asn: 1234, org: "Test organization" },
    });
  });
  const result = await (
    await network(query("", "mine", { "cf-connecting-ip": "1.1.1.1" }), {
      hosting: "vercel",
      clientIp: "8.8.8.8",
    })
  ).json();
  assert.equal(result.rows["IP address"], "8.8.8.8");
  assert.equal(result.rows.ISP, "Test ISP");
  assert.equal(result.rows.Longitude, "0");
  assert.equal(result.rows["Time zone"], "UTC");
  assert.equal(result.rows.Source, "IPWhois");
  assert.equal(spy.mock.calls.length, 1);
});
