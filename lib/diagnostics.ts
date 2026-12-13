type Rows = Record<string, string>;
const split = (text: string) =>
  text
    .replace(/\u001b\[[0-9;]*[a-z]/gi, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

export function portReport(raw: string) {
  const ports: string[][] = [];
  const counts: Record<string, number> = {};
  const lines = split(raw);
  let host = "";
  function append(
    port: string,
    proto: string,
    state: string,
    service: string,
    version: string,
  ) {
    if (!/^\d{1,5}$/.test(port) || +port > 65535 || +port < 1) return;
    const key = state.toLowerCase();
    counts[key] = (counts[key] || 0) + 1;
    ports.push([
      host || "—",
      port + (proto ? "/" + proto.toLowerCase() : ""),
      key,
      service || "—",
      version.slice(0, 200) || "—",
    ]);
  }
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].slice(0, 512);
    const heading = s.match(/^Nmap scan report for (.+)$/i);
    if (heading) {
      host = heading[1].slice(0, 130);
      continue;
    }
    const row = s.match(
      /^(\d{1,5})(?:\/(tcp|udp|sctp))?[,\s]+(open\|filtered|closed\|filtered|open|closed|unfiltered|filtered|listening|blocked|timeout|error)(?:[,\s]+([^\s,]+))?(?:[,\s]+(.+))?$/i,
    );
    if (row) {
      append(row[1], row[2], row[3], row[4], row[5] || "");
      continue;
    }
    if (
      /^\d{1,5}$/.test(s) &&
      /^(filtered|open|closed|listening|timeout)$/i.test(lines[i + 2] || "")
    ) {
      const detail = /^\d+\s*ms/i.test(lines[i + 3] || "") ? lines[i + 3] : "";
      append(s, "", lines[i + 2], lines[i + 1].slice(0, 100), detail);
      i += detail ? 3 : 2;
      continue;
    }
    const local = s.match(
      /^(tcp6?|udp6?)\s+(?:listen\s+)?(?:\d+\s+\d+\s+)?(\S+):(\d+)\s+\S+\s+(?:LISTEN(?:ING)?\s+)?(.*)$/i,
    );
    if (local && /\bLISTEN(?:ING)?\b/i.test(s)) {
      host = local[2];
      append(local[3], local[1], "listening", "", local[4]);
    }
  }
  if (!ports.length)
    throw Error(
      "No port rows recognized. Include port, state and service, or a local LISTEN row.",
    );
  const rows: Rows = { Records: String(ports.length) };
  for (const [key, count] of Object.entries(counts))
    rows[key[0].toUpperCase() + key.slice(1)] = String(count);
  if (ports.length > 1024)
    rows["Display limit"] = "First 1,024 rows shown and saved.";
  return {
    rows,
    table: [
      ["Host", "Port", "State", "Service", "Version or details"],
      ...ports.slice(0, 1024),
    ],
  };
}

