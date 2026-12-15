"use client";
import { useContext, useState, useEffect, useRef } from "react";
import { Pause, Play, Save, FileClock, Trash2 } from "lucide-react";
import {
  AppContext,
  RowList,
  Result,
  ImportBox,
  report,
  Notice,
  useTick,
  size,
  type Report,
  type Rows,
} from "../common";
import LocalMonitor from "./local-monitor";
import { snapshot, portReport, logs } from "../../lib/diagnostics";

export function PortImport() {
  const [item, setItem] = useState<Report>();
  const { log } = useContext(AppContext);
  return (
    <>
      <ImportBox
        label="Import port results"
        placeholder="PORT     STATE      SERVICE      VERSION"
        submit="Review results"
        onRead={(s) => {
          setItem(undefined);
          const result = portReport(s);
          setItem(report("ports", "Port inventory", result.rows, result.table));
          log("Port report reviewed");
        }}
      >
        <p>
          Paste text from an existing report or open a local file up to 2 MB.
          Supported formats include port tables, CSV and listening socket lists.
          Importing a report makes no network requests.
        </p>
      </ImportBox>
      {item && (
        <Result item={item}>
          <p>
            States and versions are from the imported report. A filtered result
            is inconclusive.
          </p>
        </Result>
      )}
    </>
  );
}
function SnapshotPanel({ system = false }: { system?: boolean }) {
  const { log } = useContext(AppContext);
  const [item, setItem] = useState<Report>();
  return (
    <>
      <ImportBox
        label={system ? "Device snapshot" : "Processes, services & memory"}
        submit="Analyze snapshot"
        placeholder="Paste a system report with its column headers"
        onRead={(s) => {
          setItem(undefined);
          const result = snapshot(s);
          setItem(
            report(
              system ? "system" : "processes",
              "Device snapshot",
              result.rows,
              result.table,
            ),
          );
          log("Device snapshot analyzed");
        }}
      >
        <p>
          Paste a report or open plain text up to 2 MB. The snapshot shows
          recorded values and cannot control apps on the device.
        </p>
        <details>
          <summary>Supported device reports</summary>
          <p>
            Windows supports <code>tasklist</code> and PowerShell{" "}
            <code>Get-Service</code> tables. Linux and Termux support{" "}
            <code>ps aux</code>, <code>top</code>, <code>free -h</code>,{" "}
            <code>df -h</code> and service lists. Android running-service text
            is also supported.
          </p>
          <p>
            Keep the column headings. For privacy, remove confidential fields
            first. Multiple process tables may list the same PID more than once.
          </p>
        </details>
      </ImportBox>
      {item && <Result item={item} />}
    </>
  );
}
type BrowserMemory = Performance & { memory?: { usedJSHeapSize: number } };
type BrowserInfo = Navigator & {
  deviceMemory?: number;
  connection?: {
    effectiveType?: string;
    type?: string;
    downlink?: number;
    rtt?: number;
  };
  userAgentData?: { platform: string };
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
};
function heap() {
  return (performance as BrowserMemory).memory?.usedJSHeapSize;
}
function elapsed(sec: number) {
  return (
    Math.floor(sec / 3600) +
    "h " +
    (Math.floor(sec / 60) % 60) +
    "m " +
    Math.floor(sec % 60) +
    "s"
  );
}
export function Processes() {
  const { prefs, save } = useContext(AppContext);
  const tick = useTick(prefs.refresh);
  const [rows, update] = useState<Rows>({});
  useEffect(() => {
    const bytes = heap();
    const timing = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    update({
      "Tab state": document.hidden ? "Background" : "Active",
      "Tab uptime": elapsed(performance.now() / 1000),
      "CPU threads exposed": navigator.hardwareConcurrency
        ? String(navigator.hardwareConcurrency)
        : "Unavailable",
      "JavaScript heap used": bytes ? size(bytes) : "Not shared by browser",
      "Page load": timing?.loadEventEnd
        ? Math.round(timing.loadEventEnd) + " ms"
        : "Unavailable",
      "Resource entries": String(
        performance.getEntriesByType("resource").length,
      ),
    });
  }, [tick]);
  return (
    <>
      <LocalMonitor />
      <section className="panel">
        <div className="sectionBar">
          <h2>This browser tab</h2>
          <span className="live">Live</span>
        </div>
        <RowList rows={rows} />
        <div className="actions">
          <button
            disabled={!Object.keys(rows).length}
            onClick={() => save(report("processes", "Tab activity", rows))}
          >
            <Save />
            Save report
          </button>
        </div>
      </section>
      <SnapshotPanel />
    </>
  );
}

