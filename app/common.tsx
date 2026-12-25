"use client";
import { createContext, useContext, useState, useEffect, useRef } from "react";
import {
  Copy,
  Download,
  Save,
  Check,
  Upload,
  TriangleAlert,
} from "lucide-react";
import { tool, type ToolId } from "./catalog";

export type Rows = Record<string, string>;
export type Report = {
  id: string;
  date: string;
  type: ToolId;
  title: string;
  rows: Rows;
  table?: string[][];
};
export type Entry = { time: string; level: string; text: string };
export type Preferences = {
  dark: boolean;
  refresh: number;
  external: boolean;
  remember: boolean;
};
export const defaults: Preferences = {
  dark: false,
  refresh: 2,
  external: true,
  remember: true,
};
export const AppContext = createContext<{
  prefs: Preferences;
  save: (r: Report) => boolean;
  reports: Report[];
  log: (msg: string, level?: string) => void;
  events: Entry[];
  clearEvents: () => void;
  notify: (s: string) => void;
}>({
  prefs: defaults,
  reports: [],
  save: () => false,
  events: [],
  log: () => {},
  clearEvents: () => {},
  notify: () => {},
});
export function report(
  type: ToolId,
  title: string,
  rows: Rows,
  table?: string[][],
): Report {
  return {
    id: crypto.randomUUID(),
    type,
    title,
    rows,
    date: new Date().toISOString(),
    table,
  };
}
export function download(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "cybervision-" + name + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export function RowList({ rows }: { rows: Rows }) {
  return (
    <dl className="values">
      {Object.entries(rows).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || "Unavailable"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Notice({ children }: { children: React.ReactNode }) {
  return children ? (
    <div role="alert" className="notice">
      <TriangleAlert size={18} />
      <span>{children}</span>
    </div>
  ) : null;
}
export const friendly = (e: unknown) =>
  e instanceof Error ? e.message : "Could not read that input.";
export function DataTable({ data }: { data: string[][] }) {
  const [limit, setLimit] = useState(30);
  if (data.length < 2) return null;
  return (
    <>
      <div className="tableBox" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {data[0].map((c, i) => (
                <th key={i}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.slice(1, limit + 1).map((row, i) => (
              <tr key={i}>
                {row.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.length > limit + 1 && (
        <button className="subtle" onClick={() => setLimit((n) => n + 50)}>
          Show more ({data.length - 1 - limit} remaining)
        </button>
      )}
    </>
  );
}
export function ReportActions({
  item,
  saved = false,
}: {
  item: Report;
  saved?: boolean;
}) {
  const { save, reports, notify } = useContext(AppContext);
  const exists = reports.some((r) => r.id === item.id);
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        [
          tool(item.type)?.title,
          item.title,
          item.date,
          ...Object.entries(item.rows).map(([k, v]) => k + " = " + v),
          ...(item.table || []).map((row) => row.join("\t")),
        ].join("\n"),
      );
      notify("Report copied");
    } catch {
      notify("Clipboard unavailable. Use Download instead.");
    }
  }
  return (
    <div className="actions">
      {!saved && (
        <button
          className="primary"
          disabled={exists}
          onClick={() => save(item)}
        >
          {exists ? <Check /> : <Save />}
          {exists ? "Saved" : "Save report"}
        </button>
      )}
      <button onClick={copy}>
        <Copy />
        Copy
      </button>
      <button
        onClick={() => download(item, item.type + "-" + item.date.slice(0, 10))}
      >
        <Download />
        Download
      </button>
      {!saved && (
        <a className="textLink" href="#reports">
          View reports
        </a>
      )}
    </div>
  );
}
export function Result({
  item,
  children,
  heading,
  saved = false,
}: {
  item: Report;
  children?: React.ReactNode;
  heading?: string;
  saved?: boolean;
}) {
  return (
    <section className="panel" aria-label="Results">
      <h2>{heading || item.title}</h2>
      {children}
      <RowList rows={item.rows} />
      {item.table && <DataTable data={item.table} key={item.id} />}
      <ReportActions item={item} saved={saved} />
    </section>
  );
}
export function ImportBox({
  label,
  placeholder,
  submit,
  onRead,
  children,
  accept,
}: {
  label: string;
  placeholder: string;
  submit: string;
  onRead: (s: string) => void;
  children?: React.ReactNode;
  accept?: string;
}) {
  const [value, setValue] = useState(""),
    [err, setErr] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  function run(s: string) {
    try {
      if (!s.trim()) throw Error("Paste a report or choose a text file first.");
      setErr("");
      onRead(s);
    } catch (e) {
      setErr(friendly(e));
    }
  }
  async function file(f: File) {
    try {
      if (f.size > 2 * 1024 * 1024)
        throw Error("Choose a text file up to 2 MB.");
      const s = await f.text();
      if (s.includes("\0")) throw Error("Choose plain text or UTF-8.");
      setValue(s);
      run(s);
    } catch (e) {
      setErr(friendly(e));
    }
  }
  return (
    <section className="panel">
      <h2>{label}</h2>
      {children}
      <textarea
        aria-label={label}
        spellCheck={false}
        maxLength={2097152}
        rows={6}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setErr("");
        }}
      />
      <input
        type="file"
        hidden
        ref={ref}
        accept={accept||".txt,.log,.csv,.nmap,.out,text/plain"}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void file(f);
        }}
      />
      <div className="actions">
        <button className="primary" onClick={() => run(value)}>
          {submit}
        </button>
        <button onClick={() => ref.current?.click()}>
          <Upload />
          Open file
        </button>
        {value && (
          <button
            className="subtle"
            onClick={() => {
              setValue("");
              setErr("");
            }}
          >
            Clear input
          </button>
        )}
      </div>
      <Notice>{err}</Notice>
    </section>
  );
}
export function useTick(seconds: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const id = setInterval(() => setTick((t) => t + 1), seconds * 1000);
    return () => clearInterval(id);
  }, [seconds]);
  return tick;
}
export function size(n: number) {
  if (n < 1024) return n + " B";
  const i = Math.min(4, Math.floor(Math.log2(n) / 10));
  return (n / 1024 ** i).toFixed(1) + " " + ["B", "KB", "MB", "GB", "TB"][i];
}
