import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readMonitor, validateMonitor } from "../lib/local-monitor.ts";
import { agentURL } from "../lib/local-ports.ts";

const python = process.platform === "win32" ? "python" : "python3";
const canRun = spawnSync(python, ["-c", "import psutil"]).status === 0;
const origin = "https://cybervision-sepia.vercel.app";
const valid = {
  version: 1,
  at: Date.now(),
  platform: "test",
  scope: "local",
  cpu: 24,
  cores: [24],
  logical: 1,
  mhz: null,
  uptime: 42,
  memory: { total: 1024, available: 512, percent: 50 },
  process_count: 1,
  denied: 0,
  processes: [
    { pid: 1, name: "fixture", state: null, cpu: null, rss: 512, uptime: null },
  ],
  truncated: false,
  services: { scope: "unavailable", count: null, rows: [], truncated: false },
};
test("monitor rejects malformed readings and handles unavailable metrics", () => {
  assert.equal(validateMonitor(valid).processes[0].cpu, null);
  for (const value of [
    { ...valid, cpu: 101 },
    { ...valid, memory: { total: 0, available: 1, percent: 1 } },
    { ...valid, cores: [-1] },
    { ...valid, processes: [{ pid: 1, name: "fixture" }] },
    { ...valid, services: { scope: "x", rows: [], count: null } },
  ])
    assert.throws(() => validateMonitor(value));
});
test("monitor consent precedes network request", async (t) => {
  t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected network request"),
  );
  await assert.rejects(
    readMonitor("A".repeat(24), new AbortController().signal, false),
    /authorization/,
  );
});
test(
  "real local monitoring requires opt-in, exact origin and code and returns real readings",
  { skip: !canRun, timeout: 15000 },
  async (t) => {
    const script = [
      "import cybervision_agent as cv, psutil, threading",
      "off=cv.Agent(cv.VERCEL_SITE,port=0)",
      "on=cv.Agent(cv.VERCEL_SITE,port=0,monitor=cv.Monitor(psutil))",
      "threading.Thread(target=off.serve_forever,daemon=True).start()",
      "print(off.server_port,off.code,on.server_port,on.code,flush=True)",
      "on.serve_forever()",
    ].join("\n");
    const child = spawn(python, ["-B", "-u", "-c", script], {
      cwd: "public",
      stdio: ["ignore", "pipe", "inherit"],
    });
    t.after(() => child.kill());
    const lines = createInterface({ input: child.stdout });
    const [line] = await once(lines, "line");
    lines.close();
    const [off, offCode, on, code] = line.split(" ");
    const native = globalThis.fetch;
    const call = (port, token, data, extra = {}) =>
      native("http://127.0.0.1:" + port + "/v1/monitor", {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          ...extra,
        },
        body: JSON.stringify(data),
      });
    assert.equal((await call(off, offCode, { authorized: true })).status, 403);
    assert.equal(
      (
        await call(
          on,
          code,
          { authorized: true },
          { Origin: "https://example.com" },
        )
      ).status,
      403,
    );
    assert.equal((await call(on, "wrong", { authorized: true })).status, 401);
    assert.equal((await call(on, code, { authorized: false })).status, 400);
    assert.equal(
      (await call(on, code, { authorized: true, command: "anything" })).status,
      400,
    );
    t.mock.method(globalThis, "fetch", (url, init) => {
      assert.equal(url, agentURL + "monitor");
      return native("http://127.0.0.1:" + on + "/v1/monitor", {
        ...init,
        headers: { ...init.headers, Origin: origin },
      });
    });
    const one = await readMonitor(code, new AbortController().signal, true);
    assert.ok(one.cpu >= 0 && one.cpu <= 100);
    assert.ok(one.memory.total > 0);
    assert.ok(one.processes.some((p) => p.pid === child.pid));
    assert.equal(one.processes.find((p) => p.pid === child.pid).cpu, null);
    await new Promise((r) => setTimeout(r, 1100));
    const two = await readMonitor(code, new AbortController().signal, true);
    assert.ok(two.at > one.at);
    assert.equal(
      typeof two.processes.find((p) => p.pid === child.pid).cpu,
      "number",
    );
    assert.ok(two.memory.available <= two.memory.total);
  },
);

test("snapshot import validates structure and size", async () => {
  const { parseMonitorSnapshot } = await import("../lib/local-monitor.ts");
  assert.deepEqual(parseMonitorSnapshot(JSON.stringify(valid)), valid);
  assert.throws(() => parseMonitorSnapshot("x".repeat(1000001)), /size/);
  assert.throws(() =>
    parseMonitorSnapshot(JSON.stringify({ ...valid, at: 9e15 })),
  );
});
test(
  "offline CLI snapshot returns real local metrics without pairing",
  { skip: !canRun },
  () => {
    const result = spawnSync(
      python,
      ["public/cybervision_agent.py", "--snapshot"],
      { encoding: "utf8", timeout: 15000 },
    );
    assert.equal(result.status, 0, result.stderr);
    const reading = validateMonitor(JSON.parse(result.stdout));
    assert.ok(reading.memory.total > 0);
  },
);
