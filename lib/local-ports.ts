// The only endpoint is the agent's IPv4 loopback listener on this device.
export const agentURL = "http://127.0.0.1:48731/v1/";
export const timeouts = [500, 1000, 2000, 3000, 5000];
export type Reading = {
  port: number;
  state: "open" | "closed" | "timeout" | "error";
  ms: number;
  service: string;
};
export type ScanJob = {
  id: string;
  ports: string;
  timeout: number;
  authorized: boolean;
};

export function parsePorts(spec: string): number[] {
  const values = new Set<number>();
  if (spec.length > 256) throw Error("Use at most 256 characters.");
  for (const entry of spec.split(",")) {
    const match = /^([0-9]{1,5})(?: *- *([0-9]{1,5}))?$/.exec(entry.trim());
    if (!match)
      throw Error(
        "Enter ports or ranges separated by commas, such as 443, 8000-8003.",
      );
    const start = Number(match[1]),
      end = Number(match[2] || match[1]);
    if (start < 1 || end > 65535 || start > end)
      throw Error("Use ports from 1 to 65535 with the lower number first.");
    if (end - start >= 1024) throw Error("Choose up to 1,024 ports per scan.");
    for (let p = start; p <= end; p++) values.add(p);
    if (values.size > 1024) throw Error("Choose up to 1,024 ports per scan.");
  }
  return [...values];
}

