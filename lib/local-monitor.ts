import { agentRequest } from "./local-ports.ts";

export type ProcessReading = {
  pid: number;
  name: string;
  state: string | null;
  cpu: number | null;
  rss: number | null;
  uptime: number | null;
};
export type ServiceReading = {
  name: string;
  state: string;
  startup: string | null;
};
export type MonitorReading = {
  version: 1;
  at: number;
  platform: string;
  scope: string;
  cpu: number | null;
  cores: number[];
  logical: number | null;
  mhz: number | null;
  uptime: number | null;
  memory: { total: number; available: number; percent: number } | null;
  process_count: number;
  denied: number;
  processes: ProcessReading[];
  truncated: boolean;
  services: {
    scope: string;
    count: number | null;
    rows: ServiceReading[];
    truncated: boolean;
  };
};
const num = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const optional = (v: unknown, max?: number) => v === null || num(v, max);
const str = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 250;
const optStr = (v: unknown) => v === null || str(v);
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function validateMonitor(v: unknown): MonitorReading {
  const fail = () => {
    throw Error(
      "Invalid monitoring response. Download the current CYBERVISION agent.",
    );
  };
  if (
    !obj(v) ||
    v.version !== 1 ||
    !num(v.at, 8.64e15) ||
    !str(v.platform) ||
    !str(v.scope) ||
    !optional(v.cpu, 100) ||
    !optional(v.logical, 4096) ||
    !optional(v.mhz) ||
    !optional(v.uptime) ||
    !Array.isArray(v.cores) ||
    v.cores.length > 256 ||
    !v.cores.every((c) => num(c, 100)) ||
    !num(v.process_count) ||
    !num(v.denied) ||
    typeof v.truncated !== "boolean" ||
    !Array.isArray(v.processes) ||
    v.processes.length > 500 ||
    !v.processes.every(
      (p) =>
        obj(p) &&
        num(p.pid) &&
        str(p.name) &&
        optStr(p.state) &&
        optional(p.cpu, 100) &&
        optional(p.rss) &&
        optional(p.uptime),
    )
  )
    return fail();
  if (
    v.memory !== null &&
    (!obj(v.memory) ||
      !num(v.memory.total) ||
      v.memory.total <= 0 ||
      !num(v.memory.available, v.memory.total) ||
      !num(v.memory.percent, 100))
  )
    return fail();
  const s = v.services;
  if (
    !obj(s) ||
    !str(s.scope) ||
    !optional(s.count) ||
    typeof s.truncated !== "boolean" ||
    !Array.isArray(s.rows) ||
    s.rows.length > 500 ||
    !s.rows.every(
      (r) => obj(r) && str(r.name) && str(r.state) && optStr(r.startup),
    )
  )
    return fail();
  return v as unknown as MonitorReading;
}
export function parseMonitorSnapshot(raw: string): MonitorReading {
  if (raw.length > 1000000) throw Error("Snapshot exceeds the allowed size.");
  return validateMonitor(JSON.parse(raw));
}
export async function readMonitor(
  code: string,
  signal: AbortSignal,
  authorized: boolean,
) {
  if (!authorized) throw Error("Confirm authorization to monitor this device.");
  const res = await agentRequest("monitor", code, { authorized: true }, signal);
  const raw = await res.text();
  return parseMonitorSnapshot(raw);
}
