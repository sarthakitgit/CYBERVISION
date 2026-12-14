import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/network/route.ts";
import { GET } from "../app/api/ping/route.ts";

function req(mode, host, headers = {}) {
  return new Request("https://cybervision-sepia.vercel.app/api/network", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Cybervision": "1", ...headers },
    body: JSON.stringify({ mode, host }),
  });
}

test("Next routes provide uncached ping and private address lookup", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("private lookup left device"));
  const ping = GET();
  assert.equal(ping.status, 204);
  assert.equal(ping.headers.get("cache-control"), "no-store");
  const response = await POST(req("ip", "127.0.0.1"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match((await response.json()).rows.Scope, /reserved/);
});

test("Vercel uses only its own forwarded IP; private and missing addresses fail safely", async (t) => {
  const previous = process.env.VERCEL;
  t.after(() => {
    if (previous === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  });
  const headers = { "x-forwarded-for": "8.8.8.8", "cf-connecting-ip": "1.1.1.1" };
  t.mock.method(globalThis, "fetch", async (endpoint) => {
    assert.equal(endpoint, "https://ipwho.is/8.8.8.8");
    return Response.json({ city: "Test", connection: { asn: 123 } });
  });
  delete process.env.VERCEL;
  assert.equal((await POST(req("mine", "", headers))).status, 503);
  process.env.VERCEL = "1";
  assert.equal((await POST(req("mine", "", { "x-forwarded-for": "127.0.0.1" }))).status, 503);
  assert.equal((await POST(req("mine", "", { "cf-connecting-ip": "1.1.1.1" }))).status, 503);
  const result = await POST(req("mine", "", headers));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).rows["IP address"], "8.8.8.8");
});
