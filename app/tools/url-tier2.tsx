"use client";
import { useContext, useEffect, useRef, useState } from "react";
import {
  AppContext,
  Notice,
  DataTable,
  Result,
  report,
  type Report,
  type Rows,
} from "../common";
import { cleanUrl, parseLink } from "../../lib/links";
import { acceptableTarget, brandSignals } from "../../lib/url-intelligence";
import { assessURL, csvText, parseURLList } from "../../lib/url-tier2";

export function localURLRows(raw: string) {
  const { url, flags, category } = parseLink(raw);
  return {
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
  } as Rows;
}
export async function onlineURL(raw: string, signal: AbortSignal) {
  const response = await fetch("/api/url-intelligence", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Cybervision": "1" },
    body: JSON.stringify({ url: raw }),
    signal,
    cache: "no-store",
  });
  const result = (await response.json()) as {
    error?: string;
    rows?: Rows;
    chain?: { url: string; status: string }[];
  };
  if (response.status === 429)
    throw new Error("Rate limited; wait a minute before retrying.");
  if (!response.ok || !result.rows)
    throw Error(result.error || "Online intelligence unavailable.");
  return { rows: result.rows, chain: result.chain };
}
export function riskRows(rows: Rows) {
  const risk = assessURL(rows);
  return {
    "Risk assessment": risk.status,
    "Heuristic score": risk.score + " / 100 (not a probability)",
    "Provider coverage": risk.coverage + " / 3 conclusive reputation responses",
    "Risk breakdown":
      risk.signals
        .map((s) => s.label + " (+" + s.points + "): " + s.evidence)
        .join("\n") || "No scoring signals; not a safety guarantee",
  };
}
export function RiskPanel({ rows }: { rows: Rows }) {
  const r = assessURL(rows);
  return (
    <div className="urlRisk">
      <div className="urlRiskTop">
        <div>
          <strong>{r.status}</strong>
          <p>{r.coverage}/3 reputation sources returned usable results</p>
        </div>
        <strong className="urlRiskNumber">
          {r.score}
          <small>/100</small>
        </strong>
      </div>
      <progress max={100} value={r.score} aria-label="Heuristic risk score" />
      <p className="hint">
        Heuristic score, not a probability of harm. Missing evidence is not
        safety.
      </p>
      {r.signals.length > 0 && (
        <ul>
          {r.signals.map((s) => (
            <li key={s.label}>
              <strong>
                {s.label} · +{s.points}
              </strong>
              <span>{s.evidence}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("cybervision-url-history", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("reports", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error("History is busy."));
  });
}
export async function allURLHistory(): Promise<Report[]> {
  const d = await db();
  try {
    return await new Promise((resolve, reject) => {
      const req = d
        .transaction("reports", "readonly")
        .objectStore("reports")
        .getAll();
      req.onsuccess = () =>
        resolve(
          (req.result as Report[]).sort((a, b) => b.date.localeCompare(a.date)),
        );
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}
export async function storeURLHistory(item: Report) {
  const d = await db();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction("reports", "readwrite"),
        store = tx.objectStore("reports");
      store.put(item);
      const all = store.getAll();
      all.onsuccess = () => {
        (all.result as Report[])
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(100)
          .forEach((r) => store.delete(r.id));
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    d.close();
  }
}
async function clearURLHistory() {
  const d = await db();
  try {
    await new Promise<void>((resolve, reject) => {
      const t = d.transaction("reports", "readwrite");
      t.objectStore("reports").clear();
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  } finally {
    d.close();
  }
}
function fileDownload(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function exportRows(items: Report[]) {
  return [
    [
      "Date",
      "URL",
      "Domain",
      "Risk assessment",
      "Heuristic score",
      "Provider coverage",
      "VirusTotal",
      "Google Safe Browsing",
      "URLhaus",
      "TLS status",
      "SSRF protection",
      "Risk breakdown",
      "Error",
    ],
    ...items.map((i) => [
      i.date,
      ...[
        "Submitted URL",
        "Domain",
        "Risk assessment",
        "Heuristic score",
        "Provider coverage",
        "VirusTotal",
        "Google Safe Browsing",
        "URLhaus",
        "TLS status",
        "SSRF protection",
        "Risk breakdown",
        "Error",
      ].map((k) => i.rows[k] || "Not checked"),
    ]),
  ];
}
export function URLDownloads({ items }: { items: Report[] }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function pdf() {
    setBusy(true);
    setError("");
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF();
      let y = 18;
      const write = (text: string, size = 10) => {
        doc.setFontSize(size);
        // Built-in PDF font supports Latin text. Replace unsupported glyphs without changing CSV.
        const safe = text.replace(/[^\x20-\x7E\n]/g, "?");
        for (const line of doc.splitTextToSize(safe, 178) as string[]) {
          if (y > 278) {
            doc.addPage();
            y = 18;
          }
          doc.text(line, 16, y);
          y += size * 0.42 + 1.5;
        }
      };
      write("CYBERVISION | URL Intelligence", 17);
      write(
        "Heuristic evidence, not a safety guarantee. " +
          new Date().toISOString(),
      );
      for (const item of items) {
        y += 5;
        write(item.date + " | " + item.title, 12);
        for (const [k, v] of Object.entries(item.rows)) write(k + ": " + v);
        for (const row of item.table || []) write(row.join(" | "));
      }
      doc.save("cybervision-url-report.pdf");
    } catch {
      setError("Unable to generate PDF.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="actions">
        <button
          disabled={!items.length}
          onClick={() =>
            fileDownload(
              csvText(exportRows(items)),
              "cybervision-url-report.csv",
              "text/csv;charset=utf-8",
            )
          }
        >
          Download CSV
        </button>
        <button disabled={!items.length || busy} onClick={() => void pdf()}>
          {busy ? "Creating PDF…" : "Download PDF"}
        </button>
      </div>
      <Notice>{error}</Notice>
    </>
  );
}

export function QRInput({ onURL }: { onURL: (url: string) => void }) {
  const [value, setValue] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function decode(file: File) {
    setError("");
    setValue("");
    setBusy(true);
    let objectURL = "";
    try {
      if (
        !/^image\/(png|jpeg|webp|gif|bmp)$/.test(file.type) ||
        file.size > 10 * 1024 * 1024
      )
        throw Error("Choose a PNG, JPEG, WebP, GIF or BMP image up to 10 MB.");
      objectURL = URL.createObjectURL(file);
      const im = new Image();
      im.src = objectURL;
      await im.decode();
      if (im.naturalWidth * im.naturalHeight > 40000000)
        throw Error("Image dimensions are too large.");
      const factor = Math.min(
        1,
        1800 / Math.max(im.naturalWidth, im.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(im.naturalWidth * factor));
      canvas.height = Math.max(1, Math.round(im.naturalHeight * factor));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw Error("Canvas unavailable.");
      ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { default: jsQR } = await import("jsqr");
      const decoded = jsQR(data.data, data.width, data.height);
      if (!decoded) throw Error("No QR code detected. Try a clearer image.");
      if (!/^https?:\/\//i.test(decoded.data))
        throw Error("QR code is not an HTTP(S) URL.");
      const { url } = parseLink(decoded.data);
      if (url.username || url.password)
        throw Error("QR contains embedded credentials; not imported.");
      setValue(url.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "QR decoding failed.");
    } finally {
      if (objectURL) URL.revokeObjectURL(objectURL);
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>QR code</h2>
      <p>
        Decode an image locally. No image upload to a server, and no automatic
        visit.
      </p>
      <input
        aria-label="QR code image"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void decode(f);
          e.currentTarget.value = "";
        }}
      />
      {busy && <p>Decoding…</p>}
      <Notice>{error}</Notice>
      {value && (
        <>
          <p className="urlBreak">{cleanUrl(new URL(value))}</p>
          <button className="primary" onClick={() => onURL(value)}>
            Inspect extracted URL
          </button>
        </>
      )}
    </section>
  );
}
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(Error("Cancelled"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(Error("Cancelled"));
    };
    signal.addEventListener("abort", abort, { once: true });
  });
export function BulkURL({ remember }: { remember: boolean }) {
  const { prefs } = useContext(AppContext);
  const [raw, setRaw] = useState(""),
    [online, setOnline] = useState(false),
    [items, setItems] = useState<Report[]>([]),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function run() {
    setError("");
    setItems([]);
    setStatus("");
    let urls: string[];
    try {
      urls = parseURLList(raw);
      if (!urls.length || urls.length > 15) throw Error("Enter 1–15 URLs.");
    } catch (e) {
      setError(String(e));
      return;
    }
    const ctl = new AbortController();
    controller.current = ctl;
    setBusy(true);
    const useOnline = online && prefs.external;
    try {
      for (let i = 0; i < urls.length && !ctl.signal.aborted; i++) {
        if (i && useOnline) {
          setStatus(`Waiting for provider rate limits · ${i}/${urls.length}`);
          await pause(23000, ctl.signal);
        }
        setStatus(`Analyzing ${i + 1}/${urls.length}`);
        let rows: Rows = {};
        let title = "Invalid URL",
          table: string[][] | undefined;
        try {
          rows = localURLRows(urls[i]);
          title = rows.Domain;
          if (useOnline) {
            try {
              const r = await onlineURL(
                parseLink(urls[i]).url.href,
                ctl.signal,
              );
              Object.assign(rows, r.rows);
              if (r.chain?.length)
                table = [
                  ["Redirect URL", "HEAD status"],
                  ...r.chain.map((h) => [h.url, h.status]),
                ];
            } catch (e) {
              rows.Error =
                e instanceof Error ? e.message : "Online lookup failed";
            }
          }
        } catch {
          rows.Error = "Invalid URL";
        }
        if (ctl.signal.aborted) break;
        Object.assign(rows, riskRows(rows));
        const item = report("url", title, rows, table);
        setItems((prev) => [...prev, item]);
        if (remember && prefs.remember) {
          try {
            await storeURLHistory(item);
          } catch {
            setError("Could not save local history.");
          }
        }
      }
      setStatus(ctl.signal.aborted ? "Cancelled" : "Batch complete");
    } catch {
      setStatus("Cancelled");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Bulk analysis</h2>
      <textarea
        aria-label="URLs for bulk analysis"
        rows={6}
        placeholder={"https://example.com\nhttps://example.org"}
        maxLength={100000}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        disabled={busy}
      />
      <label>
        Upload CSV (URL column)
        <input
          aria-label="URL CSV file"
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={async (e) => {
            const input = e.currentTarget;
            const f = input.files?.[0];
            if (!f) return;
            try {
              if (f.size > 100000) throw Error("CSV exceeds 100 KB.");
              setRaw(parseURLList(await f.text(), true).join("\n"));
            } catch (err) {
              setError(String(err));
            }
            input.value = "";
          }}
        />
      </label>
      {prefs.external && (
        <label className="check">
          <input
            type="checkbox"
            checked={online}
            disabled={busy}
            onChange={(e) => setOnline(e.target.checked)}
          />
          Online reputation and TLS (shares URLs; paced at ~23 seconds between
          scans)
        </label>
      )}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => void run()}>
          Analyze batch
        </button>
        {busy && (
          <button onClick={() => controller.current?.abort()}>Cancel</button>
        )}
      </div>
      <p role="status">{status}</p>
      <Notice>{error}</Notice>
      {items.length > 0 && (
        <>
          <DataTable
            data={[
              ["Domain", "Risk", "Score", "Status"],
              ...items.map((i) => [
                i.title,
                i.rows["Risk assessment"],
                i.rows["Heuristic score"],
                i.rows.Error || "Completed",
              ]),
            ]}
          />
          <URLDownloads items={items} />
        </>
      )}
    </section>
  );
}
export function URLHistory() {
  const [items, setItems] = useState<Report[]>([]),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<Report>(),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState(false);
  useEffect(() => {
    void allURLHistory()
      .then(setItems)
      .catch(() => setError("Local history unavailable."));
  }, []);
  const shown = items.filter((i) =>
    Object.values(i.rows).some((v) =>
      v.toLowerCase().includes(query.toLowerCase()),
    ),
  );
  return (
    <>
      <section className="panel">
        <h2>Threat history</h2>
        <p>
          Last 100 opted-in scans on this browser. Query and fragment values are
          redacted in reports.
        </p>
        <input
          aria-label="Search URL history"
          placeholder="Search domain or finding"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="actions">
          <button disabled={!items.length} onClick={() => setConfirm(true)}>
            Clear history
          </button>
        </div>
        {confirm && (
          <div className="actions">
            <span>Remove all URL history?</span>
            <button
              onClick={async () => {
                try {
                  await clearURLHistory();
                  setItems([]);
                  setSelected(undefined);
                  setConfirm(false);
                } catch {
                  setError("Could not clear history.");
                }
              }}
            >
              Clear
            </button>
            <button onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        )}
        <Notice>{error}</Notice>
        {shown.length === 0 ? (
          <p>No matching saved scans.</p>
        ) : (
          <div className="urlHistoryList">
            {shown.map((i) => (
              <button key={i.id} onClick={() => setSelected(i)}>
                <strong>{i.title}</strong>
                <span>
                  {i.rows["Risk assessment"]} ·{" "}
                  {new Date(i.date).toLocaleString()}
                </span>
              </button>
            ))}
          </div>
        )}
        <URLDownloads items={shown} />
      </section>
      {selected && (
        <Result item={selected} heading="Saved URL analysis">
          <RiskPanel rows={selected.rows} />
        </Result>
      )}
    </>
  );
}
