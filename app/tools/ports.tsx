"use client";
import { useContext, useEffect, useRef, useState } from "react";
import {
  FileInput,
  History,
  List,
  LockKeyhole,
  Monitor,
  Plug,
  Radar,
  ScanLine,
  SlidersHorizontal,
  Square,
  Unplug,
} from "lucide-react";
import { AppContext, friendly, Notice, report, type Report } from "../common";
import {
  AgentBusy,
  counts,
  parsePorts,
  portTable,
  runScan,
  stopScan,
  timeouts,
  type Reading,
} from "../../lib/local-ports";
import { PortImport } from "./monitor";
import PortSetup from "./port-setup";
import PortResults, { type Phase } from "./port-results";
import { Listeners, PortChanges } from "./port-intelligence";

const presets = [
  ["Common", "22, 80, 443, 3000, 8080"],
  ["Web", "80, 443, 8000-8003, 8080"],
  ["1–1024", "1-1024"],
];
type Session = { code: string; expires: number };
type Active = {
  id: string;
  code: string;
  controller: AbortController;
  stopped: boolean;
};
function cancel(job: Active) {
  if (job.stopped) return;
  job.stopped = true;
  job.controller.abort();
  void stopScan(job.id, job.code);
}

export default function Ports() {
  const { log, notify } = useContext(AppContext);
  const [mode, setMode] = useState<"local" | "import" | "listeners" | "changes">("local");
  const [ports, setPorts] = useState(presets[0][1]);
  const [timeout, setTimeoutMs] = useState(2000);
  const [authorized, authorize] = useState(false);
  const [session, setSession] = useState<Session>();
  const [setup, setSetup] = useState<"pair" | "start" | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [total, setTotal] = useState(0);
  const [phase, setPhase] = useState<Phase>("Ready");
  const [item, setItem] = useState<Report>();
  const [error, setError] = useState("");
  const active = useRef<Active | null>(null);
  const resultBox = useRef<HTMLDivElement>(null);
  const live = phase === "Scanning";
  let count = 0,
    validation = "";
  try {
    count = parsePorts(ports).length;
  } catch (e) {
    validation = friendly(e);
  }
  useEffect(() => {
    function cleanup() {
      if (active.current) cancel(active.current);
      active.current = null;
    }
    const pageHidden = () => {
      cleanup();
      setSession(undefined);
      setSetup(null);
      authorize(false);
      setPhase((p) => (p === "Scanning" ? "Stopped" : p));
    };
    window.addEventListener("pagehide", pageHidden);
    return () => {
      window.removeEventListener("pagehide", pageHidden);
      cleanup();
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(
      () => {
        setSession(undefined);
        authorize(false);
        notify("Agent session expired. Restart the agent for a new code.");
      },
      Math.max(0, session.expires - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [session, notify]);
  function reveal() {
    if (window.matchMedia("(max-width: 900px)").matches)
      requestAnimationFrame(() =>
        resultBox.current?.scrollIntoView({ block: "start" }),
      );
  }
  function reset() {
    setItem(undefined);
    setReadings([]);
    setPhase("Ready");
    setError("");
  }
  function changePorts(value: string) {
    reset();
    setPorts(value);
    authorize(false);
  }
  async function start(pair: Session) {
    if (active.current || !authorized || validation) return;
    if (Date.now() >= pair.expires) {
      setSession(undefined);
      setSetup("start");
      return;
    }
    const job: Active = {
      id: crypto.randomUUID(),
      code: pair.code,
      controller: new AbortController(),
      stopped: false,
    };
    active.current = job;
    const rows: Reading[] = [];
    reset();
    setTotal(count);
    setPhase("Scanning");
    reveal();
    let outcome: Phase = "Complete";
    try {
      await runScan(
        { id: job.id, ports, timeout, authorized },
        pair.code,
        job.controller,
        (row) => {
          if (active.current !== job || job.stopped) return;
          rows.push(row);
          setReadings(rows.slice());
        },
      );
    } catch (e) {
      outcome = job.stopped ? "Stopped" : "Interrupted";
      if (active.current === job && !job.stopped) {
        setError(friendly(e));
        if (!(e instanceof AgentBusy)) setSession(undefined);
      }
    }
    if (active.current !== job) return;
    active.current = null;
    if (job.stopped) outcome = "Stopped";
    setPhase(outcome);
    authorize(false);
    if (rows.length) {
      const stats = counts(rows);
      setItem(
        report(
          "ports",
          "Local TCP scan · 127.0.0.1",
          {
            Status: outcome,
            Target: "127.0.0.1 (IPv4 loopback)",
            Ports: ports,
            Timeout: timeout + " ms",
            Checked: rows.length + " of " + count,
            Open: String(stats.open),
            Closed: String(stats.closed),
            "Timed out": String(stats.timeout),
            Errors: String(stats.error),
          },
          portTable(rows),
        ),
      );
    }
    log(
      "Local TCP scan · " + outcome + " · " + rows.length + " ports checked",
      outcome === "Interrupted" ? "Warning" : "Info",
    );
  }
  function stop() {
    if (active.current) cancel(active.current);
  }
  return (
    <>
      <div className="portRow portToolbar">
        <div className="portSwitch" role="group" aria-label="Port Scanner mode">
          <button
            aria-pressed={mode === "local"}
            onClick={() => setMode("local")}
          >
            <Radar />
            Scan
          </button>
          <button aria-pressed={mode==="listeners"} disabled={live} onClick={()=>setMode("listeners")}><List/>Listeners</button>
          <button aria-pressed={mode==="changes"} disabled={live} onClick={()=>setMode("changes")}><History/>Changes</button>
          <button
            aria-pressed={mode === "import"}
            disabled={live}
            onClick={() => setMode("import")}
          >
            <FileInput />
            Import
          </button>
        </div>
        {(mode === "local" || mode === "listeners") && (
          <div className="portAgent">
            <span className={session ? "paired" : ""}>
              <i />
              {session ? "Agent paired" : "Not paired"}
            </span>
            <button
              disabled={live}
              onClick={() => {
                if (session) {
                  setSession(undefined);
                  authorize(false);
                  notify(
                    "Disconnected. Use Ctrl+C to stop the agent in your terminal.",
                  );
                } else setSetup("pair");
              }}
            >
              {session ? (
                <>
                  <Unplug />
                  Disconnect
                </>
              ) : (
                <>
                  <Plug />
                  Connect agent
                </>
              )}
            </button>
          </div>
        )}
      </div>
      {mode==="listeners"&&<Listeners session={session} connect={()=>setSetup("pair")}/>}
      {mode==="changes"&&<PortChanges current={item}/>}
      <div hidden={mode !== "import"}>
        <PortImport />
      </div>
      <div hidden={mode !== "local"}>
        <div className="portGrid">
          <section className="panel portConfig">
            <div className="portRow">
              <h2>
                <SlidersHorizontal size={20} />
                Scan settings
              </h2>
              <span className="portProtocol">TCP Connect</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!authorized || live || validation) return;
                if (session) void start(session);
              }}
            >
              <fieldset disabled={live}>
                <div className="portHost">
                  Target IP
                  <div className="portTarget">
                    <Monitor size={18} />
                    <span>127.0.0.1</span>
                    <small>This device</small>
                    <LockKeyhole size={15} />
                  </div>
                </div>
                <div className="portRange">
                  <div className="portRow">
                    <label htmlFor="tcp-ports">Port range</label>
                    {!validation && (
                      <small>
                        {count.toLocaleString()}{" "}
                        {count === 1 ? "port" : "ports"}
                      </small>
                    )}
                  </div>
                  <input
                    id="tcp-ports"
                    value={ports}
                    maxLength={256}
                    onChange={(e) => changePorts(e.target.value)}
                    autoComplete="off"
                    placeholder="443, 8000-8005"
                    spellCheck={false}
                    aria-invalid={!!validation}
                    aria-describedby={
                      validation ? "port-validation" : undefined
                    }
                  />
                  {validation && <p id="port-validation">{validation}</p>}
                  <div className="filters">
                    {presets.map(([name, spec]) => (
                      <button
                        type="button"
                        key={name}
                        aria-pressed={ports === spec}
                        onClick={() => changePorts(spec)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
                <label>
                  Connection timeout
                  <select
                    value={timeout}
                    onChange={(e) => {
                      reset();
                      setTimeoutMs(Number(e.target.value));
                      authorize(false);
                    }}
                  >
                    {timeouts.map((t) => (
                      <option key={t} value={t}>
                        {t.toLocaleString()} ms
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    required
                    checked={authorized}
                    onChange={(e) => authorize(e.target.checked)}
                  />
                  I’m authorized to scan this device.
                </label>
              </fieldset>
              {live ? (
                <button
                  className="portStart danger"
                  type="button"
                  onClick={stop}
                >
                  <Square />
                  Stop scan
                </button>
              ) : (
                <button
                  type="submit"
                  className="primary portStart"
                  disabled={!session || !authorized || !!validation}
                >
                  <ScanLine />
                  Start scan
                </button>
              )}
              {!session && (
                <div className="portNote">
                  Pair the agent before scanning.{" "}
                  <button
                    type="button"
                    className="plain"
                    onClick={() => setSetup("pair")}
                  >
                    How to connect
                  </button>
                </div>
              )}
            </form>
          </section>
          <div ref={resultBox} className="portOutput">
            <Notice>{error}</Notice>
            <PortResults
              key={
                phase === "Example"
                  ? "example"
                  : phase === "Ready"
                    ? "ready"
                    : active.current?.id || item?.id || "scan"
              }
              phase={phase}
              readings={readings}
              total={total}
              item={item}
              stop={stop}
              preview={() => {
                if (phase === "Example") reset();
                else {
                  setPhase("Example");
                  reveal();
                }
              }}
            />
          </div>
        </div>
      </div>
      {setup && (
        <PortSetup
          close={() => setSetup(null)}
          scanAfter={setup === "start"}
          ports={validation ? "" : ports.replace(/\s/g, "")}
          timeout={timeout}
          toImport={() => {
            setSetup(null);
            setMode("import");
          }}
          onPair={(code, seconds) => {
            const pair = { code, expires: Date.now() + seconds * 1000 };
            setSession(pair);
            setSetup(null);
            setError("");
            if (setup === "start") void start(pair);
            else notify("Local agent connected");
          }}
        />
      )}
    </>
  );
}
