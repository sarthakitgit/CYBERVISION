import type { Report } from "../app/common";

export type Listener = { address: string; port: number; protocol: "TCP" | "UDP"; pid: number | null; process: string | null };
export type ListenerSnapshot = { version: 1; at: number; platform: string; truncated: boolean; rows: Listener[] };
export function readListeners(input: unknown): ListenerSnapshot {
  if (!input || typeof input !== "object") throw Error("Invalid listener report.");
  const s = input as ListenerSnapshot;
  if (s.version !== 1 || !Number.isSafeInteger(s.at) || s.at < 0 || s.at > 8640000000000000 ||
      typeof s.platform !== "string" || s.platform.length > 80 || typeof s.truncated !== "boolean" ||
      !Array.isArray(s.rows) || s.rows.length > 1024) throw Error("Invalid listener report.");
  const rows = s.rows.map(r => {
    if (!r || typeof r.address !== "string" || !r.address || r.address.length > 80 ||
        !/^[0-9a-fA-F:.]+(?:%[\w.-]+)?$/.test(r.address) ||
        !Number.isInteger(r.port) || r.port < 1 || r.port > 65535 ||
        !["TCP", "UDP"].includes(r.protocol) ||
        !(r.pid === null || Number.isSafeInteger(r.pid) && r.pid >= 0) ||
        !(r.process === null || typeof r.process === "string" && r.process.length <= 120))
      throw Error("Invalid listener entry.");
    return { address:r.address, port:r.port, protocol:r.protocol, pid:r.pid, process:r.process };
  });
  return {version:1, at:s.at, platform:s.platform, truncated:s.truncated, rows};
}
export function binding(address: string) {
  if (address === "0.0.0.0" || address === "::") return "All interfaces";
  if (/^127\./.test(address) || address === "::1") return "Loopback";
  return "Specific interface";
}
export function listenerTable(rows: Listener[]): string[][] {
  return [["Local address","Protocol","Binding","PID","Process"], ...rows.map(r => [
    (r.address.includes(":") ? "["+r.address+"]" : r.address)+":"+r.port,
    r.protocol,binding(r.address),r.pid===null?"Unavailable":String(r.pid),r.process||"Unavailable"
  ])];
}
type State = "open" | "closed" | "timeout" | "error";
export function scanMap(report: Report): Map<number, State> | null {
  if (report.type !== "ports" || !Number.isFinite(Date.parse(report.date)) || report.title !== "Local TCP scan · 127.0.0.1" ||
      report.rows.Status !== "Complete" || report.rows.Target !== "127.0.0.1 (IPv4 loopback)" ||
      !Array.isArray(report.table) || report.table.length < 2 || report.table.length > 1025) return null;
  const map = new Map<number, State>();
  for (const row of report.table.slice(1)) {
    if (!Array.isArray(row) || !/^[0-9]{1,5}\/tcp$/.test(row[0]) || !["open","closed","timeout","error"].includes(row[2])) return null;
    const port = Number(row[0].split("/")[0]);
    if (port < 1 || port > 65535 || map.has(port)) return null;
    map.set(port, row[2] as State);
  }
  return report.rows.Checked === map.size+" of "+map.size ? map : null;
}
export function compareScans(before: Report, after: Report) {
  const a = scanMap(before), b = scanMap(after);
  if (!a || !b || before.id === after.id || before.date >= after.date ||
      before.rows.Timeout !== after.rows.Timeout || a.size !== b.size ||
      [...a.keys()].some(p=>!b.has(p))) return null;
  return [...a.keys()].sort((x,y)=>x-y).filter(p=>a.get(p)!==b.get(p)).map(port=>{
    const previous=a.get(port)!, latest=b.get(port)!;
    const change=previous==="closed" && latest==="open"?"Newly open":
      previous==="open" && latest==="closed"?"Now closed":
      latest==="open"?"Now observed open":"State changed";
    return {port,previous,latest,change};
  });
}
export function comparableScans(reports: Report[], current?: Report) {
  const all=[...reports,...(current?[current]:[])].filter((r,i,a)=>scanMap(r)&&a.findIndex(x=>x.id===r.id)===i).sort((a,b)=>b.date.localeCompare(a.date));
  return all;
}
// Read only the bounded table from a CYBERVISION JSON download. Never
// treat imported results as a locally observed scan or restore its report ID.
export function importedPortJSON(raw: string) {
  const r=JSON.parse(raw);
  if (!r||r.type!=="ports"||typeof r.title!=="string"||!Array.isArray(r.table)||
      r.table.length<2||r.table.length>1025||!r.rows||typeof r.rows!=="object"||
      typeof r.date!=="string"||!Number.isFinite(Date.parse(r.date))) throw Error("Invalid CYBERVISION port report.");
  const width=r.table[0]?.length;
  if(!Number.isInteger(width)||width<2||width>12||
     r.table.some((row:unknown)=>!Array.isArray(row)||row.length!==width||row.some(c=>typeof c!=="string"||c.length>512))) throw Error("Invalid port report table.");
  return {rows:{Source:"Imported CYBERVISION report",Captured:r.date,Records:String(r.table.length-1)},table:r.table as string[][]};
}
