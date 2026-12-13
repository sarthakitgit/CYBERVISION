"use client";
import { useState, useEffect, useContext, useRef } from "react";
import { LocateFixed, Search, Upload } from "lucide-react";
import {
  AppContext,
  Result,
  report,
  Notice,
  type Report,
  type Rows,
  friendly,
} from "../common";
import { parseLink, publicDomain, cleanUrl, harRecord } from "../../lib/links";

type RecordEntry = {
  original: string;
  final: string;
  status: string;
  ip: string;
  time: string;
};
type Lookup = {
  rows: Rows;
  limited?: boolean;
  addresses: string[];
  records: RecordEntry[] | null;
};
async function lookup(
  mode: string,
  host: string,
  signal: AbortSignal,
): Promise<Lookup> {
  const res = await fetch("/api/network", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Cybervision": "1" },
    body: JSON.stringify({ mode, host }),
    signal,
    cache: "no-store",
  });
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("The lookup service is unavailable. Try again later.");
  const data = (await res.json()) as Lookup & { error?: string };
  if (!res.ok) throw Error(data.error || "Lookup unavailable.");
  return data;
}
function useJob() {
  const last = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [item, setItem] = useState<Report>();
  useEffect(() => () => last.current?.abort(), []);
  function reset() {
    last.current?.abort();
    setBusy(false);
    setItem(undefined);
    setError("");
  }
  async function run(fn: (signal: AbortSignal) => Promise<void>) {
    reset();
    const job = new AbortController();
    last.current = job;
    setBusy(true);
    const t = setTimeout(() => {
      if (last.current === job) {
        job.abort();
        setError("Connection timed out. Try again later.");
        setBusy(false);
      }
    }, 16000);
    try {
      await fn(job.signal);
    } catch (e) {
      if (!job.signal.aborted) setError(friendly(e));
    } finally {
      clearTimeout(t);
      if (last.current === job) setBusy(false);
    }
  }
  return { busy, error, setError, item, setItem, run, reset };
}
async function browserGeo(
  address: string,
  signal: AbortSignal,
): Promise<Lookup> {
  try {
    const url =
      "https://ipapi.co/" +
      (address ? encodeURIComponent(address) + "/" : "") +
      "json/";
    const res = await fetch(url, {
      referrerPolicy: "no-referrer",
      signal,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    const value = (await res.json()) as Record<string, string>;
    if (
      !res.ok ||
      value.error ||
      !value.ip ||
      (!value.asn && !value.country_code)
    )
      throw Error("No IP result");
    const rows: Rows = {
      "IP address": value.ip,
      "IP version": value.version || (value.ip.includes(":") ? "IPv6" : "IPv4"),
      "Approximate location": [value.city, value.region, value.country_code]
        .filter(Boolean)
        .join(", "),
      ASN: [value.asn, value.org].filter(Boolean).join(" — "),
      "Network organization": value.org || "Unavailable",
      "Time zone": value.timezone || "Unavailable",
      Source: "ipapi.co",
    };
    return { rows, addresses: [], records: null };
  } catch {
    if (signal.aborted) throw Error("Cancelled");
    const res = await fetch("https://ipwho.is/" + encodeURIComponent(address), {
      referrerPolicy: "no-referrer",
      signal,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    if (!res.ok) throw Error("IP lookup unavailable.");
    const data = (await res.json()) as {
      success: boolean;
      ip?: string;
      type?: string;
      city?: string;
      region?: string;
      country_code?: string;
      connection?: { asn?: number; org?: string; isp?: string };
      timezone?: { id?: string };
    };
    if (!data.success || !data.ip) throw Error("No location response.");
    return {
      rows: {
        "IP address": String(data.ip),
        "IP version": String(data.type || ""),
        "Approximate location": [data.city, data.region, data.country_code]
          .filter(Boolean)
          .join(", "),
        ASN: data.connection?.asn
          ? "AS" + data.connection.asn + " — " + (data.connection.org || "")
          : "Unavailable",
        ISP: data.connection?.isp || "Unavailable",
        "Time zone": data.timezone?.id || "Unavailable",
        Source: "IPWhois",
      },
      addresses: [],
      records: null,
    };
  }
}
async function browserDNS(host: string, signal: AbortSignal) {
  const types = ["A", "AAAA"];
  const results = await Promise.all(
    types.map(async (type) => {
      try {
        const response = await fetch(
          "https://dns.google/resolve?name=" +
            encodeURIComponent(host) +
            "&type=" +
            type +
            "&edns_client_subnet=0.0.0.0%2F0",
          {
            referrerPolicy: "no-referrer",
            signal,
            credentials: "omit",
            redirect: "error",
          },
        );
        if (!response.ok) return [];
        const data = (await response.json()) as {
          Answer?: { data: string; type: number }[];
        };
        return (data.Answer || [])
          .filter(
            (a) =>
              [1, 28].includes(a.type) && /^[0-9.:a-f]{2,45}$/i.test(a.data),
          )
          .map((a) => a.data)
          .slice(0, 6);
      } catch {
        return [];
      }
    }),
  );
  return results.flat();
}
export function IpLookup() {
  const { prefs, log } = useContext(AppContext);
  const [host, change] = useState(""),
    job = useJob();
  function find(mine: boolean) {
    void job.run(async (signal) => {
      const target = mine ? "" : host.trim().replace(/^\[|\]$/g, "");
      if (!target && !mine)
        throw Error("Enter an IP address or domain, or choose My public IP.");
      let response: Lookup;
      try {
        response = await lookup(mine ? "mine" : "ip", target, signal);
      } catch (e) {
        if (signal.aborted) return;
        if (mine) {
          try {
            response = await browserGeo("", signal);
          } catch {
            throw Error(
              "Your public address is unavailable. Check your connection and try again.",
            );
          }
        } else if (publicDomain(target)) {
          const ips = await browserDNS(target, signal);
          if (!ips.length) throw e;
          response = await lookup("ip", ips[0], signal);
          response.rows["Domain"] = target;
          response.rows["DNS addresses"] = ips.join(", ");
        } else throw e;
      }
      if (response.limited && response.rows["IP address"]) {
        try {
          const geo = await browserGeo(response.rows["IP address"], signal);
          response = { ...geo, rows: { ...response.rows, ...geo.rows } };
        } catch {}
      }
      if (signal.aborted) return;
      const rows = response.rows;
      if (mine) {
        const connection = (
          navigator as Navigator & {
            connection?: {
              type?: string;
              effectiveType?: string;
              downlink?: number;
              rtt?: number;
            };
          }
        ).connection;
        rows["Connection type"] = connection?.type
          ? connection.type.charAt(0).toUpperCase() + connection.type.slice(1)
          : "Not shared by this browser";
        if (connection?.effectiveType)
          rows["Estimated speed class"] = connection.effectiveType;
        if (connection?.downlink)
          rows["Estimated downlink"] = connection.downlink + " Mbps";
        if (connection?.rtt)
          rows["Browser round trip"] = connection.rtt + " ms";
      }
      if (response.limited)
        job.setError("The provider did not return location or network data.");
      job.setItem(report("ip", rows["IP address"], rows));
      log("IP lookup complete");
    });
  }
  return (
    <>
      <section className="panel">
        <h2>IP address or domain</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            find(false);
          }}
        >
          <div className="inline">
            <div className="grow">
              <input
                value={host}
                aria-label="IP address or domain"
                maxLength={255}
                autoCapitalize="none"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => {
                  change(e.target.value);
                  job.reset();
                }}
                placeholder="IPv4, IPv6 or example.com"
              />
            </div>
            <button className="primary" disabled={job.busy || !prefs.external}>
              <Search />
              {job.busy ? "Looking up…" : "Look up"}
            </button>
            <button
              type="button"
              disabled={job.busy || !prefs.external}
              onClick={() => find(true)}
            >
              <LocateFixed />
              My public IP
            </button>
          </div>
        </form>
        <p>
          {prefs.external
            ? "Public addresses may be sent to IPWhois and ipapi.co. Domains use Google Public DNS. Location is an estimate."
            : "Enable online lookups in Settings to use this tool."}
        </p>
        <Notice>{job.error}</Notice>
      </section>
      {job.item && <Result item={job.item} />}
    </>
  );
}
export function LinkCheck() {
  const { prefs, log } = useContext(AppContext);
  const [raw, change] = useState(""),
    [online, setOnline] = useState(false),
    job = useJob();
  const fileRef = useRef<HTMLInputElement>(null);
  function analyze(file?: File) {
    void job.run(async (signal) => {
      const { url, flags, category } = parseLink(raw);
      const rows: Rows = {
        "Submitted URL": cleanUrl(url),
        Domain: url.hostname,
        Protocol: url.protocol.slice(0, -1).toUpperCase(),
        "Category (estimated)": category,
        "Pattern checks": flags.join("\n") || "No matching warning signs",
        "Final URL": "Not observed",
        "Serving IP": "Not observed",
        "HTTP status (recorded)": "Not observed",
      };
      if (file) {
        if (file.size > 15 * 1024 * 1024)
          throw Error("Use an HTTP Archive of 15 MB or less.");
        Object.assign(rows, harRecord(await file.text(), url));
      } else if (online && prefs.external) {
        if (!publicDomain(url.hostname))
          job.setError(
            "Only public domains can be checked online. Showing local checks.",
          );
        else
          try {
            const data = await lookup("record", url.hostname, signal);
            if (signal.aborted) return;
            const addresses = data.addresses?.length
              ? data.addresses
              : await browserDNS(url.hostname, signal);
            rows["DNS addresses"] = addresses.join(", ") || "No public answer";
            const match = data.records?.find((r) => r.original === url.href);
            if (match) {
              rows["Final URL"] = match.final;
              rows["Serving IP"] = match.ip || "Unavailable";
              rows["HTTP status (recorded)"] = match.status;
              rows["Recorded at"] = match.time || "Unknown";
              rows["Source"] = "Existing urlscan.io record";
            } else
              rows["Public record"] = data.records
                ? "No exact URL match in recent records."
                : "Public record service unavailable.";
          } catch {
            if (!signal.aborted)
              job.setError(
                "Public records unavailable. Showing local results.",
              );
          }
      }
      if (signal.aborted) return;
      job.setItem(report("url", url.hostname, rows));
      log("URL analysis complete", flags.length ? "Warning" : "Info");
    });
  }
  return (
    <>
      <section className="panel">
        <h2>Website address</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            analyze();
          }}
        >
          <div className="inline">
            <div className="grow">
              <input
                value={raw}
                maxLength={4096}
                placeholder="https://example.com"
                aria-label="Website address"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  change(e.target.value);
                  job.reset();
                }}
              />
            </div>
            <button className="primary" disabled={job.busy}>
              <Search />
              {job.busy ? "Analyzing…" : "Analyze URL"}
            </button>
          </div>
          {prefs.external ? (
            <label className="check">
              <input
                type="checkbox"
                checked={online}
                onChange={(e) => {
                  setOnline(e.target.checked);
                  job.reset();
                }}
              />
              Look up the domain with Google Public DNS and urlscan.io. Only the
              hostname is sent. No new scan is submitted.
            </label>
          ) : (
            <p className="hint">Online lookups are off in Settings.</p>
          )}
        </form>
        <Notice>{job.error}</Notice>
      </section>
      {job.item && (
        <Result item={job.item}>
          <p>
            {job.item.rows["Pattern checks"] === "No matching warning signs"
              ? "No obvious URL patterns matched. This does not establish safety."
              : "Review the warning signs before using this link."}{" "}
            Recorded responses may have changed.
          </p>
        </Result>
      )}
      <section className="panel">
        <h2>Verify a recorded response</h2>
        <p>
          Enter the matching URL above, then select a browser HTTP Archive
          (.har) to see the final URL, server IP and status from that visit. The
          archive stays on your device.
        </p>
        <input
          hidden
          ref={fileRef}
          type="file"
          accept=".har,.json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) analyze(f);
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={job.busy || !raw.trim()}
        >
          <Upload />
          Open HAR file
        </button>
      </section>
    </>
  );
}
