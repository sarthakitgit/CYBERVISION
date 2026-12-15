import test from "node:test";
import assert from "node:assert/strict";
import {
  localPermission,
  pairAgent,
  agentURL,
  requestLocalAccess,
} from "../lib/local-ports.ts";
test("permission status supports granular, legacy and unavailable browser APIs", async () => {
  const names = [];
  assert.equal(
    await localPermission({
      query: async (d) => {
        names.push(d.name);
        return { state: "prompt" };
      },
    }),
    "prompt",
  );
  assert.deepEqual(names, ["loopback-network"]);
  assert.equal(
    await localPermission({
      query: async (d) => {
        if (d.name === "loopback-network") throw new TypeError("unsupported");
        return { state: "denied" };
      },
    }),
    "denied",
  );
  assert.equal(
    await localPermission({
      query: async () => {
        throw new TypeError("unsupported");
      },
    }),
    "unavailable",
  );
});
test("explicit agent connection annotates loopback, keeps code on fixed origin, does not retry denied requests", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    assert.equal(url, agentURL + "pair");
    assert.equal(init.targetAddressSpace, "loopback");
    assert.equal(init.mode, "cors");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    throw new TypeError("network blocked");
  });
  await assert.rejects(
    pairAgent("A".repeat(24), new AbortController().signal),
    /Cannot reach|local network|Local network/,
  );
  assert.equal(calls, 1);
});

test("permission request reaches only loopback without pairing credentials", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    assert.equal(url, agentURL + "pair");
    assert.equal(init.method, "POST");
    assert.equal(init.credentials, "omit");
    assert.equal(init.mode, "cors");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    assert.equal(init.body, "{}");
    return new Response(null, { status: 401 });
  });
  await requestLocalAccess(new AbortController().signal);
  assert.equal(calls, 1);
});
test("permission request never treats other responses as reachable agent or retries a blocked request", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) return new Response(null, { status: 403 });
    throw new TypeError("blocked");
  });
  await assert.rejects(
    requestLocalAccess(new AbortController().signal),
    /Unexpected local response/,
  );
  await assert.rejects(
    requestLocalAccess(new AbortController().signal),
    /blocked/,
  );
  assert.equal(calls, 2);
});