export function snapshot(raw: string) {
  const lines = split(raw);
  const rows: Rows = {},
    processes: string[][] = [],
    services: string[][] = [];
  let fields: string[] = [],
    section = "",
    app = "",
    mount = false;
  const named = (label: string, value: string) => {
    rows[label] = value.slice(0, 300);
  };
  function process(
    pid: string,
    user: string,
    cpu: string,
    mem: string,
    res: string,
    status: string,
    name: string,
  ) {
    if (!/^\d+$/.test(pid)) return;
    processes.push([
      "Process",
      pid,
      name.split(/\s+/)[0].slice(0, 110) || "—",
      user || "—",
      status || "—",
      cpu || "—",
      mem || "—",
      res || "—",
    ]);
  }
  function service(name: string, status: string, description = "") {
    services.push([
      "Service",
      "—",
      name.slice(0, 110),
      "—",
      status,
      "—",
      "—",
      description.slice(0, 150) || "—",
    ]);
  }
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].slice(0, 512);
    if (!s) continue;
    if (/^\[.+\]$/.test(s)) {
      section = s
        .replace(/[\[\]]/g, "")
        .trim()
        .toLowerCase();
      fields = [];
      mount = false;
      continue;
    }
    if (/^(Tasks|Threads|Processes):\s*\d+/i.test(s)) {
      named("Tasks", s.split(":").slice(1).join(":").trim());
      continue;
    }
    if (/^(?:KiB |MiB )?(?:Mem|Swap)\s*:/i.test(s)) {
      const mem = /mem/i.test(s),
        data = s.slice(s.indexOf(":") + 1).trim(),
        a = data.split(/\s+/);
      named(
        mem ? "Memory" : "Swap",
        /^\d/.test(data) &&
          a.length >= 3 &&
          !data.includes(",") &&
          !data.includes("total")
          ? a[0] +
              " total · " +
              a[1] +
              " used · " +
              a[2] +
              " free" +
              (mem && a[5] ? " · " + a[5] + " available" : "")
          : data,
      );
      continue;
    }
    if (/^(?:\d+%cpu|%?cpu\(s\)|cpu:)/i.test(s)) {
      named("CPU usage", s);
      continue;
    }
    if (/^cpu cores:\s*\d+/i.test(s)) {
      named("CPU cores", s.split(":")[1].trim());
      continue;
    }
    if (/\bup\s+.+load average/i.test(s)) {
      named("Uptime and load", s);
      continue;
    }
    if (/^filesystem\s+/i.test(s)) {
      mount = true;
      continue;
    }
    if (mount && /\d+%\s+/.test(s)) {
      const a = s.split(/\s+/);
      named(
        "Storage " + a[a.length - 1],
        a[1] + " total · " + a[2] + " used · " + a[3] + " available · " + a[4],
      );
      continue;
    }
    if (/^\d+:\s+[\w.@-]+:\s+</.test(s)) {
      named(
        "Interface " + s.split(":")[1].trim(),
        s.split(":").slice(2).join(":").trim(),
      );
      continue;
    }
    if (
      /^(?:system|apps?|free)\.?$/i.test(s) &&
      /\b[GMK]B of RAM/i.test(lines[i + 1] || "")
    ) {
      named(s.replace(".", "") + " RAM", lines[++i]);
      continue;
    }
    if (/^(?:SERVICES|PROCESSES|Running app)$/i.test(s)) {
      section = s.toLowerCase();
      fields = [];
      continue;
    }
    if (
      section === "running app" &&
      /^\d+(\.\d+)?\s*[KMG]B$/i.test(lines[i + 1] || "")
    ) {
      app = s;
      named("Running app", app + " · " + lines[i + 1]);
      continue;
    }
    if (section === "services" && /(?:Service|Manager)$/i.test(s)) {
      service(s, "Reported", app);
      continue;
    }
    if (
      section === "processes" &&
      /^[a-z0-9_]+(?:\.[a-z0-9_]+){1,}$/i.test(s)
    ) {
      named("Main package", s);
      continue;
    }
    const svc = s.match(
      /^(?:●\s+)?(\S+\.service)\s+\S+\s+(\S+)\s+(\S+)\s*(.*)/i,
    );
    if (svc) {
      service(svc[1], svc[3], svc[4]);
      continue;
    }
    const win = s.match(/^(Running|Stopped|Paused)\s+([\w.-]+)\s+(.+)$/i);
    if (win) {
      service(win[2], win[1], win[3]);
      continue;
    }
    if (/^package:[\w.]+$/i.test(s)) {
      named(
        "Installed packages",
        String((Number(rows["Installed packages"]) || 0) + 1),
      );
      continue;
    }
    const task = s.match(/^(.+?\.exe)\s+(\d+)\s+\S+\s+\d+\s+([\d,.]+\s*K)$/i);
    if (task) {
      process(task[2], "", "", "", task[3], "", task[1]);
      continue;
    }
    const a = s.split(/\s+/);
    if (
      /\bPID\b/i.test(s) &&
      /\b(USER|COMMAND|ARGS|CMD|NAME|S|STAT)\b/i.test(s)
    ) {
      fields = a.map((v) => v.toUpperCase());
      continue;
    }
    if (fields.length) {
      const read = (...names: string[]) =>
        a[fields.findIndex((name) => names.includes(name))] || "";
      if (/^\d+$/.test(read("PID"))) {
        const rss = read("RSS");
        process(
          read("PID"),
          read("USER", "UID"),
          read("%CPU", "CPU%", "CPU"),
          read("%MEM", "MEM%", "MEM"),
          rss ? rss + " KB" : read("RES"),
          read("S", "STAT", "STATE"),
          read("COMMAND", "ARGS", "CMD", "NAME") || a[fields.length] || "",
        );
        continue;
      }
    }
    if (section === "device information" && !rows.Device)
      named(
        "Device",
        s +
          (/^\d+(\.\d+)*$/.test(lines[i + 1] || "")
            ? " · OS " + lines[i + 1]
            : ""),
      );
    if (section === "system time" && !rows["System time"])
      named("System time", s);
  }
  if (!Object.keys(rows).length && !services.length && !processes.length)
    throw Error(
      "No process, service or system rows recognized. Include column headers with the data.",
    );
  if (processes.length) rows["Process rows"] = String(processes.length);
  if (services.length) rows["Service rows"] = String(services.length);
  const list = [...processes, ...services];
  if (list.length > 1000)
    rows["Display limit"] = "First 1,000 rows shown and saved.";
  return {
    rows,
    table: list.length
      ? [
          [
            "Type",
            "PID",
            "Name",
            "User",
            "State",
            "CPU %",
            "RAM %",
            "Resident / notes",
          ],
          ...list.slice(0, 1000),
        ]
      : undefined,
  };
}

export function classify(s: string) {
  if (
    /\[security\]|\bavc:\s*(granted|denied)|failed password|invalid user|unauthori[sz]ed|authentication failure|access denied|failed log(in|on)|permission denied|\b(401|403)\b/i.test(
      s,
    )
  )
    return "Security";
  if (
    /\[(?:error|fatal|critical)\]|\b(fatal|critical|panic|crash|error|exception|failed)\b|(?:^|\s)[EF]\s+[\w.]+:|\s5\d{2}\s/i.test(
      s,
    )
  )
    return "Error";
  if (
    /\b(warn(ing)?|timeout|timed out)\b|(?:^|\s)W\s+[\w.]+:|\s4\d{2}\s/i.test(s)
  )
    return "Warning";
  return "Info";
}
export function logs(raw: string) {
  const input = split(raw);
  if (!input.length) throw Error("No readable log entries.");
  const counts: Record<string, number> = {
    Security: 0,
    Error: 0,
    Warning: 0,
    Info: 0,
  };
  const entries = [];
  for (let i = input.length - 1; i >= 0; i--) {
    const row = input[i],
      level = classify(row);
    counts[level]++;
    if (entries.length < 1000)
      entries.push({
        time: "Line " + (i + 1),
        level,
        text: row.slice(0, 1500) + (row.length > 1500 ? "…" : ""),
      });
  }
  return { entries, counts, total: input.length };
}
