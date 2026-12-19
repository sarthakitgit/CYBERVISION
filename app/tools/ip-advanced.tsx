"use client";
import { useContext, useEffect, useState } from "react";
import {
  Search,
  Calculator,
  MapPin,
  Code,
  Clipboard,
  ShieldCheck,
} from "lucide-react";
import {
  AppContext,
  Notice,
  Result,
  RowList,
  report,
  friendly,
  type Rows,
} from "../common";
import { lookup, useJob } from "./network-client";
import { normalizeIP } from "../../lib/ip-intermediate";
import {
  calculateCIDR,
  countryObservation,
  countryChange,
  type CountryObservation,
} from "../../lib/ip-advanced";

function Reputation() {
  const { prefs, log } = useContext(AppContext);
  const [raw, change] = useState(""),
    job = useJob();
  function run() {
    void job.run(async (signal) => {
      const ip = normalizeIP(raw);
      if (!ip) throw Error("Enter a valid IPv4 or IPv6 address.");
      const data = await lookup("advanced", ip, signal);
      if (signal.aborted) return;
      const rows = data.rows;
      if (data.limited) job.setError("Location provider did not return data.");
      job.setItem(report("ip", rows["IP address"], rows));
      log("Advanced IP lookup complete");
    });
  }
  return (
    <>
      <section className="panel ipLookupPanel">
        <h2>
          <ShieldCheck /> IP reputation
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <div className="inline">
            <div className="grow">
              <input
                aria-label="Advanced IP address"
                value={raw}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                placeholder="IPv4 or IPv6 address"
                onChange={(e) => {
                  change(e.target.value);
                  job.reset();
                }}
              />
            </div>
            <button className="primary" disabled={job.busy || !prefs.external}>
              <Search />
              {job.busy ? "Looking up…" : "Analyze IP"}
            </button>
          </div>
        </form>
        <p>
          {prefs.external
            ? "VPN · Proxy · Tor · Hosting · Reported abuse"
            : "Enable online lookups in Settings."}
        </p>
        <Notice>{job.error}</Notice>
      </section>
      {job.item && (
        <Result item={job.item} heading="Reputation & network">
          {!job.item.rows.Scope && (
            <div className="ipSignalSummary">
              <div>
                <span className="caption">Risk signal score</span>
                <strong>{job.item.rows["Risk signal score"]}</strong>
              </div>
              <div>
                <span className="caption">Signal coverage</span>
                <strong>{job.item.rows["Signal coverage"]}</strong>
              </div>
            </div>
          )}
          {!job.item.rows.Scope &&
            job.item.rows["Signal coverage"] !== "5 / 5" && (
              <p className="caption">
                Full privacy and abuse signals require a configured IPLocate
                key. Missing signals are not negative results.
              </p>
            )}
          {!job.item.rows.Scope && (
            <details>
              <summary>Score method</summary>
              <p className="caption">
                Reported abuse +70, Tor +15, proxy +10, VPN +5. Hosting is
                context only. Score requires all four signals; it is not a
                probability of abuse or proof of wrongdoing.
              </p>
            </details>
          )}
        </Result>
      )}
    </>
  );
}
function CIDR() {
  const [value, change] = useState(""),
    [rows, setRows] = useState<Rows>(),
    [error, setError] = useState("");
  function run() {
    try {
      setRows(calculateCIDR(value));
      setError("");
    } catch (e) {
      setRows(undefined);
      setError(friendly(e));
    }
  }
  return (
    <section className="panel">
      <h2>
        <Calculator /> CIDR calculator
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="inline">
          <div className="grow">
            <input
              aria-label="CIDR range"
              value={value}
              placeholder="192.168.1.0/24"
              maxLength={70}
              onChange={(e) => {
                change(e.target.value);
                setRows(undefined);
                setError("");
              }}
            />
          </div>
          <button className="primary">Calculate</button>
        </div>
      </form>
      <p>IPv4 &amp; IPv6 · Offline calculation</p>
      <Notice>{error}</Notice>
      {rows && <RowList rows={rows} />}
    </section>
  );
}
const STORE = "cybervision-country-baseline-v1";
function LocationAlert() {
  const { prefs } = useContext(AppContext);
  const [baseline, setBaseline] = useState<CountryObservation | null>(null),
    [current, setCurrent] = useState<CountryObservation | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const job = useJob();
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const row = JSON.parse(raw);
        setBaseline(countryObservation(row.code, row.country, row.date));
      }
    } catch {}
  }, []);
  function check() {
    setError("");
    setMessage("");
    setCurrent(null);
    setBusy(true);
    void job.run(async (signal) => {
      try {
        const data = await lookup("country-check", "", signal);
        if (signal.aborted) return;
        const country = countryObservation(
          data.rows["Country code"],
          data.rows.Country,
        );
        if (!country)
          throw Error("Country data is unavailable. Baseline unchanged.");
        setCurrent(country);
      } catch (e) {
        if (!signal.aborted) setError(friendly(e));
      } finally {
        setBusy(false);
      }
    });
  }
  function remember() {
    if (!current) return;
    try {
      localStorage.setItem(STORE, JSON.stringify(current));
      setBaseline(current);
      setMessage("Country baseline saved on this browser.");
      setError("");
    } catch {
      setError("This browser did not allow local storage.");
    }
  }
  function clear() {
    try {
      localStorage.removeItem(STORE);
      setBaseline(null);
      setCurrent(null);
      setMessage("Country baseline cleared.");
      setError("");
    } catch {
      setError("Could not clear the saved country.");
    }
  }
  const state = current ? countryChange(baseline, current) : null;
  return (
    <section className="panel">
      <h2>
        <MapPin /> Location-change alert
      </h2>
      <p>
        Check your connection against a country saved on this browser. No
        account login monitoring.
      </p>
      <RowList
        rows={{
          "Saved country": baseline
            ? baseline.country + " (" + baseline.code + ")"
            : "Not set",
          "Current country": current
            ? current.country + " (" + current.code + ")"
            : "Not checked",
        }}
      />
      {state === "changed" && (
        <Notice>
          New country detected: {current?.country}. VPNs and travel can change
          IP location.
        </Notice>
      )}
      {state === "same" && (
        <p role="status">Country matches your saved baseline.</p>
      )}
      <div className="inline">
        <button
          type="button"
          className="primary"
          disabled={busy || job.busy || !prefs.external}
          onClick={check}
        >
          {busy && job.busy ? "Checking…" : "Check my country"}
        </button>
        {current && state !== "same" && (
          <button type="button" onClick={remember}>
            {baseline ? "Accept new country" : "Remember country"}
          </button>
        )}
        {baseline && (
          <button type="button" onClick={clear}>
            Clear baseline
          </button>
        )}
      </div>
      <p className="caption">
        Only country and date are saved locally after your approval.
      </p>
      <Notice>{job.error || error}</Notice>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
function DeveloperAPI() {
  const { prefs } = useContext(AppContext);
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState(""),
    [error, setError] = useState("");
  const example =
    'curl -X POST https://cybervision-sepia.vercel.app/api/ip-intelligence -H "Content-Type: application/json" -H "X-Cybervision: 1" -d \'{"host":"8.8.8.8"}\'';
  async function testAPI() {
    if (busy) return;
    setBusy(true);
    setResult("");
    setError("");
    try {
      const res = await fetch("/api/ip-intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Cybervision": "1" },
        body: JSON.stringify({ host: "8.8.8.8" }),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await res.json()) as { error?: string; rows?: Rows };
      if (!res.ok) throw Error(data.error || "API request failed.");
      setResult(
        JSON.stringify(
          {
            status: res.status,
            remaining: res.headers.get("ratelimit-remaining"),
            rows: data.rows,
          },
          null,
          2,
        ),
      );
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>
        <Code /> Developer API
      </h2>
      <p>
        <code>POST /api/ip-intelligence</code>
      </p>
      <p>
        8 requests/minute per client · 60/minute per server instance.
        Best-effort limits reset on cold starts.
      </p>
      <div className="inline">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(example).then(
              () => setError(""),
              () => setError("Clipboard unavailable. Copy the example below."),
            );
          }}
        >
          <Clipboard /> Copy cURL
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || !prefs.external}
          onClick={() => void testAPI()}
        >
          {busy ? "Testing…" : "Test API"}
        </button>
      </div>
      <details>
        <summary>Request example</summary>
        <pre className="ipCode">{example}</pre>
      </details>
      {result && (
        <pre className="ipCode" aria-label="API response">
          {result}
        </pre>
      )}
      <Notice>{error}</Notice>
    </section>
  );
}
export function AdvancedIP() {
  return (
    <>
      <Reputation />
      <CIDR />
      <LocationAlert />
      <DeveloperAPI />
    </>
  );
}
