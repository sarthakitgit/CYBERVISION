"use client";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  Cpu,
  MemoryStick,
  Plug,
  Pause,
  Play,
  Download,
  Copy,
  Activity,
  Server,
} from "lucide-react";
import {
  AppContext,
  Notice,
  ReportActions,
  report,
  friendly,
  size,
} from "../common";
import LocalPermissionHelp from "./local-permission";
import { pairAgent } from "../../lib/local-ports";
import {
  readMonitor,
  parseMonitorSnapshot,
  type MonitorReading,
} from "../../lib/local-monitor";

const pct = (v: number | null) =>
  v === null ? "Unavailable" : v.toFixed(1) + "%";
const mem = (v: number | null) => (v === null ? "Unavailable" : size(v));
const age = (v: number | null) =>
  v === null
    ? "Unavailable"
    : Math.floor(v / 3600) + "h " + (Math.floor(v / 60) % 60) + "m";
type Point = { at: number; cpu: number | null; memory: number | null };
function History({
  points,
  field,
  title,
}: {
  points: Point[];
  field: "cpu" | "memory";
  title: string;
}) {
  const end = points.at(-1)?.at ?? 0;
  const segments: string[] = [];
  let line: string[] = [];
  let previous = 0;
  for (const p of points) {
    if (previous && p.at - previous > 15000) {
      if (line.length) segments.push(line.join(" "));
      line = [];
    }
    previous = p.at;
    const v = p[field];
    if (v === null) {
      if (line.length) segments.push(line.join(" "));
      line = [];
      continue;
    }
    line.push(
      Math.max(0, 300 - ((end - p.at) / 60000) * 300) + "," + (100 - v),
    );
  }
  if (line.length) segments.push(line.join(" "));
  return (
    <div className="monitorHistory">
      <svg
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
        role="img"
        aria-label={title + " over the past 60 seconds"}
      >
        {[0, 25, 50, 75, 100].map((y) => (
          <line
            key={y}
            x1="0"
            x2="300"
            y1={y}
            y2={y}
            stroke="var(--line)"
            strokeWidth=".6"
          />
        ))}
        {[0, 75, 150, 225, 300].map((x) => (
          <line
            key={x}
            x1={x}
            x2={x}
            y1="0"
            y2="100"
            stroke="var(--line)"
            strokeWidth=".6"
          />
        ))}
        {segments.map((s, i) => (
          <polyline
            key={i}
            points={s}
            fill="none"
            stroke="var(--blue)"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {points.at(-1)?.[field] != null && (
          <circle
            cx="300"
            cy={100 - points.at(-1)![field]!}
            r="2.5"
            fill="var(--blue)"
          />
        )}
      </svg>
      <div className="monitorAxis">
        <span>60 seconds ago</span>
        <span>0–100% · now</span>
      </div>
    </div>
  );
}
export default function LocalMonitor() {
  const { prefs, notify } = useContext(AppContext);
  const [code, setCode] = useState(""),
    [authorized, setAuthorized] = useState(false),
    [session, setSession] = useState("");
  const [platform, setPlatform] = useState("Windows"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [reading, setReading] = useState<MonitorReading>(),
    [points, setPoints] = useState<Point[]>([]);
  const [imported, setImported] = useState(false);
  const [paused, setPaused] = useState(false),
    [tab, setTab] = useState<"Processes" | "Services">("Processes");
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState<"cpu" | "rss" | "name">("cpu"),
    [limit, setLimit] = useState(30);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    setPlatform(
      /Android/i.test(navigator.userAgent)
        ? "Android"
        : /Windows/i.test(navigator.userAgent)
          ? "Windows"
          : "Mac / Linux",
    );
    return () => pending.current?.abort();
  }, []);
  const python =
    platform === "Windows"
      ? "py"
      : platform === "Android"
        ? "python"
        : "python3";
  const [flag, setFlag] = useState("--vercel");
  useEffect(
    () =>
      setFlag(
        location.origin === "http://127.0.0.1:5173"
          ? "--dev"
          : location.origin === "https://cybervision-sepia.vercel.app"
            ? "--vercel"
            : "",
      ),
    [],
  );
  const install = python + " -m pip install psutil";
  const launch = [python, "cybervision_agent.py", flag, "--monitor"]
    .filter(Boolean)
    .join(" ");
  async function importSnapshot(file: File) {
    if (busy || session) return;
    setBusy(true);
    setError("");
    try {
      if (file.size > 1000000)
        throw Error("Snapshot exceeds the allowed size.");
      const value = parseMonitorSnapshot(await file.text());
      setReading(value);
      setPoints([
        { at: value.at, cpu: value.cpu, memory: value.memory?.percent ?? null },
      ]);
      setImported(true);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  }
  function disconnect() {
    setImported(false);
    pending.current?.abort();
    setSession("");
    setCode("");
    setReading(undefined);
    setPoints([]);
    setPaused(false);
    setAuthorized(false);
  }
  async function connect() {
    if (!authorized || busy) return;
    const c = new AbortController();
    pending.current = c;
    const timer = setTimeout(() => c.abort(), 60000);
    setBusy(true);
    setError("");
    try {
      const token = code.trim();
      await pairAgent(token, c.signal);
      const reading = await readMonitor(token, c.signal, true);
      if (c.signal.aborted) return;
      setReading(reading);
      setPoints([
        {
          at: reading.at,
          cpu: reading.cpu,
          memory: reading.memory?.percent ?? null,
        },
      ]);
      setImported(false);
      setSession(token);
      setCode("");
    } catch (e) {
      if (!c.signal.aborted)
        setError(friendly(e) + " Start the latest agent with --monitor.");
      else
        setError(
          "Connection timed out. If Chrome showed a permission prompt, allow local access and try again.",
        );
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!session || paused) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    async function poll() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 10000);
      try {
        const r = await readMonitor(session, controller.signal, true);
        if (!active) return;
        setReading(r);
        setPoints((old) =>
          [
            ...old.filter((p) => p.at >= r.at - 60000),
            { at: r.at, cpu: r.cpu, memory: r.memory?.percent ?? null },
          ].slice(-61),
        );
        setError("");
      } catch (e) {
        if (active) {
          setError(friendly(e));
          setSession("");
          setPaused(false);
        }
        return;
      } finally {
        clearTimeout(timeout);
      }
      if (active)
        timer = setTimeout(poll, Math.max(1000, prefs.refresh * 1000));
    }
    timer = setTimeout(poll, Math.max(1000, prefs.refresh * 1000));
    return () => {
      active = false;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [session, paused, prefs.refresh]);
  const sustained = (field: "cpu" | "memory", threshold: number) => {
    const end = points.at(-1)?.at ?? 0;
    const recent = points.filter((p) => p.at >= end - 12000);
    return (
      recent.length >= 3 &&
      end - recent[0].at >= 10000 &&
      recent.every((p) => p[field] !== null && p[field]! >= threshold)
    );
  };
  const rows = useMemo(() => {
    if (!reading) return [];
    return [...reading.processes]
      .filter((p) =>
        (p.name + " " + p.pid).toLowerCase().includes(query.toLowerCase()),
      )
      .sort((a, b) =>
        sort === "name"
          ? a.name.localeCompare(b.name)
          : (b[sort] ?? -1) - (a[sort] ?? -1),
      );
  }, [reading, query, sort]);
  const services =
    reading?.services.rows.filter((s) =>
      (s.name + " " + s.state).toLowerCase().includes(query.toLowerCase()),
    ) ?? [];
  const item = useMemo(
    () =>
      reading
        ? report(
            "processes",
            "Local device snapshot",
            {
              Source: imported
                ? "Imported local snapshot"
                : "Authorized local agent",
              Platform: reading.platform,
              Scope: reading.scope,
              "Recorded at": new Date(reading.at).toLocaleString(),
              CPU: pct(reading.cpu),
              Memory: pct(reading.memory?.percent ?? null),
              "RAM total": mem(reading.memory?.total ?? null),
              "RAM available": mem(reading.memory?.available ?? null),
              "Processes visible": String(reading.process_count),
              "Service scope": reading.services.scope,
              "Services visible":
                reading.services.count === null
                  ? "Unavailable"
                  : String(reading.services.count),
              "Process rows capped": reading.truncated ? "Yes" : "No",
              "Service rows capped": reading.services.truncated ? "Yes" : "No",
            },
            tab === "Processes"
              ? [
                  ["PID", "Process", "CPU", "RAM", "State"],
                  ...rows.map((p) => [
                    String(p.pid),
                    p.name,
                    pct(p.cpu),
                    mem(p.rss),
                    p.state ?? "Unavailable",
                  ]),
                ]
              : [
                  ["Service", "State", "Startup"],
                  ...services.map((s) => [
                    s.name,
                    s.state,
                    s.startup ?? "Unavailable",
                  ]),
                ],
          )
        : undefined,
    [reading, rows, tab, query, imported],
  );
  return (
    <>
      <section className="panel monitorPanel">
        <div className="sectionBar">
          <h2>
            <Activity size={20} /> Local device monitoring
          </h2>
          <span className={session && !paused ? "live" : "muted"}>
            {session
              ? paused
                ? "Paused"
                : "Live"
              : imported
                ? "Snapshot"
                : "Disconnected"}
          </span>
        </div>
        {!session && (
          <div className="monitorConnect">
            <p>Read-only monitoring. Device metrics stay local.</p>
            <div
              className="portSwitch"
              role="group"
              aria-label="Device platform"
            >
              {["Windows", "Mac / Linux", "Android"].map((p) => (
                <button
                  key={p}
                  aria-pressed={p === platform}
                  onClick={() => setPlatform(p)}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="actions">
              <a className="button" href="/cybervision_agent.py" download>
                <Download />
                Download agent
              </a>
              <a
                className="textLink"
                href="https://github.com/sarthakitgit/CYBERVISION/blob/main/public/cybervision_agent.py"
                target="_blank"
                rel="noreferrer"
              >
                View source
              </a>
            </div>
            <p>Python 3.9+ · Run in the download folder:</p>
            {[install, launch].map((c) => (
              <div className="portCommand" key={c}>
                <code>{c}</code>
                <button
                  className="plain"
                  aria-label="Copy command"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(c);
                      notify("Command copied");
                    } catch {
                      notify("Select and copy the command manually.");
                    }
                  }}
                >
                  <Copy />
                </button>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connect();
              }}
            >
              <label htmlFor="monitor-code">
                Private pairing code (30 minutes)
              </label>
              <input
                id="monitor-code"
                type="password"
                value={code}
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Paste the agent code"
              />
              <label className="monitorConsent">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => setAuthorized(e.target.checked)}
                />{" "}
                I authorize read-only monitoring of this device.
              </label>
              <button
                className="primary"
                disabled={!authorized || code.length !== 24 || busy}
              >
                <Plug />
                {busy ? "Waiting for local access…" : "Connect agent"}
              </button>
            </form>
            <p>Keep the agent running. Allow local access if prompted.</p>
            <details>
              <summary>Import snapshot (no connection needed)</summary>
              <div className="portCommand">
                <code>
                  {python} cybervision_agent.py --snapshot &gt;
                  cybervision_snapshot.json
                </code>
                <button
                  className="plain"
                  aria-label="Copy snapshot command"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        python +
                          " cybervision_agent.py --snapshot > cybervision_snapshot.json",
                      );
                      notify("Command copied");
                    } catch {
                      notify("Select and copy the command manually.");
                    }
                  }}
                >
                  <Copy />
                </button>
              </div>
              <label>
                Open snapshot file{" "}
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void importSnapshot(file);
                  }}
                />
              </label>
              {platform === "Android" && (
                <p>
                  If psutil is unavailable, run{" "}
                  <code>top -b -n 1; ps aux; free -h</code> and paste the output
                  into Import report below.
                </p>
              )}
            </details>
            <details>
              <summary>Connection help</summary>
              {platform === "Android" && (
                <p>
                  Android may restrict process and service visibility. If psutil
                  is unavailable, use the snapshot import below. No root needed.
                </p>
              )}
              <LocalPermissionHelp />
              <p>
                If the browser cannot connect, import a snapshot below. Do not
                disable browser security.
              </p>
            </details>
          </div>
        )}
        <Notice>{error}</Notice>
        {session && (
          <div className="actions">
            <button
              onClick={() => {
                setPaused((p) => !p);
              }}
            >
              {paused ? <Play /> : <Pause />}
              {paused ? "Resume" : "Pause"}
            </button>
            <button onClick={disconnect}>Disconnect</button>
            <span>
              {reading?.platform} · {prefs.refresh}s refresh
            </span>
          </div>
        )}
        {reading && !session && (
          <button onClick={disconnect}>Clear last snapshot</button>
        )}
        {reading && (
          <p>
            {session && !paused
              ? "Last sample"
              : "Recorded snapshot (not live)"}
            : {new Date(reading.at).toLocaleTimeString()} · {reading.scope}
          </p>
        )}
      </section>
      {reading && (
        <>
          {session && !paused && sustained("cpu", 85) && (
            <Notice>
              CPU has remained at or above 85% for at least 10 seconds. Review
              high-CPU processes.
            </Notice>
          )}
          {session && !paused && sustained("memory", 90) && (
            <Notice>
              Memory utilization has remained at or above 90% for at least 10
              seconds. Review high-memory processes.
            </Notice>
          )}
          <div className="splitWorkspace monitorReadings">
            <div className="workspaceColumn">
              <div className="monitorGrid">
                <section className="panel monitorMetric">
                  <div className="sectionBar">
                    <h2>
                      <Cpu />
                      CPU utilization
                    </h2>
                    <strong>{pct(reading.cpu)}</strong>
                  </div>
                  <History
                    points={points}
                    field="cpu"
                    title="CPU utilization"
                  />
                  <dl className="monitorStats">
                    <div>
                      <dt>Logical CPUs</dt>
                      <dd>{reading.logical ?? "Unavailable"}</dd>
                    </div>
                    <div>
                      <dt>Reported frequency</dt>
                      <dd>
                        {reading.mhz === null
                          ? "Unavailable"
                          : (reading.mhz / 1000).toFixed(2) + " GHz"}
                      </dd>
                    </div>
                    <div>
                      <dt>Visible processes</dt>
                      <dd>{reading.process_count}</dd>
                    </div>
                    <div>
                      <dt>OS uptime</dt>
                      <dd>{age(reading.uptime)}</dd>
                    </div>
                  </dl>
                </section>
                <section className="panel monitorMetric">
                  <div className="sectionBar">
                    <h2>
                      <MemoryStick />
                      Physical memory
                    </h2>
                    <strong>{pct(reading.memory?.percent ?? null)}</strong>
                  </div>
                  <History
                    points={points}
                    field="memory"
                    title="Memory utilization"
                  />
                  {reading.memory && (
                    <div className="monitorBar">
                      <span style={{ width: reading.memory.percent + "%" }} />
                    </div>
                  )}
                  <dl className="monitorStats">
                    <div>
                      <dt>Total RAM</dt>
                      <dd>{mem(reading.memory?.total ?? null)}</dd>
                    </div>
                    <div>
                      <dt>In use (total − available)</dt>
                      <dd>
                        {mem(
                          reading.memory
                            ? reading.memory.total - reading.memory.available
                            : null,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Available RAM</dt>
                      <dd>{mem(reading.memory?.available ?? null)}</dd>
                    </div>
                    <div>
                      <dt>Utilization</dt>
                      <dd>{pct(reading.memory?.percent ?? null)}</dd>
                    </div>
                  </dl>
                </section>
              </div>
              {reading.cores.length > 0 && (
                <section className="panel">
                  <h2>Logical processors</h2>
                  <div className="monitorCores">
                    {reading.cores.map((v, i) => (
                      <div key={i}>
                        <div className="monitorAxis">
                          <span>CPU {i}</span>
                          <strong>{pct(v)}</strong>
                        </div>
                        <div className="monitorBar">
                          <span style={{ width: v + "%" }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <section className="panel">
              <div className="sectionBar">
                <h2>
                  <Server />
                  Processes & services
                </h2>
                <span>
                  {reading.services.count === null
                    ? "Services unavailable"
                    : reading.services.count + " services visible"}
                </span>
              </div>
              <div
                className="portSwitch"
                role="group"
                aria-label="Monitoring view"
              >
                {(["Processes", "Services"] as const).map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => {
                      setTab(t);
                      setQuery("");
                      setLimit(30);
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="monitorFilter">
                <input
                  aria-label="Search monitoring results"
                  placeholder={
                    tab === "Processes"
                      ? "Search process name or PID"
                      : "Search service name or state"
                  }
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setLimit(30);
                  }}
                />
                {tab === "Processes" && (
                  <select
                    aria-label="Sort processes"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as typeof sort)}
                  >
                    <option value="cpu">CPU usage</option>
                    <option value="rss">Memory usage</option>
                    <option value="name">Name</option>
                  </select>
                )}
              </div>
              {tab === "Processes" ? (
                <>
                  <p>
                    {reading.denied} unreadable process entries
                    {reading.truncated ? " · Top 500 rows returned" : ""}
                  </p>
                  <details>
                    <summary>About readings</summary>
                    <p>
                      CPU is normalized to total system capacity; the first
                      sample may be unavailable. RAM is RSS, which can count
                      shared pages more than once.
                    </p>
                  </details>
                  <div className="monitorTable">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Process",
                            "PID",
                            "CPU",
                            "RAM",
                            "State",
                            "Uptime",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, limit).map((p) => (
                          <tr key={p.pid}>
                            <td>{p.name}</td>
                            <td>{p.pid}</td>
                            <td>{pct(p.cpu)}</td>
                            <td>{mem(p.rss)}</td>
                            <td>{p.state ?? "Unavailable"}</td>
                            <td>{age(p.uptime)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!rows.length && <p>No matching visible processes.</p>}
                </>
              ) : (
                <>
                  <p>
                    {reading.services.scope}
                    {reading.services.truncated
                      ? " · First 500 rows returned"
                      : ""}{" "}
                    · Refreshed by agent every 10 seconds.
                  </p>
                  <div className="monitorTable">
                    <table>
                      <thead>
                        <tr>
                          <th>Service</th>
                          <th>State</th>
                          <th>Startup</th>
                        </tr>
                      </thead>
                      <tbody>
                        {services.slice(0, limit).map((s, i) => (
                          <tr key={s.name + i}>
                            <td>{s.name}</td>
                            <td>{s.state}</td>
                            <td>{s.startup ?? "Unavailable"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!services.length && <p>No matching visible services.</p>}
                </>
              )}
              {(tab === "Processes" ? rows.length : services.length) >
                limit && (
                <button onClick={() => setLimit((n) => n + 50)}>
                  Show more
                </button>
              )}
              {item && <ReportActions item={item} />}
            </section>
          </div>
        </>
      )}
    </>
  );
}
