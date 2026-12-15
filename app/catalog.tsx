import { LayoutDashboard, History, Settings, Info } from "lucide-react";

export const tools = [
  {
    id: "ip",
    title: "IP Information",
    caption: "Find location and network details",
    intro: "Look up a public address or check your own connection.",
    tags: "asn geolocation isp domain dns ipv4 ipv6",
  },
  {
    id: "url",
    title: "URL Detector",
    caption: "Check links for warning signs",
    intro: "Inspect a link without opening the destination.",
    tags: "links phishing website domain dns redirects",
  },
  {
    id: "ports",
    title: "Port Scanner",
    caption: "Check local TCP ports and reports",
    intro: "Check TCP ports on this device or review an existing report.",
    tags: "ports tcp udp services report import loopback local scan agent",
  },
  {
    id: "password",
    title: "Password Checker",
    caption: "Test or generate passwords",
    intro: "Check a sample password locally or generate a new one.",
    tags: "passphrase generator credentials strength",
  },
  {
    id: "processes",
    title: "Process & Services Monitor",
    caption: "Monitor local CPU, RAM and services",
    intro: "Connect your device for real system readings or import a snapshot.",
    tags: "task processes services memory ram android",
  },
  {
    id: "files",
    title: "File Analysis",
    caption: "Identify file types and hashes",
    intro: "Inspect a file on your device without uploading it.",
    tags: "hashes sha256 md5 pdf fingerprint metadata",
  },
  {
    id: "logs",
    title: "Real-Time Log Detection",
    caption: "Spot unusual events in logs",
    intro: "Follow app events or check your own logs for patterns.",
    tags: "events logcat errors activity detection",
  },
  {
    id: "system",
    title: "Real-Time System Monitoring",
    caption: "Track live browser performance",
    intro: "Track the measurements your browser shares with this tab.",
    tags: "cpu ram performance network memory latency storage",
  },
] as const;
export const nav = [
  { id: "dashboard", title: "Dashboard", icon: LayoutDashboard },
  { id: "reports", title: "Reports", icon: History },
  { id: "settings", title: "Settings", icon: Settings },
  { id: "about", title: "About", icon: Info },
];
export type ToolId = (typeof tools)[number]["id"];
export const tool = (id: string) => tools.find((t) => t.id === id);
export function ToolIcon({ id }: { id: string }) {
  const soft = "var(--art-soft)",
    light = "var(--art-light)";
  const icons: Record<string, React.ReactNode> = {
    ip: (
      <>
        <circle cx="28" cy="28" r="21" fill={soft} />
        <ellipse cx="28" cy="28" rx="10" ry="21" fill={light} />
        <path d="M7 28H49M11 16q17 7 34 0M11 40q17-7 34 0" />
      </>
    ),
    url: (
      <g transform="rotate(-44 28 28)">
        <rect
          x="3"
          y="17"
          width="30"
          height="22"
          rx="11"
          fill={soft}
          stroke="none"
        />
        <rect
          x="23"
          y="17"
          width="30"
          height="22"
          rx="11"
          fill={soft}
          stroke="none"
        />
        <path d="M24 17H14a11 11 0 0 0 0 22h10M32 17h10a11 11 0 0 1 0 22H32M17 28h22" />
      </g>
    ),
    ports: (
      <>
        <path d="M28 19v16M11 36v-6q0-3 3-3h28q3 0 3 3v6" />
        <rect x="20" y="6" width="16" height="13" rx="3" fill={soft} />
        {[5, 22, 39].map((x) => (
          <rect
            key={x}
            x={x}
            y="36"
            width="12"
            height="12"
            rx="2.7"
            fill={soft}
          />
        ))}
      </>
    ),
    password: (
      <>
        <path d="M24 26a14 14 0 1 1 7 7L26 38H20V44H14V49H6V40Z" fill={soft} />
        <circle cx="39" cy="17" r="3.2" fill={light} />
      </>
    ),
    processes: (
      <>
        <path d="M6 35 26 45q2 1 4 0l20-10" transform="translate(0 4)" />
        <path d="M6 27 26 37q2 1 4 0l20-10" transform="translate(0 1)" />
        <path
          d="M7 16 26 6.7q2-1 4 0L49 16q2 1 0 2L30 27.4q-2 1-4 0L7 18q-2-1 0-2Z"
          fill={soft}
        />
      </>
    ),
    files: (
      <>
        <path d="M31 6H15q-4 0-4 4v36q0 4 4 4h26q4 0 4-4V20Z" fill={light} />
        <path d="M31 6v10q0 4 4 4h10Z" fill={soft} />
        <path d="M20 21h3M20 30h16M20 39h12" />
      </>
    ),
    logs: (
      <>
        {[12, 28, 44].map((y) => (
          <g key={y}>
            <circle cx="9" cy={y} r="3" strokeWidth="3" fill={soft} />
            <path d={"M21 " + y + "h28"} strokeWidth="4" />
          </g>
        ))}
      </>
    ),
    system: (
      <>
        <path d="M4 29h11l7-22 12 42 7-20h11" strokeWidth="4.2" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 56 56"
      width="56"
      height="56"
      className="toolIcon"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {icons[id]}
    </svg>
  );
}
