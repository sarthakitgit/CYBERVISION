import type { URLRows } from "./url-tier2.ts";
export type RiskPoint = {
  date: string;
  score: number;
  coverage: number | null;
  status: string;
};
export function riskSeries(
  items: { date: string; rows: URLRows }[],
  domain: string,
): RiskPoint[] {
  const host = domain.toLowerCase().trim();
  return items
    .flatMap(({ date, rows }) => {
      if (
        (rows.Domain || "").toLowerCase() !== host ||
        !Number.isFinite(Date.parse(date))
      )
        return [];
      const match = /^(\d+)\s*\/\s*100\b/.exec(rows["Heuristic score"] || "");
      if (!match || Number(match[1]) > 100) return [];
      const coverage = /^([0-3])\s*\/\s*3\b/.exec(
        rows["Provider coverage"] || "",
      );
      return [
        {
          date,
          score: Number(match[1]),
          coverage: coverage ? Number(coverage[1]) : null,
          status: rows["Risk assessment"] || "Unknown",
        },
      ];
    })
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}
export function canonicalSnapshotURL(value: string) {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
export function selectSnapshot(raw: unknown, target: string) {
  if (
    !raw ||
    typeof raw !== "object" ||
    !Array.isArray((raw as { results?: unknown }).results)
  )
    return null;
  const expected = canonicalSnapshotURL(target);
  if (!expected) return null;
  const hits = (raw as { results: unknown[] }).results.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value as {
      task?: {
        url?: unknown;
        uuid?: unknown;
        time?: unknown;
        visibility?: unknown;
      };
      page?: { url?: unknown };
    };
    const task = item.task;
    if (
      !task ||
      typeof task.url !== "string" ||
      canonicalSnapshotURL(task.url) !== expected ||
      typeof task.uuid !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        task.uuid,
      ) ||
      typeof task.time !== "string" ||
      !Number.isFinite(Date.parse(task.time)) ||
      (task.visibility !== undefined && task.visibility !== "public")
    )
      return [];
    let final = "Not recorded";
    if (typeof item.page?.url === "string") {
      try {
        const u = new URL(item.page.url);
        if (["http:", "https:"].includes(u.protocol))
          final = u.origin + u.pathname + (u.search ? "?…" : "");
      } catch {}
    }
    return [{ uuid: task.uuid.toLowerCase(), date: task.time, final }];
  });
  return (
    hits.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0] || null
  );
}
export type ReferenceIcon = { brand: string; domain: string; hash: string };
export function compareIcon(host: string, hash: string, refs: ReferenceIcon[]) {
  const matching = refs.filter((r) => r.hash === hash);
  return {
    matches: matching.map((r) => r.brand),
    foreign: matching
      .filter((r) => host !== r.domain && !host.endsWith("." + r.domain))
      .map((r) => r.brand),
    coverage: refs.length,
  };
}