// Chromium's permission name changed as loopback access was separated from LAN access.
export type LocalPermission = PermissionState | "unavailable";
export async function localPermission(
  permissions?: Pick<Permissions, "query">,
): Promise<LocalPermission> {
  const api =
    permissions ??
    (typeof navigator !== "undefined" ? navigator.permissions : undefined);
  if (!api?.query) return "unavailable";
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      const status = await api.query({ name: name as PermissionName });
      if (["granted", "denied", "prompt"].includes(status.state))
        return status.state;
    } catch {
      /* Older browsers do not recognize this permission descriptor. */
    }
  }
  return "unavailable";
}
type LoopbackRequestInit = RequestInit & { targetAddressSpace?: "loopback" };
function loopbackOptions(): LoopbackRequestInit {
  // Probe only the constructor, not the network. Old browser enum definitions
  // can reject the new value. The literal 127.0.0.1 is still used in every case.
  try {
    const options: LoopbackRequestInit = { targetAddressSpace: "loopback" };
    new Request(agentURL + "pair", options);
    return options;
  } catch {
    return {};
  }
}
// A user-initiated, unauthenticated request triggers the browser's own
// permission flow. The existing agent must reject it with 401. No system
// data or pairing code is requested, and an HTTP response is not pairing.
export async function requestLocalAccess(signal: AbortSignal): Promise<void> {
  const response = await fetch(agentURL + "pair", {
    ...loopbackOptions(),
    method: "POST",
    mode: "cors",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    signal,
  });
  if (response.status !== 401)
    throw Error("Unexpected local response. Start the CYBERVISION agent.");
}
export class AgentBusy extends Error {}
export async function agentRequest(
  path: "pair" | "scan" | "stop" | "monitor" | "listeners",
  code: string,
  data: object,
  signal: AbortSignal,
) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(code))
    throw Error("Paste the 24-character code from the agent window.");
  let res: Response;
  try {
    res = await fetch(agentURL + path, {
      ...loopbackOptions(),
      method: "POST",
      mode: "cors",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + code,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      signal,
    });
  } catch {
    if (signal.aborted)
      throw Error("Local connection timed out or was cancelled.");
    const permission = await localPermission();
    if (permission === "denied")
      throw Error(
        "Browser denied local network or loopback access. Open this site’s Chrome site settings, allow local access for CYBERVISION, and reconnect.",
      );
    if (permission === "prompt")
      throw Error(
        "Local network access was not granted. Choose Connect again and allow the browser’s local access prompt if shown.",
      );
    throw Error(
      "Cannot reach the local agent. Keep it running on this device, open CYBERVISION directly in Chrome, and check local network access in site settings. If no prompt is supported, use Import report.",
    );
  }
  if (res.status === 401)
    throw Error(
      "Pairing code invalid or expired. Check the code or restart the agent.",
    );
  if (res.status === 429)
    throw new AgentBusy("The agent is busy. Wait a moment and try again.");
  if (!res.ok)
    throw Error(
      "The agent rejected the request. Check the settings and agent version.",
    );
  return res;
}
export async function pairAgent(code: string, signal: AbortSignal) {
  const res = await agentRequest("pair", code, {}, signal);
  const info = (await res.json()) as { agent: string; seconds: number };
  if (
    info?.agent !== "cybervision-local-v1" ||
    !Number.isInteger(info.seconds) ||
    info.seconds < 1 ||
    info.seconds > 1800
  )
    throw Error("Restart the CYBERVISION agent and use the new code.");
  return info.seconds;
}
export async function stopScan(id: string, code: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    await agentRequest("stop", code, { id }, controller.signal);
  } catch {
    /* Closing the stream also stops the agent. */
  } finally {
    clearTimeout(timer);
  }
}
export async function runScan(
  job: ScanJob,
  code: string,
  controller: AbortController,
  onReading: (row: Reading) => void,
) {
  if (job.authorized !== true)
    throw Error("Confirm permission to check this device.");
  if (!timeouts.includes(job.timeout)) throw Error("Select a valid timeout.");
  const expected = parsePorts(job.ports);
  const lost =
    "The local scan was interrupted. Reconnect the agent to try again.";
  let timer = setTimeout(() => controller.abort(), 15000);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await agentRequest("scan", code, job, controller.signal);
    if (
      !response.body ||
      response.headers.get("content-type") !== "application/x-ndjson"
    )
      throw Error("Unexpected response from the local agent.");
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = "",
      count = 0;
    while (true) {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), job.timeout + 8000);
      const { done, value } = await reader.read();
      if (done) throw Error(lost);
      pending += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = pending.indexOf("\n")) !== -1) {
        if (newline > 1024) throw Error(lost);
        const row = JSON.parse(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        if (row?.done === expected.length && count === expected.length) return;
        if (
          count === expected.length ||
          row?.port !== expected[count] ||
          !["open", "closed", "timeout", "error"].includes(row.state) ||
          typeof row.service !== "string" ||
          row.service.length > 80 ||
          !Number.isFinite(row.ms) ||
          row.ms < 0
        )
          throw Error(lost);
        count++;
        onReading({
          port: row.port,
          state: row.state,
          ms: row.ms,
          service: row.service,
        });
      }
      if (pending.length > 1024) throw Error(lost);
    }
  } catch (error) {
    if (
      controller.signal.aborted ||
      error instanceof SyntaxError ||
      error instanceof TypeError
    )
      throw Error(lost);
    throw error;
  } finally {
    clearTimeout(timer);
    if (reader) await reader.cancel().catch(() => {});
  }
}
const services: Record<number, string> = {
  22: "SSH",
  23: "Telnet",
  25: "SMTP",
  53: "DNS",
  80: "HTTP",
  110: "POP3",
  143: "IMAP",
  443: "HTTPS",
  465: "SMTPS",
  587: "Submission",
  993: "IMAPS",
  995: "POP3S",
  3306: "MySQL",
  3389: "RDP",
  5432: "PostgreSQL",
  8080: "HTTP-alt",
  48731: "CYBERVISION",
};
export function serviceName(r: Reading) {
  return services[r.port] || r.service || "—";
}
export function latency(r: Reading) {
  return r.ms < 0.01 ? "<0.01 ms" : r.ms.toFixed(2) + " ms";
}
export function counts(rows: Reading[]) {
  const totals = { open: 0, closed: 0, timeout: 0, error: 0 };
  for (const row of rows) totals[row.state]++;
  return totals;
}
export function portTable(rows: Reading[]) {
  return [
    ["Port", "Service hint", "State", "Elapsed"],
    ...rows.map((r) => [r.port + "/tcp", serviceName(r), r.state, latency(r)]),
  ];
}
