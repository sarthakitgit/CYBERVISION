import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fingerprint, kind, human } from "../lib/fingerprint.ts";
import { generate, passphrase, breachCheck } from "../lib/passwords.ts";
import { evaluate } from "../lib/strength.ts";
import { parseLink, cleanUrl, publicDomain } from "../lib/links.ts";
import { portReport, snapshot, logs } from "../lib/diagnostics.ts";
import { network } from "../worker/network.ts";

test("files are fingerprinted in chunks and match the platform digests", async () => {
  for (const bytes of [
    Buffer.from("abc"),
    Buffer.alloc(0),
    Buffer.alloc(1100000, 123),
  ]) {
    const file = new File([bytes], "check.bin");
    const values = await fingerprint(file, () => {});
    for (const [name, hash] of [
      ["SHA-256", "sha256"],
      ["SHA-512", "sha512"],
      ["SHA-1", "sha1"],
      ["MD5", "md5"],
    ]) {
      assert.equal(values[name], createHash(hash).update(bytes).digest("hex"));
    }
  }
});
test("file signature wins over extension", async () => {
  const b = Buffer.from("7f454c460102", "hex");
  assert.equal(kind(b)[1], "application/x-executable");
  const r = await fingerprint(new File([b], "notes.txt"), () => {});
  assert.match(r["Extension check"], /Different/);
  assert.equal(
    human(createHash("sha256").update("abc").digest()),
    "saturn-juliet-black-kentucky",
  );
});
test("generation returns the requested length and ten-word phrases", () => {
  assert.equal(generate(64).length, 64);
  assert.equal(generate(16).length, 16);
  assert.equal(passphrase().split("-").length, 10);
  assert.equal(evaluate("password").score, 0);
});
test("breach query sends only five hex digits with response padding", async (t) => {
  const text = "test-only-value";
  const hash = createHash("sha1").update(text).digest("hex").toUpperCase();
  const spy = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(
      url,
      "https://api.pwnedpasswords.com/range/" + hash.slice(0, 5),
    );
    assert.equal(init.headers["Add-Padding"], "true");
    assert.equal(init.body, undefined);
    return new Response(hash.slice(5) + ":23\r\n");
  });
  assert.equal(await breachCheck(text, new AbortController().signal), 23);
  assert.equal(spy.mock.calls.length, 1);
});
test("local link checks normalize and redact without a network request", (t) => {
  const spy = t.mock.method(globalThis, "fetch", () => assert.fail());
  const r = parseLink(
    "http://demo:example@example.org/a.exe?token=PRIVATE#fragment",
  );
  assert.equal(r.flags.length, 3);
  assert.equal(cleanUrl(r.url), "http://example.org/a.exe?…#…");
  assert.equal(spy.mock.calls.length, 0);
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,hello",
    "ftp://example.com",
    "https://",
    "hello world",
  ])
    assert.throws(() => parseLink(bad));
  assert.equal(publicDomain("example.com"), true);
  for (const local of [
    "local",
    "router.home",
    "127.0.0.1",
    "example.invalid",
    "a/other.org",
    "192.168.0.1",
  ])
    assert.equal(publicDomain(local), false);
});
test("port tables and multiline text retain observed states and versions", () => {
  const r = portReport(
    "PORT STATE SERVICE VERSION\n443/tcp open https Example v1.2\n23\nTelnet\nFILTERED\n2000ms timeout\n99999/tcp open invalid",
  );
  assert.equal(r.rows.Records, "2");
  assert.equal(r.rows.Filtered, "1");
  assert.equal(r.table[1][4], "Example v1.2");
  assert.equal(r.table[2][4], "2000ms timeout");
  assert.throws(() => portReport("no table here"));
});
test("Android top, ps, memory, uptime, storage and service snapshots", () => {
  const s = snapshot(
    "Tasks: 3 total, 1 running\n Mem: 3.6G total, 3.5G used\n Swap: 1.8G total, 1.5G used\n800%cpu 0%user 800%idle\n PID USER PR NI VIRT RES SHR S %CPU %MEM TIME+ ARGS\n 32 example 10 -10 5G 148M 96M S 53.3 3.9 0:35.38 example\nUSER PID %CPU %MEM VSZ RSS TTY STAT START TIME COMMAND\nlocal 9 0.2 1.0 7810 510 tty S 11:11 0:01 web\n[ STORAGE USAGE ]\nFilesystem Size Used Avail Use% Mounted on\n/dev/data 47G 27G 20G 58% /data\n[ SYSTEM UPTIME ]\n12:17:59 up 11:11, 0 users, load average: 0.58\nSERVICES\nSyncService\nStarted by app.",
  );
  assert.equal(s.rows["Process rows"], "2");
  assert.equal(s.rows["Service rows"], "1");
  assert.match(s.rows["Storage /data"], /58%/);
  assert.match(s.rows["Uptime and load"], /11:11/);
  assert.equal(s.table[1][6], "3.9");
  assert.equal(s.table[1][5], "53.3");
  assert.equal(s.table[2][2], "web");
});
test("Windows processes and Linux and Windows services", () => {
  const r = snapshot(
    "example.exe          421 Console 1   5,622 K\nRunning TestSvc Friendly Service\nweb.service loaded active running Web Server",
  );
  assert.equal(r.rows["Process rows"], "1");
  assert.equal(r.rows["Service rows"], "2");
  assert.throws(() => snapshot("unknown header"));
});
test("log parsing preserves allowed and denied actions without labeling either as malware", () => {
  const data = logs(
    "[INFO] ready\nW app: avc: granted read\nW app: avc: denied execute\nE app: example\n[WARNING] timeout",
  );
  assert.deepEqual(data.counts, { Info: 1, Warning: 1, Security: 2, Error: 1 });
  assert.equal(data.entries[3].level, "Security");
  assert.match(data.entries[3].text, /granted/);
});
function request(mode, host) {
  return new Request("https://example.org/api/network", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Cybervision": "1" },
    body: JSON.stringify({ mode, host }),
  });
}
test("private and reserved lookups never reach a third party", async (t) => {
  const spy = t.mock.method(globalThis, "fetch", () => assert.fail());
  for (const host of [
    "::1",
    "10.0.0.1",
    "192.168.1.5",
    "2001:db8::1",
    "127.0.0.1",
    "169.254.1.1",
    "::ffff:127.0.0.1",
  ]) {
    const body = await (await network(request("ip", host))).json();
    assert.match(body.rows.Scope, /reserved/);
  }
  for (const host of [
    "https://example.com",
    "internal.local",
    "x.invalid",
    "wrong name",
  ])
    assert.equal((await network(request("record", host))).status, 400);
  assert.equal(spy.mock.calls.length, 0);
});
test("public lookup uses only fixed hosts, never the submitted website", async (t) => {
  const hosts = [];
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    const url = new URL(endpoint);
    hosts.push(url.hostname);
    assert.equal(init.redirect, "error");
    if (url.hostname === "dns.google")
      return Response.json({ Answer: [{ data: "8.8.8.8" }] });
    if (url.hostname === "ipwho.is")
      return Response.json({
        city: "Sample",
        connection: { asn: 123, org: "Provider" },
      });
    return Response.json({
      results: [
        {
          task: { url: "https://example.com/", time: "2025-01-01" },
          page: {
            url: "https://example.com/home",
            ip: "8.8.8.8",
            status: "200",
          },
        },
      ],
    });
  });
  const ip = await (await network(request("ip", "example.com"))).json();
  assert.match(ip.rows.ASN, /AS123/);
  const page = await (await network(request("record", "example.com"))).json();
  assert.equal(page.records[0].status, "200");
  assert.deepEqual([...new Set(hosts)].sort(), [
    "dns.google",
    "ipwho.is",
    "urlscan.io",
  ]);
});
test("public URL records keep matching hosts and redact redirect parameters", async (t) => {
  const page = {
    url: "https://example.org/next?token=secret#fragment",
    ip: "192.0.2.6",
    status: 200,
  };
  t.mock.method(globalThis, "fetch", async (endpoint) => {
    if (new URL(endpoint).hostname === "dns.google")
      return Response.json({ Answer: [] });
    return Response.json({
      results: [
        { task: { url: "https://other.example.org/" }, page },
        { task: { url: "https://example.org/?token=secret" }, page },
        { task: { url: "https://example.org/" }, page },
      ],
    });
  });
  const response = await network(request("record", "example.org"));
  const { records } = await response.json();
  assert.equal(records.length, 1);
  assert.equal(records[0].original, "https://example.org/");
  assert.equal(records[0].final, "https://example.org/next?…#…");
  assert.equal(records[0].ip, "192.0.2.6");
  assert.equal(records[0].status, "200");
  assert.doesNotMatch(JSON.stringify(records), /secret|fragment/);
});
test("unavailable providers leave fields unconfirmed", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("busy", { status: 429 }),
  );
  const data = await (await network(request("ip", "8.8.8.8"))).json();
  assert.equal(data.limited, true);
  assert.equal(data.rows.ASN, "Unavailable");
  const page = await (await network(request("record", "example.com"))).json();
  assert.equal(page.records, null);
  assert.deepEqual(page.addresses, []);
});

