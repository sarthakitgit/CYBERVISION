import test from "node:test";
import assert from "node:assert/strict";
import { localPermission, pairAgent, agentURL } from "../lib/local-ports.ts";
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
