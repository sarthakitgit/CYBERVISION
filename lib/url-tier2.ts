export type URLRows = Record<string, string>;
export type Signal = { label: string; points: number; evidence: string };
export function assessURL(rows: URLRows) {
  const signals: Signal[] = [];
  const add = (label: string, points: number, evidence: string) =>
    signals.push({ label, points, evidence });
  const providers = ["VirusTotal", "Google Safe Browsing", "URLhaus"];
  const matches = providers.filter((p) => rows[p]?.startsWith("Match:"));
  const known = providers.filter(
    (p) =>
      rows[p]?.startsWith("Match:") ||
      rows[p]?.startsWith("No matching detections") ||
      rows[p] === "No match",
  );
  if (matches.length)
    add(
      "Reputation matches",
      Math.min(60, 40 + 10 * (matches.length - 1)),
      matches.map((p) => p + ": " + rows[p]).join("; "),
    );
  if (
    rows["Brand checks"] &&
    rows["Brand checks"] !== "No matching brand patterns"
  )
    add("Possible impersonation", 25, rows["Brand checks"]);
  const age = parseInt(rows["Domain age"] || "", 10);
  if (Number.isFinite(age) && age < 90)
    add("Recent registration", 10, rows["Domain age"]);
  const pattern = rows["Pattern checks"] || "";
  if (/embedded credentials|executable or installer/i.test(pattern))
    add("URL structure", 15, pattern);
  if (/unencrypted HTTP/i.test(pattern))
    add("Unencrypted HTTP", 5, "HTTP does not encrypt traffic.");
  if (rows["TLS status"]?.startsWith("Invalid"))
    add("TLS certificate issue", 15, rows["TLS status"]);
  const blocked =
    rows["SSRF protection"]?.startsWith("Blocked") ||
    rows["Redirect trace"]?.startsWith("Blocked");
  if (blocked)
    add(
      "Restricted destination",
      0,
      "Network access blocked; not a malware verdict.",
    );
  const score = Math.min(
    100,
    signals.reduce((n, s) => n + s.points, 0),
  );
  const status = blocked
    ? "Blocked / restricted"
    : matches.length
      ? "Reputation match"
      : score >= 25
        ? "Review recommended"
        : known.length
          ? "No detected match"
          : "Limited evidence";
  return { score, status, signals, coverage: known.length, blocked };
}
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function csvText(rows: string[][]) {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
// Decode a standard CSV, or one URL per line. Keep commas inside quoted URLs.
export function parseURLList(raw: string, csv = false) {
  if (raw.length > 100000) throw Error("Input exceeds 100 KB.");
  if (!csv)
    return [
      ...new Set(
        raw
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
  const matrix: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ",") {
      row.push(field);
      field = "";
    } else if (!quoted && c === "\n") {
      row.push(field.replace(/\r$/, ""));
      matrix.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw Error("Unclosed CSV quote.");
  if (field || row.length) {
    row.push(field);
    matrix.push(row);
  }
  const index =
    matrix[0]?.findIndex((x) =>
      /^(url|website|link|address)$/i.test(x.trim().replace(/^\uFEFF/, "")),
    ) ?? -1;
  return [
    ...new Set(
      matrix
        .slice(index >= 0 ? 1 : 0)
        .map((r) => (r[Math.max(0, index)] || "").trim())
        .filter(Boolean),
    ),
  ];
}