test("bounded executable metadata and double extensions", async () => {
  const elf = Buffer.alloc(64);
  elf.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  elf.writeUInt16LE(62, 18);
  const result = await fingerprint(new File([elf], "notes.pdf.exe"), () => {});
  assert.equal(result.Architecture, "x86-64");
  assert.match(result["Header hex (first 64 bytes)"], /7F 45 4C 46/);
  const pe = Buffer.alloc(128);
  pe.set([0x4d, 0x5a]);
  pe.writeUInt32LE(64, 60);
  pe.set([0x50, 0x45, 0, 0], 64);
  pe.writeUInt16LE(0x8664, 68);
  assert.equal(
    (await fingerprint(new File([pe], "test.exe"), () => {})).Architecture,
    "x86-64",
  );
});

test("ZIP metadata identifies path and executable name warnings without extraction", async () => {
  const { zipMetadata } = await import("../lib/file-inspection.ts");
  const name = Buffer.from("../test.exe");
  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(name.length, 28);
  name.copy(central, 46);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  const result = await zipMetadata(new File([central, end], "test.zip"));
  assert.equal(result["ZIP path warnings"], "1");
  assert.equal(result["ZIP executable/script names"], "1");
  assert.match(
    (await zipMetadata(new File([end], "bad.zip")))["ZIP inventory"],
    /Unavailable/,
  );
});
