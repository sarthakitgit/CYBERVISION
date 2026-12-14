import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import {
  agentURL,
  parsePorts,
  pairAgent,
  runScan,
  stopScan,
  counts,
  portTable,
} from "../lib/local-ports.ts";
import { portReport } from "../lib/diagnostics.ts";

const code = "A".repeat(24);
const job = {
  id: crypto.randomUUID(),
  ports: "80, 443",
  timeout: 500,
  authorized: true,
};
const origin = "https://cybervision.giftedcamellia9.chatgpt.site";
test("local port lists are bounded, deduplicated and retain order", () => {
  assert.deepEqual(
    parsePorts("443, 80 - 82, 81, 65535"),
    [443, 80, 81, 82, 65535],
  );
  assert.equal(parsePorts("1-1024").length, 1024);
  for (const input of [
    "",
    "80,",
    "0",
    "65536",
    "3-1",
    "1-1025",
    "1-1024,1025",
    "80-443,x.test",
    "x.y:80",
    "80;echo 1",
    "127.0.0.1",
    "22 ".repeat(90),
  ])
    assert.throws(() => parsePorts(input));
});
test("permission, code and port validation precede any agent request", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () => assert.fail());
  await assert.rejects(
    pairAgent("abc", new AbortController().signal),
    /24-character/,
  );
  for (const bad of [{ authorized: false }, { ports: "0" }, { timeout: 10000 }])
    await assert.rejects(
      runScan({ ...job, ...bad }, code, new AbortController(), () => {}),
    );
  assert.equal(spy.mock.calls.length, 0);
});
test("partial or malformed streams never become complete scans", async (t) => {
  const row =
    JSON.stringify({ port: 80, ms: 0.2, service: "http", state: "closed" }) +
    "\n";
  let body = "";
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Response(body, {
        headers: { "Content-Type": "application/x-ndjson" },
      }),
  );
  for (body of [
    row,
    row + row,
    row + '{"done":2}\n',
    "bad\n",
    row.replace("closed", "bogus"),
    row.replace("0.2", "-1"),
    "x".repeat(1200),
  ]) {
    await assert.rejects(
      runScan(job, code, new AbortController(), () => {}),
      /interrupted/,
    );
  }
});
test("timeouts and errors remain distinct from closed and open", () => {
  const rows = [
    { port: 80, state: "timeout", ms: 2000, service: "" },
    { port: 443, state: "error", ms: 1, service: "" },
  ];
  assert.deepEqual(counts(rows), { open: 0, closed: 0, timeout: 1, error: 1 });
  assert.deepEqual(portTable(rows)[1], [
    "80/tcp",
    "HTTP",
    "timeout",
    "2000.00 ms",
  ]);
  assert.equal(portReport("80/tcp error http 0.01 ms").rows.Error, "1");
});

const python = process.platform === "win32" ? "python" : "python3";
const supported =
  spawnSync(python, ["-c", "import sys; sys.exit(sys.version_info < (3,9))"])
    .status === 0;
const integration = {
  timeout: 12000,
  skip: supported ? false : "Requires Python 3.9+",
};