type LocalPicker = Window & {
  showOpenFilePicker?: (opt: {
    multiple: boolean;
  }) => Promise<FileSystemFileHandle[]>;
};
export function Logs() {
  const { events, clearEvents, save, log } = useContext(AppContext);
  const [batch, setBatch] = useState<ReturnType<typeof logs>>(),
    [filter, setFilter] = useState("All");
  const [canWatch, allowWatch] = useState(false),
    [watch, setWatch] = useState<FileSystemFileHandle>(),
    [err, setErr] = useState("");
  const [limit, setLimit] = useState(50);
  useEffect(
    () => allowWatch(Boolean((window as LocalPicker).showOpenFilePicker)),
    [],
  );
  useEffect(() => {
    if (!watch) return;
    let alive = true,
      busy = false,
      last = "";
    async function check(handle: FileSystemFileHandle) {
      if (busy) return;
      busy = true;
      try {
        const f = await handle.getFile();
        const key = f.size + "-" + f.lastModified;
        if (last !== key && f.size) {
          const recent = await f.slice(Math.max(0, f.size - 2097152)).text();
          if (alive) {
            setBatch(logs(recent));
            last = key;
            setErr("");
          }
        }
      } catch {
        if (alive) {
          setErr("Unable to follow this file. Reopen a readable text log.");
          setWatch(undefined);
        }
      } finally {
        busy = false;
      }
    }
    const handle = watch;
    void check(handle);
    const interval = setInterval(() => check(handle), 2500);
    return () => {
      alive = false;
      clearInterval(interval);
    };
  }, [watch]);
  async function choose() {
    try {
      const files = await (window as LocalPicker).showOpenFilePicker!({
        multiple: false,
      });
      if (files[0]) {
        setBatch(undefined);
        setWatch(files[0]);
        setFilter("All");
        setErr("");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setErr("File watching is unavailable. Import a text log below.");
    }
  }
  const entries = batch ? batch.entries : events;
  const filtered = entries.filter(
    (e) => filter === "All" || e.level === filter,
  );
  const levels = ["Security", "Error", "Warning", "Info"];
  const counts =
    batch?.counts ||
    Object.fromEntries(
      levels.map((level) => [
        level,
        events.filter((e) => e.level === level).length,
      ]),
    );
  function saveTotals() {
    const rows = Object.fromEntries(
      Object.entries(counts).map(([k, n]) => [k, String(n)]),
    );
    save(
      report("logs", batch ? "Log summary" : "App event summary", {
        Entries: String(batch?.total ?? entries.length),
        ...rows,
      }),
    );
  }
  return (
    <>
      <section className="panel">
        <div className="sectionBar">
          <h2>
            {watch
              ? "Following local file"
              : batch
                ? "Imported events"
                : "Live app events"}
          </h2>
          {watch ? (
            <button onClick={() => setWatch(undefined)}>
              <Pause />
              Stop following
            </button>
          ) : batch ? (
            <button
              onClick={() => {
                setBatch(undefined);
                setFilter("All");
                setLimit(50);
              }}
            >
              Show app events
            </button>
          ) : (
            <button className="subtle" onClick={clearEvents}>
              <Trash2 />
              Clear
            </button>
          )}
        </div>
        <p>
          {watch ? "Reading the most recent 2 MB every 2.5 seconds. " : ""}
          {batch
            ? "Showing up to 1,000 recent lines. Security events include both allowed and denied actions."
            : "This stream shows activity from CYBERVISION in this tab."}
        </p>
        <div className="filters">
          {["All", ...levels].map((v) => (
            <button
              key={v}
              aria-pressed={filter === v}
              onClick={() => {
                setFilter(v);
                setLimit(50);
              }}
            >
              {v} {v === "All" ? (batch?.total ?? entries.length) : counts[v]}
            </button>
          ))}
        </div>
        <div className="logPane">
          {filtered.slice(0, limit).map((e, i) => (
            <div className="event" key={i}>
              <time>{e.time}</time>
              <strong data-level={e.level}>{e.level}</strong>
              <span>{e.text}</span>
            </div>
          ))}
          {!filtered.length && (
            <p>
              {batch && filter !== "All" && counts[filter]
                ? "No matching entries among the last 1,000 lines."
                : "No matching events."}
            </p>
          )}
          {filtered.length > limit && (
            <button onClick={() => setLimit((n) => n + 100)}>Show more</button>
          )}
        </div>
        <div className="actions">
          <button disabled={!entries.length} onClick={saveTotals}>
            <Save />
            Save summary
          </button>
          {canWatch && !watch && (
            <button onClick={choose}>
              <FileClock />
              Follow a file
            </button>
          )}
        </div>
        <p>
          Saved summaries contain counts only. Raw messages stay in this tab.
        </p>
        <Notice>{err}</Notice>
      </section>
      <ImportBox
        label="Analyze a log"
        placeholder="Paste Android logcat, system events or server logs"
        submit="Analyze log"
        onRead={(s) => {
          const data = logs(s);
          setWatch(undefined);
          setBatch(data);
          setFilter("All");
          setErr("");
          setLimit(50);
          log("Log analyzed");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      >
        <p>
          Paste text or choose a file up to 2 MB. Pattern matching highlights
          entries for review.
        </p>
      </ImportBox>
    </>
  );
}

type Sample = { latency?: number; fps?: number; memory?: number };
function Chart({
  name,
  unit,
  values,
}: {
  name: string;
  unit: string;
  values: (number | undefined)[];
}) {
  const numeric = values.filter((n): n is number => n !== undefined);
  const max = Math.max(1, ...numeric) * 1.16;
  const last = values.at(-1);
  const points = values.map((n, i) =>
    n === undefined
      ? null
      : [6 + ((i + 30 - values.length) * 288) / 29, 80 - (n / max) * 72],
  );
  const path = points
    .map((point, i) =>
      point ? (points[i - 1] ? "L" : "M") + point.join(" ") : "",
    )
    .join(" ");
  return (
    <div className="chart">
      <p>{name}</p>
      <strong>
        {last === undefined
          ? values.length
            ? "Unavailable"
            : "Measuring…"
          : last + " " + unit}
      </strong>
      <svg viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M0 18H300 M0 49H300 M0 80H300"
          stroke="var(--line)"
          strokeDasharray="4 3"
        />
        <path
          d={path}
          fill="none"
          stroke="var(--blue)"
          strokeWidth="2.6"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {points.map((p, i) =>
          p && (!points[i + 1] || !points[i - 1]) ? (
            <circle key={i} cx={p[0]} cy={p[1]} r="3.6" fill="var(--blue)" />
          ) : null,
        )}
      </svg>
    </div>
  );
}
export function System() {
  const { prefs, save, log } = useContext(AppContext);
  const [paused, pause] = useState(false),
    [samples, setSamples] = useState<Sample[]>([]),
    [rows, update] = useState<Rows>({});
  useEffect(() => {
    if (paused) return;
    let frame = 0,
      frames = 0,
      alive = true,
      lastTime = performance.now(),
      latency: number | undefined;
    const nav = navigator as BrowserInfo;
    let battery: { level: number; charging: boolean } | undefined,
      storage = "";
    nav
      .getBattery?.()
      .then((b) => {
        battery = b;
      })
      .catch(() => {});
    navigator.storage
      ?.estimate?.()
      .then((est) => {
        if (est.usage !== undefined && est.quota)
          storage = size(est.usage) + " used of " + size(est.quota) + " quota";
      })
      .catch(() => {});
    function device() {
      const ua = navigator.userAgent,
        osMatch = ua.match(
          /Androids+[d.]+|Windows NT [d.]+|iPhone OS [d_]+|Mac OS X [d_]+/,
        );
      const data: Rows = {
        "System time":
          new Date().toLocaleString() +
          " · " +
          Intl.DateTimeFormat().resolvedOptions().timeZone,
        Platform:
          osMatch?.[0] ||
          nav.userAgentData?.platform ||
          navigator.platform ||
          "Unknown",
        "Tab uptime": elapsed(performance.now() / 1000),
        "CPU threads exposed": navigator.hardwareConcurrency
          ? String(navigator.hardwareConcurrency)
          : "Unavailable",
        "Approximate device memory": nav.deviceMemory
          ? nav.deviceMemory + " GB (browser estimate)"
          : "Not shared",
        Screen:
          screen.width +
          " × " +
          screen.height +
          " · " +
          window.devicePixelRatio.toFixed(2) +
          "×",
        Network: navigator.onLine ? "Online" : "Offline",
      };
      if (nav.connection?.type) data["Connection type"] = nav.connection.type;
      if (nav.connection?.effectiveType)
        data["Estimated speed class"] = nav.connection.effectiveType;
      if (nav.connection?.downlink)
        data["Estimated downlink"] = nav.connection.downlink + " Mbps";
      if (battery)
        data.Battery =
          Math.round(battery.level * 100) +
          "%" +
          (battery.charging ? " · Charging" : "");
      if (storage) data["Site storage"] = storage;
      return data;
    }
    update(device());
    function loop() {
      frames++;
      frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    let ping: AbortController | undefined;
    async function measure() {
      if (ping || document.hidden) return;
      const controller = new AbortController();
      ping = controller;
      const t = setTimeout(() => controller.abort(), 4500);
      const start = performance.now();
      try {
        const response = await fetch("/api/ping", {
          cache: "no-store",
          signal: controller.signal,
        });
        latency =
          response.status === 204
            ? Math.round(performance.now() - start)
            : undefined;
      } catch {
        latency = undefined;
      } finally {
        clearTimeout(t);
        ping = undefined;
      }
    }
    void measure();
    function reset() {
      frames = 0;
      lastTime = performance.now();
    }
    document.addEventListener("visibilitychange", reset);
    const timer = setInterval(() => {
      if (!alive || document.hidden) return;
      const ms = performance.now() - lastTime,
        bytes = heap();
      const next = {
        latency,
        fps: ms > 250 ? Math.round((frames * 1000) / ms) : undefined,
        memory: bytes ? Math.round(bytes / 104857.6) / 10 : undefined,
      };
      reset();
      setSamples((old) => [...old.slice(-29), next]);
      update(device());
      void measure();
    }, prefs.refresh * 1000);
    return () => {
      alive = false;
      ping?.abort();
      cancelAnimationFrame(frame);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [paused, prefs.refresh]);
  function snapshotReport() {
    const sample = samples.at(-1);
    save(
      report("system", "Browser performance", {
        ...rows,
        "Site latency":
          sample?.latency === undefined
            ? "Unavailable"
            : sample.latency + " ms",
        "Frame rate":
          sample?.fps === undefined ? "Unavailable" : sample.fps + " fps",
        "JavaScript heap":
          sample?.memory === undefined ? "Unavailable" : sample.memory + " MB",
      }),
    );
  }
  return (
    <>
      <section className="panel">
        <div className="sectionBar">
          <h2>{paused ? "Monitoring paused" : "Live performance"}</h2>
          <button
            onClick={() => {
              pause(!paused);
              log(paused ? "Monitoring resumed" : "Monitoring paused");
            }}
          >
            {paused ? <Play /> : <Pause />}
            {paused ? "Resume" : "Pause"}
          </button>
        </div>
        <div className="charts">
          <Chart
            name="Site latency"
            unit="ms"
            values={samples.map((v) => v.latency)}
          />
          <Chart
            name="Frame rate"
            unit="fps"
            values={samples.map((v) => v.fps)}
          />
          <Chart
            name="JavaScript heap"
            unit="MB"
            values={samples.map((v) => v.memory)}
          />
        </div>
        <p>
          Last 30 readings · {prefs.refresh} sec interval. Memory data depends
          on your browser.
        </p>
      </section>
      <section className="panel">
        <h2>Device information</h2>
        <RowList rows={rows} />
        <div className="actions">
          <button
            className="primary"
            disabled={!samples.length}
            onClick={snapshotReport}
          >
            <Save />
            Save snapshot
          </button>
        </div>
      </section>
      <SnapshotPanel system />
    </>
  );
}
