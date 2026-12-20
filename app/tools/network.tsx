"use client";
import { useState, useContext } from "react";
import { URLAdvanced } from "./url-tier3";
import { lookup, useJob } from "./network-client";
import { LocateFixed, Search } from "lucide-react";
import { AdvancedIP } from "./ip-advanced";
import { IntermediateIP } from "./ip-intermediate";
import { AppContext, Result, report, Notice, type Rows } from "../common";
import { parseLink, publicDomain, cleanUrl } from "../../lib/links";
import { brandSignals, acceptableTarget } from "../../lib/url-intelligence";
import {
  BulkURL,
  QRInput,
  URLHistory,
  RiskPanel,
  URLDownloads,
  riskRows,
  storeURLHistory,
} from "./url-tier2";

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
function BasicIP() {
  const { prefs, log } = useContext(AppContext);
  const [host, change] = useState(""),
    job = useJob();
  function find(mine: boolean) {
    void job.run(async (signal) => {
      const target = mine ? "" : host.trim().replace(/^\[|\]$/g, "");
      if (!target && !mine)
        throw Error("Enter an IP address or domain, or choose My public IP.");
      const response = await lookup(mine ? "mine" : "ip", target, signal);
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
        job.setError(
          "Location provider unavailable or no data returned. Try again later.",
        );
      job.setItem(report("ip", rows["IP address"], rows));
      log("IP lookup complete");
    });
  }
  return (
    <>
      <section className="panel ipLookupPanel">
        <h2>IP lookup</h2>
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
            ? "Public IP location is approximate. Lookups use the configured provider."
            : "Enable online lookups in Settings to use this tool."}
        </p>
        <Notice>{job.error}</Notice>
      </section>
      {job.item && <Result item={job.item} heading="Location & network" />}
    </>
  );
}
export function IpLookup() {
  const [tier, setTier] = useState<"basic" | "intermediate" | "advanced">(
    "basic",
  );
  return (
    <>
      <nav className="ipTabs" aria-label="IP Intelligence Toolkit">
        <button
          type="button"
          className={tier === "basic" ? "primary" : ""}
          aria-pressed={tier === "basic"}
          onClick={() => setTier("basic")}
        >
          Basic
        </button>
        <button
          type="button"
          className={tier === "intermediate" ? "primary" : ""}
          aria-pressed={tier === "intermediate"}
          onClick={() => setTier("intermediate")}
        >
          Intermediate
        </button>
        <button
          type="button"
          className={tier === "advanced" ? "primary" : ""}
          aria-pressed={tier === "advanced"}
          onClick={() => setTier("advanced")}
        >
          Advanced
        </button>
      </nav>
      {tier === "basic" ? (
        <BasicIP />
      ) : tier === "intermediate" ? (
        <IntermediateIP />
      ) : (
        <AdvancedIP />
      )}
    </>
  );
}
export function LinkCheck() {
  const { prefs } = useContext(AppContext);
  const [tab, setTab] = useState<
    "scan" | "qr" | "bulk" | "history" | "advanced"
  >("scan");
  const [initial, setInitial] = useState("");
  const [remember, setRemember] = useState(false);
  return (
    <div className="urlTier2">
      <nav className="ipTabs" aria-label="URL Intelligence Toolkit">
        {(
          [
            ["scan", "Scan"],
            ["qr", "QR Code"],
            ["bulk", "Bulk"],
            ["history", "History"],
            ["advanced", "Advanced"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "primary" : ""}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      {prefs.remember && tab !== "history" && tab !== "advanced" && (
        <label className="check urlRemember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Remember scans on this device
        </label>
      )}
      {tab === "scan" ? (
        <div className="urlScanGrid">
          <SingleURL initial={initial} remember={remember && prefs.remember} />
        </div>
      ) : tab === "qr" ? (
        <QRInput
          onURL={(url) => {
            setInitial(url);
            setTab("scan");
          }}
        />
      ) : tab === "bulk" ? (
        <BulkURL remember={remember} />
      ) : tab === "history" ? (
        <URLHistory />
      ) : (
        <URLAdvanced />
      )}
    </div>
  );
}
function SingleURL({
  initial,
  remember,
}: {
  initial: string;
  remember: boolean;
}) {
  const { prefs, log } = useContext(AppContext);
  const [raw, change] = useState(initial),
    [online, setOnline] = useState(false),
    [intelligence, setIntelligence] = useState(false),
    job = useJob();
  function analyze() {
    void job.run(async (signal) => {
      const { url, flags, category } = parseLink(raw);
      const rows: Rows = {
        "Submitted URL": cleanUrl(url),
        Domain: url.hostname,
        Protocol: url.protocol.slice(0, -1).toUpperCase(),
        "Category (estimated)": category,
        "Brand checks":
          brandSignals(url.hostname).join("\n") || "No matching brand patterns",
        "Pattern checks": flags.join("\n") || "No matching warning signs",
        "SSRF protection": acceptableTarget(url)
          ? "Not checked (offline)"
          : "Blocked: private, reserved or unsupported URL",
        "Final URL": "Not observed",
        "Serving IP": "Not observed",
        "HTTP status (recorded)": "Not observed",
      };
      if (online && prefs.external) {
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
      let table: string[][] | undefined;
      if (intelligence && prefs.external) {
        try {
          const response = await fetch("/api/url-intelligence", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Cybervision": "1",
            },
            body: JSON.stringify({ url: url.href }),
            signal,
            cache: "no-store",
          });
          const result = (await response.json()) as {
            error?: string;
            rows?: Rows;
            chain?: { url: string; status: string }[];
          };
          if (!response.ok || !result.rows)
            throw Error(result.error || "Online intelligence unavailable.");
          Object.assign(rows, result.rows);
          if (result.chain?.length)
            table = [
              ["Redirect URL", "HEAD status"],
              ...result.chain.map((h) => [h.url, h.status]),
            ];
        } catch (error) {
          if (!signal.aborted)
            job.setError(
              error instanceof Error
                ? error.message
                : "Online intelligence unavailable.",
            );
        }
      }
      if (signal.aborted) return;
      Object.assign(rows, riskRows(rows));
      const item = report("url", url.hostname, rows, table);
      job.setItem(item);
      if (remember) {
        try {
          await storeURLHistory(item);
        } catch {
          job.setError("Could not save local history.");
        }
      }
      log("URL analysis complete", flags.length ? "Warning" : "Info");
    });
  }
  return (
    <>
      <section className="panel">
        <h2>URL Intelligence · Analyze</h2>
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
          {prefs.external && (
            <label className="check">
              <input
                type="checkbox"
                checked={intelligence}
                onChange={(e) => {
                  setIntelligence(e.target.checked);
                  job.reset();
                }}
              />
              Online intelligence: share the URL with configured reputation
              providers and make a public HEAD request to trace redirects. Do
              not submit private or token-bearing links.
            </label>
          )}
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
          <RiskPanel rows={job.item.rows} />
          <URLDownloads items={[job.item]} />
          <p>
            {job.item.rows["Pattern checks"] === "No matching warning signs"
              ? "No obvious URL patterns matched. This does not establish safety."
              : "Review the warning signs before using this link."}
            {job.item.rows["Recorded at"] &&
              " The public record may differ from the current response."}
          </p>
        </Result>
      )}
    </>
  );
}
