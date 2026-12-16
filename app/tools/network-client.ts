"use client";
import { useState, useRef, useEffect } from "react";
import { type Rows, type Report, friendly } from "../common";
type RecordEntry = {
  original: string;
  final: string;
  status: string;
  ip: string;
  time: string;
};
export type Lookup = {
  rows: Rows;
  limited?: boolean;
  addresses: string[];
  records: RecordEntry[] | null;
};
export async function lookup(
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
export function useJob() {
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
