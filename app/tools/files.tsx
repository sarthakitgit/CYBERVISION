"use client";
import { useEffect, useState, useRef, useContext } from "react";
import { UploadCloud, FileCheck, Copy } from "lucide-react";
import {
  AppContext,
  Result,
  report,
  Notice,
  type Report,
  type Rows,
  size,
} from "../common";

export default function Files() {
  const { log, notify } = useContext(AppContext);
  const [result, setResult] = useState<Report>(),
    [error, setError] = useState("");
  const [header, setHeader] = useState("");
  const [busy, setBusy] = useState(""),
    [progress, setProgress] = useState(0),
    [hover, setHover] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    job = useRef<Worker | null>(null),
    gen = useRef(0);
  function stop() {
    gen.current++;
    job.current?.terminate();
    job.current = null;
    setBusy("");
  }
  useEffect(
    () => () => {
      gen.current++;
      job.current?.terminate();
    },
    [],
  );
  function check(f: File) {
    stop();
    setResult(undefined);
    setHeader("");
    setError("");
    setProgress(0);
    if (f.size > 200 * 1024 * 1024) {
      setError("Choose a file up to 200 MB.");
      return;
    }
    setBusy(f.name + " · " + size(f.size));
    const id = gen.current;
    function finish(rows: Rows) {
      if (id !== gen.current) return;
      const { "Header hex (first 64 bytes)": preview, ...details } = rows;
      setHeader(preview || "");
      setResult(report("files", "File details", details));
      log("File analysis complete");
      stop();
    }
    async function fallback() {
      job.current?.terminate();
      job.current = null;
      try {
        const { fingerprint } = await import("../../lib/fingerprint");
        finish(await fingerprint(f, setProgress, () => gen.current !== id));
      } catch {
        if (gen.current === id) {
          stop();
          setError("Could not read this file. Choose a local copy.");
        }
      }
    }
    try {
      const worker = new Worker(
        new URL("../../lib/file.worker.ts", import.meta.url),
        { type: "module" },
      );
      job.current = worker;
      worker.onmessage = (e) => {
        if (id !== gen.current) return;
        if (e.data.rows) finish(e.data.rows);
        else if (e.data.error) {
          stop();
          setError(e.data.error);
        } else setProgress(e.data.progress);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        if (gen.current === id) void fallback();
      };
      worker.postMessage(f);
    } catch {
      void fallback();
    }
  }
  return (
    <div className="splitWorkspace fileWorkspace">
      <div className="workspaceColumn">
        <section className="panel">
          <div
            className={"drop" + (hover ? " hover" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setHover(true);
            }}
            onDragLeave={() => setHover(false)}
            onDrop={(e) => {
              e.preventDefault();
              setHover(false);
              const f = e.dataTransfer.files[0];
              if (f) check(f);
            }}
          >
            <input
              hidden
              type="file"
              ref={picker}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) check(f);
              }}
            />
            {busy ? (
              <>
                <FileCheck />
                <strong>{busy}</strong>
                <progress value={progress} max={100} />
                <p>Reading file · {progress}%</p>
                <button onClick={stop}>Cancel</button>
              </>
            ) : (
              <>
                <UploadCloud />
                <h2>Drop a file here</h2>
                <p>Up to 200 MB · Processed locally</p>
                <button
                  className="primary"
                  onClick={() => picker.current?.click()}
                >
                  Choose file
                </button>
              </>
            )}
          </div>
          <Notice>{error}</Notice>
        </section>
        {result && (
          <div className="fileSummary">
            <section className="panel">
              <span className="muted">Detected type</span>
              <h2>{result.rows["Detected type"]}</h2>
              <small>{result.rows["Extension check"]}</small>
            </section>
            <section className="panel">
              <span className="muted">Entropy</span>
              <h2>{result.rows.Entropy}</h2>
              <small>Compression or encryption can raise entropy.</small>
            </section>
          </div>
        )}
      </div>
      {result && (
        <div className="workspaceColumn">
          <Result item={result}>
            <p>Static findings are not a malware verdict.</p>
            <details className="hashActions">
              <summary>Copy a fingerprint</summary>
              <div className="actions">
                {[
                  "SHA-256",
                  "SHA-512",
                  "SHA-1",
                  "MD5",
                  "Humanhash (SHA-256)",
                ].map((key) => (
                  <button
                    key={key}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(result.rows[key]);
                        notify(key + " copied");
                      } catch {
                        notify(
                          "Clipboard unavailable. Select the hash or download the report.",
                        );
                      }
                    }}
                  >
                    <Copy />
                    {key}
                  </button>
                ))}
              </div>
            </details>
          </Result>
          <section className="panel">
            <details>
              <summary>Hex viewer · first 64 bytes</summary>
              <pre className="hexPreview">{header}</pre>
              <p className="hint">
                Header bytes are not included in saved reports.
              </p>
            </details>
          </section>
        </div>
      )}
    </div>
  );
}
