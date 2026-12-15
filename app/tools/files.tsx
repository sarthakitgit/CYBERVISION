"use client";
import { useEffect, useState, useRef, useContext } from "react";
import { UploadCloud, FileCheck } from "lucide-react";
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
  const { log } = useContext(AppContext);
  const [result, setResult] = useState<Report>(),
    [error, setError] = useState("");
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
      setResult(report("files", "File details", rows));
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
    <>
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
        <Result item={result}>
          <p>Signatures and strings are clues. They cannot rule out malware.</p>
        </Result>
      )}
    </>
  );
}
