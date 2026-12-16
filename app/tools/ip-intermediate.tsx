"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { Download, MapPin, Search, Upload } from "lucide-react";
import {
  AppContext,
  Notice,
  Result,
  report,
  friendly,
  type Rows,
  type Report,
} from "../common";
import { lookup, useJob } from "./network-client";
import {
  normalizeIP,
  parseIPCSV,
  CSV_BYTES,
  BULK_LIMIT,
  csvOutput,
  LookupCache,
} from "../../lib/ip-intermediate";

type Intelligence = { rows: Rows; limited?: boolean };
const sessionCache = new LookupCache<Intelligence>();
async function intelligence(
  ip: string,
  signal: AbortSignal,
): Promise<Intelligence> {
  const cached = sessionCache.get(ip);
  if (cached)
    return {
      ...cached,
      rows: { ...cached.rows, Lookup: "Cached in this session" },
    };
  const data = await lookup("intel", ip, signal);
  if (
    !signal.aborted &&
    !data.limited &&
    !data.rows.Scope &&
    data.rows["Reverse DNS"] !== "Unavailable"
  )
    sessionCache.set(ip, { rows: { ...data.rows }, limited: data.limited });
  return data;
}
function IpMap({
  latitude,
  longitude,
}: {
  latitude: number;
  longitude: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false,
      instance: import("leaflet").Map | undefined;
    import("leaflet")
      .then((L) => {
        if (disposed || !ref.current) return;
        instance = L.map(ref.current, { scrollWheelZoom: false }).setView(
          [latitude, longitude],
          8,
        );
        const tiles = L.tileLayer(
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          },
        ).addTo(instance);
        tiles.on("tileerror", () => {
          if (!disposed)
            setError(
              "Some map tiles could not load. Coordinates remain available.",
            );
        });
        L.marker([latitude, longitude], {
          icon: L.divIcon({
            className: "cvMapMarker",
            html: "<span></span>",
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          }),
          alt: "Approximate IP location",
          title: "Approximate IP location",
        }).addTo(instance);
      })
      .catch(() => {
        if (!disposed)
          setError("Map unavailable. Coordinates remain available.");
      });
    return () => {
      disposed = true;
      instance?.remove();
    };
  }, [latitude, longitude]);
  return (
    <>
      <div
        ref={ref}
        className="ipMap"
        aria-label="Approximate IP location map"
      />
      <Notice>{error}</Notice>
    </>
  );
}
function LocationMap({ rows }: { rows: Rows }) {
  const [show, setShow] = useState(false);
  const lat = Number(rows.Latitude),
    lng = Number(rows.Longitude);
  if (
    !rows.Latitude ||
    !rows.Longitude ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    return null;
  return (
    <section className="panel">
      <div className="sectionBar">
        <h2>Location map</h2>
        <span className="caption">Approximate</span>
      </div>
      {show ? (
        <IpMap latitude={lat} longitude={lng} />
      ) : (
        <button type="button" onClick={() => setShow(true)}>
          <MapPin /> Show map
        </button>
      )}
      <p>Map tiles are loaded from OpenStreetMap when opened.</p>
    </section>
  );
}
const columns = [
  "IP address",
  "Status",
  "Country",
  "Region",
  "City",
  "Latitude",
  "Longitude",
  "ISP",
  "Time zone",
  "ASN number",
  "ASN owner",
  "Reverse DNS",
  "Source",
  "Lookup",
];
function saveCSV(rows: string[][]) {
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + csvOutput(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "cybervision-ip-intelligence.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
function BulkIP() {
  const { prefs, log } = useContext(AppContext);
  const file = useRef<HTMLInputElement>(null),
    active = useRef<AbortController | null>(null),
    selection = useRef(0);
  const [ips, setIps] = useState<string[]>([]),
    [filename, setFilename] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(0),
    [item, setItem] = useState<Report>();
  useEffect(
    () => () => {
      active.current?.abort();
      selection.current++;
    },
    [],
  );
  async function choose(f: File | undefined) {
    if (!f) return;
    const id = ++selection.current;
    setIps([]);
    setItem(undefined);
    setFilename("");
    setError("");
    setDone(0);
    try {
      if (f.size > CSV_BYTES) throw Error("CSV must be 64 KB or smaller.");
      const result = parseIPCSV(await f.text());
      if (id !== selection.current) return;
      setIps(result);
      setFilename(f.name);
    } catch (e) {
      if (id === selection.current) setError(friendly(e));
    }
  }
  async function run() {
    if (!ips.length || !prefs.external || active.current) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    setBusy(true);
    setError("");
    setDone(0);
    setItem(undefined);
    const rows: string[][] = [columns];
    let completed = 0;
    try {
      for (const ip of ips) {
        if (ctrl.signal.aborted) break;
        try {
          const data = await intelligence(ip, ctrl.signal);
          if (ctrl.signal.aborted) break;
          rows.push(
            columns.map((c) =>
              c === "Status"
                ? data.rows.Scope
                  ? "Private/reserved"
                  : data.limited
                    ? "Location unavailable"
                    : "Completed"
                : data.rows[c] || "Unavailable",
            ),
          );
        } catch (e) {
          if (ctrl.signal.aborted) break;
          rows.push(
            columns.map((c) =>
              c === "IP address"
                ? ip
                : c === "Status"
                  ? friendly(e)
                  : "Unavailable",
            ),
          );
        }
        completed++;
        setDone(completed);
      }
      if (completed > 0) {
        setItem(
          report(
            "ip",
            "Bulk IP intelligence",
            {
              Processed: completed + " / " + ips.length,
              Status: ctrl.signal.aborted
                ? "Cancelled — partial results"
                : "Finished",
            },
            rows,
          ),
        );
        log("Bulk IP lookup finished");
      }
      if (ctrl.signal.aborted)
        setError("Cancelled. Completed results are retained.");
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  return (
    <>
      <section className="panel">
        <h2>Bulk IP lookup</h2>
        <p>CSV · Up to {BULK_LIMIT} IPs · IPv4 or IPv6 · Duplicates removed</p>
        <div className="inline">
          <input
            ref={file}
            type="file"
            accept=".csv,text/csv,text/plain"
            hidden
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.currentTarget.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            <Upload /> Choose CSV
          </button>
          <button
            type="button"
            onClick={() => {
              const rows = [["IP address"], ["8.8.8.8"], ["1.1.1.1"]];
              saveCSV(rows);
            }}
          >
            <Download /> Sample CSV
          </button>
        </div>
        {filename && (
          <p>
            {filename} · {ips.length} unique IPs
          </p>
        )}
        <div className="inline">
          <button
            className="primary"
            type="button"
            disabled={!ips.length || busy || !prefs.external}
            onClick={() => void run()}
          >
            <Search /> {busy ? "Looking up…" : "Run bulk lookup"}
          </button>
          {busy && (
            <button type="button" onClick={() => active.current?.abort()}>
              Cancel
            </button>
          )}
        </div>
        {(busy || done > 0) && (
          <div className="ipProgress">
            <progress max={ips.length} value={done} />
            <span role="status">
              {done} / {ips.length}
            </span>
          </div>
        )}
        {!prefs.external && <p>Enable online lookups in Settings.</p>}
        <Notice>{error}</Notice>
      </section>
      {item && (
        <Result item={item}>
          <button type="button" onClick={() => saveCSV(item.table!)}>
            <Download /> Download CSV
          </button>
        </Result>
      )}
    </>
  );
}
export function IntermediateIP() {
  const { prefs, log } = useContext(AppContext);
  const [raw, setRaw] = useState(""),
    job = useJob();
  function run() {
    void job.run(async (signal) => {
      const ip = normalizeIP(raw);
      if (!ip) throw Error("Enter a valid IPv4 or IPv6 address.");
      const data = await intelligence(ip, signal);
      if (signal.aborted) return;
      if (data.limited)
        job.setError("Location provider unavailable. Try again later.");
      job.setItem(report("ip", data.rows["IP address"], data.rows));
      log("Intermediate IP lookup complete");
    });
  }
  return (
    <>
      <section className="panel ipLookupPanel">
        <h2>IP intelligence</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <div className="inline">
            <div className="grow">
              <input
                aria-label="IP intelligence address"
                placeholder="IPv4 or IPv6"
                value={raw}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setRaw(e.target.value);
                  job.reset();
                }}
              />
            </div>
            <button className="primary" disabled={job.busy || !prefs.external}>
              <Search />
              {job.busy ? "Looking up…" : "Look up"}
            </button>
          </div>
        </form>
        <p>
          {prefs.external
            ? "ASN owner · Reverse DNS · 15-minute session cache"
            : "Enable online lookups in Settings."}
        </p>
        <Notice>{job.error}</Notice>
      </section>
      {job.item && (
        <>
          <Result item={job.item} heading="Network intelligence" />
          <LocationMap key={job.item.id} rows={job.item.rows} />
        </>
      )}
      <BulkIP />
    </>
  );
}
