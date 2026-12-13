"use client";
import { useState } from "react";
import {
  CheckCircle2,
  CircleHelp,
  CircleX,
  Radar,
  ShieldCheck,
  Square,
} from "lucide-react";
import { ReportActions, type Report } from "../common";
import {
  counts,
  latency,
  serviceName,
  type Reading,
} from "../../lib/local-ports";

export type Phase =
  "Ready" | "Example" | "Scanning" | "Complete" | "Stopped" | "Interrupted";
const stateLabel = {
  open: "Open",
  closed: "Closed",
  timeout: "Timed out",
  error: "Error",
};
const example: Reading[] = [
  { port: 22, service: "SSH", state: "open", ms: 0.41 },
  { port: 23, service: "Telnet", state: "timeout", ms: 2000 },
  { port: 80, service: "HTTP", state: "closed", ms: 0.16 },
  { port: 443, service: "HTTPS", state: "open", ms: 0.34 },
];

export default function PortResults({
  phase,
  readings,
  total,
  item,
  preview,
  stop,
}: {
  phase: Phase;
  readings: Reading[];
  total: number;
  item?: Report;
  preview: () => void;
  stop: () => void;
}) {
  const [filter, setFilter] = useState("All");
  const [limit, setLimit] = useState(24);
  const sample = phase === "Example",
    live = phase === "Scanning",
    idle = phase === "Ready";
  const rows = sample ? example : readings;
  const summary = counts(rows);
  const groups = [
    { label: "Open", key: "open", count: summary.open, icon: CheckCircle2 },
    { label: "Closed", key: "closed", count: summary.closed, icon: CircleX },
    {
      label: "Uncertain",
      key: "unknown",
      count: summary.timeout + summary.error,
      icon: CircleHelp,
    },
  ];
  const filtered = rows.filter(
    (r) =>
      filter === "All" ||
      r.state === filter ||
      (filter === "unknown" && (r.state === "error" || r.state === "timeout")),
  );
  return (
    <section className="panel portResults" aria-label="Scan results">
      <div className="portRow">
        <h2>
          <Radar size={21} />
          Scan results
        </h2>
        {sample ? (
          <button className="plain" onClick={preview}>
            Close example
          </button>
        ) : (
          <span className={"portPhase phase" + phase} role="status">
            {idle ? "Waiting" : phase}
          </span>
        )}
      </div>
      {sample && (
        <p className="portExample">Example data · No device was checked.</p>
      )}
      <div className="portMetrics">
        {groups.map((g) => (
          <button
            key={g.key}
            className={"portMetric p-" + g.key}
            disabled={!rows.length}
            aria-pressed={filter === g.key}
            onClick={() => {
              setFilter(filter === g.key ? "All" : g.key);
              setLimit(24);
            }}
          >
            <span>
              <g.icon size={16} />
              {g.label}
            </span>
            <b>{idle ? "—" : g.count}</b>
          </button>
        ))}
      </div>
      {idle ? (
        <div className="portEmpty">
          <div className="portRadar" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <h3>Ready for a local scan</h3>
          <p>
            Start a scan to see port states, likely services and response times
            here.
          </p>
          <button onClick={preview}>View sample results</button>
        </div>
      ) : (
        <>
          {!sample && (
            <div className="portProgress">
              <div className="portRow">
                <span>
                  {rows.length.toLocaleString()} of {total.toLocaleString()}{" "}
                  ports checked
                </span>
                {live ? (
                  <button className="plain danger" onClick={stop}>
                    <Square />
                    Stop scan
                  </button>
                ) : (
                  <strong>{Math.floor((rows.length * 100) / total)}%</strong>
                )}
              </div>
              <progress
                value={rows.length}
                max={total}
                aria-label="Port scan progress"
              />
            </div>
          )}
          {filter !== "All" && (
            <div className="portRow portClear">
              <span>
                Showing {filtered.length} of {rows.length}
              </span>
              <button className="plain" onClick={() => setFilter("All")}>
                Show all
              </button>
            </div>
          )}
          {filtered.length > 0 ? (
            <>
              <div
                className="tableBox portTable"
                tabIndex={0}
                role="region"
                aria-label="TCP results"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Port</th>
                      <th>Service</th>
                      <th>Status</th>
                      <th>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, limit).map((r) => (
                      <tr key={r.port}>
                        <td>{r.port}</td>
                        <td>{serviceName(r)}</td>
                        <td>
                          <span className={"portState p-" + r.state}>
                            {stateLabel[r.state]}
                          </span>
                        </td>
                        <td>{latency(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filtered.length > limit && (
                <button
                  className="plain"
                  onClick={() => setLimit((l) => l + 50)}
                >
                  Show more ({filtered.length - limit} left)
                </button>
              )}
            </>
          ) : (
            <p>
              {filter !== "All"
                ? "No ports match this filter."
                : live
                  ? "Waiting for the first result…"
                  : "No port checks were completed."}
            </p>
          )}
          {rows.length > 0 && !live && (
            <>
              <p className="portHelp">
                Service names are hints based on port numbers. Timeouts and
                errors are inconclusive.
              </p>
              <div className="portTip">
                <ShieldCheck size={21} />
                <div>
                  <strong>Security recommendations</strong>
                  <p>
                    {summary.open
                      ? "Confirm that you recognize each open service. A local connection alone cannot show whether other devices can reach it."
                      : "If an expected service is missing, check that it is running and listening on IPv4 loopback."}
                  </p>
                </div>
              </div>
            </>
          )}
          {!sample && item && <ReportActions item={item} />}
        </>
      )}
    </section>
  );
}
