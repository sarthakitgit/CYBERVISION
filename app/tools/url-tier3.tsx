"use client";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppContext, Notice, DataTable, type Report } from "../common";
import { allURLHistory } from "./url-tier2";
import { riskSeries, type RiskPoint } from "../../lib/url-tier3";
import { parseLink } from "../../lib/links";

type Visual = {
  status?: string;
  date?: string;
  final?: string;
  image?: string;
  hash?: string;
  matches?: string[];
  foreign?: string[];
  coverage?: number;
  error?: string;
};
function RiskTrend() {
  const [items, setItems] = useState<Report[]>([]),
    [domain, setDomain] = useState(""),
    [error, setError] = useState("");
  const { prefs } = useContext(AppContext);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    void allURLHistory()
      .then(setItems)
      .catch(() => setError("Local history unavailable."));
  }, []);
  const domains = useMemo(
    () => [...new Set(items.map((i) => i.rows.Domain).filter(Boolean))].sort(),
    [items],
  );
  const selected = domain || domains[0] || "";
  const points = useMemo(() => riskSeries(items, selected), [items, selected]);
  useEffect(() => {
    if (!points.length || !canvas.current) return;
    let canceled = false;
    let destroy: (() => void) | undefined;
    void import("chart.js/auto")
      .then(({ default: Chart }) => {
        if (canceled || !canvas.current) return;
        const chart = new Chart(canvas.current, {
          type: "line",
          data: {
            labels: points.map((p) => new Date(p.date).toLocaleString()),
            datasets: [
              {
                label: "Heuristic score",
                data: points.map((p) => p.score),
                borderColor: "#4169e1",
                backgroundColor: "#4169e1",
                pointBackgroundColor: points.map((p) =>
                  p.coverage === 3 ? "#4169e1" : "#d38d22",
                ),
                pointRadius: 4,
                tension: 0.12,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              y: {
                min: 0,
                max: 100,
                ticks: { color: prefs.dark ? "#c8d7ee" : "#516078" },
              },
              x: {
                ticks: {
                  color: prefs.dark ? "#c8d7ee" : "#516078",
                  maxTicksLimit: 6,
                },
              },
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  afterLabel: (ctx) =>
                    "Provider coverage: " +
                    (points[ctx.dataIndex].coverage ?? "unknown") +
                    "/3",
                },
              },
            },
          },
        });
        destroy = () => chart.destroy();
      })
      .catch(() => {
        if (!canceled)
          setError("Chart unavailable. The data table is still below.");
      });
    return () => {
      canceled = true;
      destroy?.();
    };
  }, [points, prefs.dark]);
  return (
    <section className="panel">
      <h2>Risk history</h2>
      <p>
        Actual saved scans on this browser. Amber points have incomplete
        provider coverage.
      </p>
      <Notice>{error}</Notice>
      {domains.length ? (
        <>
          <label>
            Domain
            <select
              aria-label="Risk history domain"
              value={selected}
              onChange={(e) => setDomain(e.target.value)}
            >
              {domains.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          {points.length > 0 ? (
            <>
              <div className="urlTrendChart">
                <canvas
                  ref={canvas}
                  role="img"
                  aria-label={"Risk score history for " + selected}
                />
              </div>
              {points.length < 2 && (
                <p>Save another scan to compare changes over time.</p>
              )}
              <DataTable
                data={[
                  ["Date", "Score", "Coverage", "Assessment"],
                  ...points.map((p: RiskPoint) => [
                    new Date(p.date).toLocaleString(),
                    String(p.score),
                    p.coverage === null ? "Unknown" : p.coverage + "/3",
                    p.status,
                  ]),
                ]}
              />
            </>
          ) : (
            <p>No recorded risk scores.</p>
          )}
        </>
      ) : (
        <p>Enable Remember scans and analyze a URL to build a risk history.</p>
      )}
    </section>
  );
}
export function URLAdvanced() {
  const { prefs } = useContext(AppContext);
  const [raw, setRaw] = useState(""),
    [mode, setMode] = useState<"screenshot" | "favicon">("screenshot"),
    [result, setResult] = useState<Visual>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const last = useRef<AbortController | null>(null);
  useEffect(() => () => last.current?.abort(), []);
  function reset() {
    last.current?.abort();
    setBusy(false);
    setResult(undefined);
    setError("");
  }
  async function run() {
    reset();
    const ctl = new AbortController();
    last.current = ctl;
    setBusy(true);
    try {
      const { url } = parseLink(raw);
      if (url.username || url.password)
        throw Error("Do not submit URLs with embedded credentials.");
      if (mode === "screenshot" && (url.search || url.hash))
        throw Error(
          "Remove query parameters and fragments before searching public screenshots.",
        );
      const response = await fetch("/api/url-visual", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Cybervision": "1" },
        body: JSON.stringify({
          url: mode === "favicon" ? url.origin : url.href,
          mode,
        }),
        signal: ctl.signal,
        cache: "no-store",
      });
      const data = (await response.json()) as Visual;
      if (!response.ok)
        throw Error(data.error || "Visual intelligence unavailable.");
      if (!ctl.signal.aborted) setResult(data);
    } catch (e) {
      if (!ctl.signal.aborted)
        setError(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      if (last.current === ctl) setBusy(false);
    }
  }
  return (
    <div className="urlAdvanced">
      <section className="panel">
        <h2>Visual intelligence</h2>
        <div className="ipTabs" aria-label="Visual intelligence mode">
          <button
            aria-pressed={mode === "screenshot"}
            className={mode === "screenshot" ? "primary" : ""}
            onClick={() => {
              reset();
              setMode("screenshot");
            }}
          >
            Screenshot
          </button>
          <button
            aria-pressed={mode === "favicon"}
            className={mode === "favicon" ? "primary" : ""}
            onClick={() => {
              reset();
              setMode("favicon");
            }}
          >
            Favicon
          </button>
        </div>
        <p>
          {mode === "screenshot"
            ? "Find a previously captured public screenshot from urlscan.io. No destination page is opened and no new scan is submitted."
            : "Compare the public /favicon.ico SHA-256 against up to four official brand references. Exact bytes only; no match is not proof of safety."}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && prefs.external) void run();
          }}
        >
          <label>
            Website address
            <input
              aria-label="Visual intelligence URL"
              inputMode="url"
              maxLength={4096}
              placeholder="https://example.com"
              value={raw}
              onChange={(e) => {
                reset();
                setRaw(e.target.value);
              }}
            />
          </label>
          <div className="actions">
            <button className="primary" disabled={busy || !prefs.external}>
              {busy
                ? "Looking up…"
                : mode === "screenshot"
                  ? "Find public screenshot"
                  : "Compare favicon"}
            </button>
            {busy && (
              <button type="button" onClick={reset}>
                Cancel
              </button>
            )}
          </div>
        </form>
        {!prefs.external && <p>Online lookups are off in Settings.</p>}
        <Notice>{error}</Notice>
        {result && (
          <div className="urlVisualResult" role="status">
            <strong>{result.status}</strong>
            {result.date && (
              <p>
                Captured {new Date(result.date).toLocaleString()} · historical,
                may differ today
              </p>
            )}
            {result.final && (
              <p className="urlBreak">Recorded destination: {result.final}</p>
            )}
            {result.image &&
              /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(result.image) && (
                <img
                  className="urlSnapshot"
                  src={result.image}
                  alt="Historical public website capture"
                  loading="lazy"
                />
              )}
            {typeof result.coverage === "number" && (
              <p>{result.coverage}/4 reference icons available</p>
            )}
            {result.hash && (
              <p className="urlBreak">
                SHA-256: <code>{result.hash}</code>
              </p>
            )}
            {!!result.matches?.length && (
              <p>Matching icons: {result.matches.join(", ")}</p>
            )}
            {!!result.foreign?.length && (
              <p>
                Foreign hostname matches: {result.foreign.join(", ")}. This is a
                clue, not a malicious verdict.
              </p>
            )}
          </div>
        )}
      </section>
      <RiskTrend />
    </div>
  );
}