// Exercise temporary sockets owned by this test only. A bound socket that
// isn't listening supplies the negative fixture. Stub checks for stop tests.
async function localAgent(t, stub = false, vercel = false) {
  const bootstrap = [
    "import socket, cybervision_agent as cv",
    vercel ? "agent=cv.Agent(cv.VERCEL_SITE, port=0)" : "agent=cv.Agent(port=0)",
    "negative=socket.socket()",
    'negative.bind(("127.0.0.1",0))',
    ...(stub
      ? [
          'cv.check_port=lambda p,t: dict(port=p, state="closed", service="", ms=1)',
          "cv.INTERVAL=0.12",
        ]
      : []),
    "print(agent.server_port, agent.code, negative.getsockname()[1],flush=True)",
    "agent.serve_forever()",
  ].join("\n");
  const child = spawn(python, ["-B", "-u", "-c", bootstrap], {
    cwd: "public",
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout });
  const [info] = await once(lines, "line");
  lines.close();
  const [port, token, closed] = info.split(" ");
  const url = "http://127.0.0.1:" + port + "/v1/";
  const send = globalThis.fetch;
  // Model the Origin supplied by a browser and direct only the paired
  // agent's fixed endpoint to the temporary test listener.
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.ok(endpoint.startsWith(agentURL));
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    return send(endpoint.replace(agentURL, url), {
      ...init,
      headers: { ...init.headers, Origin: origin },
    });
  });
  return { token, closed, url, send };
}
test(
  "agent restricts origins, code, authorization, fields and port counts",
  integration,
  async (t) => {
    const { url, send, token } = await localAgent(t, true);
    const headers = {
      Origin: origin,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    };
    const preflight = await send(url + "scan", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    for (const [changes, data, status] of [
      [{ Origin: "https://invalid.example" }, job, 403],
      [{ Origin: "null" }, job, 403],
      [{ Authorization: "Bearer wrong" }, job, 401],
      [{ "Content-Type": "text/plain" }, job, 415],
      [{}, { ...job, authorized: false }, 400],
      [{}, { ...job, authorized: 1 }, 400],
      [{}, { ...job, target: "192.0.2.1" }, 400],
      [{}, { ...job, ports: "80,0" }, 400],
      [{}, { ...job, ports: "1-1025" }, 400],
      [{}, { ...job, timeout: 1 }, 400],
      [{}, { ...job, ports: "80".repeat(720) }, 413],
    ]) {
      const response = await send(url + "scan", {
        method: "POST",
        headers: { ...headers, ...changes },
        body: JSON.stringify(data),
      });
      assert.equal(response.status, status);
      if (status === 403)
        assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    }
  },
);
test(
  "TypeScript pairs with Python, streams real TCP states and imports a terminal report",
  integration,
  async (t) => {
    const { token, closed } = await localAgent(t);
    const listener = createServer((socket) => socket.end());
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    t.after(() => listener.close());
    const open = listener.address().port;
    const ports = [open, closed].join(",");
    const seconds = await pairAgent(token, new AbortController().signal);
    assert.ok(seconds > 0 && seconds <= 1800);
    const rows = [];
    await runScan({ ...job, ports }, token, new AbortController(), (r) =>
      rows.push(r),
    );
    assert.deepEqual(
      rows.map((r) => r.state),
      ["open", "closed"],
    );
    assert.deepEqual(
      rows.map((r) => r.port),
      [open, Number(closed)],
    );
    assert.ok(rows.every((r) => r.ms >= 0));
    const result = execFileSync(
      python,
      ["-B", "public/cybervision_agent.py", "--report", ports],
      { encoding: "utf8" },
    );
    assert.deepEqual(portReport(result).rows, {
      Records: "2",
      Open: "1",
      Closed: "1",
    });
  },
);
test(
  "the agent rejects concurrent jobs and stops an active scan",
  integration,
  async (t) => {
    const { token } = await localAgent(t, true);
    const rows = [];
    let first;
    const ready = new Promise((resolve) => (first = resolve));
    const result = runScan(
      { ...job, ports: "1-30" },
      token,
      new AbortController(),
      (r) => {
        rows.push(r);
        first();
      },
    );
    const stopped = assert.rejects(result, /interrupted/);
    await ready;
    await assert.rejects(
      runScan(
        { ...job, id: crypto.randomUUID() },
        token,
        new AbortController(),
        () => {},
      ),
      /busy/,
    );
    await stopScan(job.id, token);
    await stopped;
    assert.ok(rows.length >= 1 && rows.length < 30);
  },
);

test("Vercel agent pairs only with the exact production origin", integration, async (t) => {
  const { url, token, send } = await localAgent(t, true, true);
  const verified = "https://cybervision-sepia.vercel.app";
  for (const [sender, status] of [[verified, 200], [origin, 403], ["https://unrelated.vercel.app", 403]]) {
    const response = await send(url + "pair", {
      method: "POST",
      headers: { Origin: sender, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), status === 200 ? verified : null);
  }
});
