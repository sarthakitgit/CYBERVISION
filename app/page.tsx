"use client";
import { useState, useEffect, useCallback, useContext, useRef } from "react";
import {
  Search,
  Moon,
  Sun,
  X,
  Download,
  ChevronLeft,
  LockKeyhole,
  ShieldCheck,
  History,
  Trash2,
  ChevronDown,
  PanelTop,
  Database,
  Globe,
  ArrowUpRight,
  GitFork,
  Menu,
} from "lucide-react";
import { tools, nav, tool, ToolIcon } from "./catalog";
import {
  AppContext,
  defaults,
  Result,
  download,
  type Entry,
  type Preferences,
  type Report,
} from "./common";
import { IpLookup, LinkCheck } from "./tools/network";
import Password from "./tools/password";
import Files from "./tools/files";
import Ports from "./tools/ports";
import { Processes, Logs, System } from "./tools/monitor";

const pages: Record<string, React.ComponentType> = {
  ip: IpLookup,
  url: LinkCheck,
  password: Password,
  files: Files,
  ports: Ports,
  processes: Processes,
  logs: Logs,
  system: System,
};
const storageKey = "cybervision-reports-v1",
  prefKey = "cybervision-preferences-v1";
const getRoute = () => {
  const id = location.hash.slice(1);
  return nav.some((v) => v.id === id) || tool(id) ? id : "dashboard";
};
function Nav({ active }: { active: string }) {
  return (
    <nav aria-label="Main">
      {nav.map((n) => (
        <a
          key={n.id}
          href={"#" + n.id}
          aria-current={active === n.id ? "page" : undefined}
        >
          <n.icon size={19} strokeWidth={2} />
          {n.title}
        </a>
      ))}
    </nav>
  );
}
function SearchBox({
  value,
  change,
  placeholder,
}: {
  value: string;
  change: (x: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !(
          e.target instanceof HTMLElement &&
          (e.target.matches("input, textarea, select") ||
            e.target.isContentEditable)
        )
      ) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <label className="search">
      <Search size={19} />
      <input
        ref={ref}
        value={value}
        onChange={(e) => change(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === "Escape") change("");
        }}
      />
      {value ? (
        <button
          className="plain"
          aria-label="Clear search"
          onClick={() => {
            change("");
            ref.current?.focus();
          }}
        >
          <X />
        </button>
      ) : (
        <kbd>/</kbd>
      )}
    </label>
  );
}
function Dashboard() {
  const { reports } = useContext(AppContext);
  const [query, setQuery] = useState("");
  const shown = tools.filter((t) =>
    [t.title, t.tags, t.caption]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  return (
    <main className="wrap home">
      <h1 className="dashboardTitle">Main Dashboard</h1>
      <div className="dashboardSearch">
        <SearchBox value={query} change={setQuery} placeholder="Search tools" />
      </div>
      <div className="toolGrid">
        {shown.map((t) => (
          <a className="tile" key={t.id} href={"#" + t.id} aria-label={t.title}>
            <span className="iconSquare">
              <ToolIcon id={t.id} />
            </span>
            <ArrowUpRight className="tileArrow" size={16} aria-hidden="true" />
            <h3>{t.title}</h3>
          </a>
        ))}
      </div>
      <a className="savedShortcut" href="#reports">
        <History size={21} />
        <strong>Saved reports</strong>
        <span>
          {reports.length} <ArrowUpRight size={16} />
        </span>
      </a>
      {!shown.length && (
        <section className="panel empty">
          <Search size={32} />
          <h2>No matching tools</h2>
          <button onClick={() => setQuery("")}>Show all tools</button>
        </section>
      )}
    </main>
  );
}
function localDate(value: string) {
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return [
    dt.getFullYear(),
    String(dt.getMonth() + 1).padStart(2, "0"),
    String(dt.getDate()).padStart(2, "0"),
  ].join("-");
}
function Reports({ remove }: { remove: (id: string) => void }) {
  const { reports, prefs } = useContext(AppContext);
  const [query, setQuery] = useState(""),
    [opened, setOpened] = useState(""),
    [ask, setAsk] = useState(""),
    [category, setCategory] = useState("all"),
    [date, setDate] = useState("");
  const shown = reports.filter(
    (r) =>
      (category === "all" || r.type === category) &&
      (!date || localDate(r.date) === date) &&
      (
        tool(r.type)?.title +
        " " +
        r.title +
        " " +
        Object.values(r.rows).join(" ")
      )
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  return (
    <>
      <div className="pageHeading">
        <h1>Reports History</h1>
      </div>
      {!reports.length ? (
        <section className="panel empty">
          <History size={40} />
          <h2>No saved reports</h2>
          <p>Save a result from any tool.</p>
          <a className="button primary" href="#dashboard">
            Explore tools
          </a>
        </section>
      ) : (
        <div className="reportWorkspace splitWorkspace">
          <section className="panel reportControls">
            <h2>Find reports</h2>
            <p>
              {prefs.remember
                ? "Saved on this browser."
                : "New reports stay in this tab."}
            </p>
            <div className="sectionBar">
              <SearchBox
                value={query}
                change={setQuery}
                placeholder="Search reports"
              />
              <button
                onClick={() => download(shown, "reports")}
                disabled={!shown.length}
              >
                <Download />
                Download{" "}
                {query || category !== "all" || date ? "results" : "all"}
              </button>
            </div>
            <div className="reportFilters">
              <label>
                Module
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="all">All modules</option>
                  {tools.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              {(category !== "all" || date || query) && (
                <button
                  onClick={() => {
                    setCategory("all");
                    setDate("");
                    setQuery("");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </section>
          <div className="reportList">
            {!shown.length && <p>No matching reports.</p>}
            {shown.map((r) => (
              <article className="saved" key={r.id}>
                <button
                  aria-expanded={r.id === opened}
                  onClick={() => setOpened(r.id === opened ? "" : r.id)}
                >
                  <ToolIcon id={r.type} />
                  <span>
                    {r.title}
                    <small>
                      {tool(r.type)?.title} ·{" "}
                      {new Date(r.date).toLocaleString()}
                    </small>
                  </span>
                  <ChevronDown />
                </button>
                {r.id === opened && (
                  <>
                    <Result item={r} saved />
                    <div className="actions">
                      {ask === r.id ? (
                        <>
                          <span>Delete this local report?</span>
                          <button
                            className="danger"
                            onClick={() => {
                              remove(r.id);
                              setAsk("");
                            }}
                          >
                            Delete
                          </button>
                          <button onClick={() => setAsk("")}>Cancel</button>
                        </>
                      ) : (
                        <button className="danger" onClick={() => setAsk(r.id)}>
                          <Trash2 />
                          Delete report
                        </button>
                      )}
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
function SettingsPage({
  update,
  clear,
}: {
  update: (prefs: Preferences) => void;
  clear: () => void;
}) {
  const { prefs, reports } = useContext(AppContext);
  const [confirm, ask] = useState(false);
  function setting(id: "remember" | "external", name: string, help: string) {
    return (
      <div className="setting">
        <div>
          <strong>{name}</strong>
          <p>{help}</p>
        </div>
        <button
          role="switch"
          aria-label={name}
          aria-checked={prefs[id]}
          onClick={() => update({ ...prefs, [id]: !prefs[id] })}
        >
          <span />
        </button>
      </div>
    );
  }
  return (
    <>
      <div className="pageHeading">
        <h1>Settings</h1>
      </div>
      <div className="splitWorkspace">
        <section className="panel">
          <h2>Monitoring</h2>
          <label className="setting">
            <div>
              <strong>Refresh interval</strong>
            </div>
            <select
              value={prefs.refresh}
              onChange={(e) =>
                update({ ...prefs, refresh: Number(e.target.value) })
              }
            >
              {[1, 2, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} sec
                </option>
              ))}
            </select>
          </label>
          <a className="button" href="#processes">
            Connection help
          </a>
        </section>
        <section className="panel">
          <h2>Privacy & storage</h2>
          {setting(
            "external",
            "Online lookups",
            "IP, DNS, public records and optional breach checks.",
          )}
          {setting(
            "remember",
            "Keep saved reports",
            "Keep new reports in this browser after reload.",
          )}
          <div className="setting">
            <div>
              <strong>
                {reports.length} saved{" "}
                {reports.length === 1 ? "report" : "reports"}
              </strong>
              <p>Visible to users of this browser profile.</p>
            </div>
            <button
              className="danger"
              disabled={!reports.length}
              onClick={() => ask(true)}
            >
              <Trash2 />
              Clear all
            </button>
          </div>
          {confirm && (
            <div className="actions">
              <span>Delete every report from this browser?</span>
              <button
                className="danger"
                onClick={() => {
                  clear();
                  ask(false);
                }}
              >
                Delete all
              </button>
              <button onClick={() => ask(false)}>Cancel</button>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
function About() {
  return (
    <>
      <div className="pageHeading">
        <h1>About CYBERVISION</h1>
      </div>
      <div className="splitWorkspace">
        <section className="panel">
          <div className="aboutIdentity">
            <img src="/favicon.svg" alt="" width="56" height="56" />
            <div>
              <h2>CYBERVISION 3.0</h2>
              <p>Developed by Sarthak Bijam</p>
            </div>
          </div>
          <div className="actions">
            <a
              className="button"
              href="https://github.com/sarthakitgit/CYBERVISION"
              target="_blank"
              rel="noreferrer"
            >
              <GitFork /> GitHub
            </a>
            <a className="button" href="https://cybervision-sepia.vercel.app">
              <Globe /> Website
            </a>
          </div>
        </section>
        <section className="panel explain">
          <h2>Privacy &amp; scope</h2>
          <p>Local file and password checks. Authorized device monitoring.</p>
          <details>
            <summary>Data sources and permissions</summary>
            <h2>
              <LockKeyhole />
              Private inputs
            </h2>
            <p>
              Files, passwords and imported logs are processed on your device.
              Only a five-character hash prefix goes to Have I Been Pwned if you
              choose a breach check. Passwords never appear in reports.
            </p>
            <h2>
              <Globe />
              Online checks
            </h2>
            <p>
              IP lookups use IPLocate when configured, or the legacy IPWhois
              provider. Domain and reverse DNS lookups use Google Public DNS.
              Intermediate results are cached temporarily in memory. Map tiles
              load from OpenStreetMap only when opened. Advanced country checks
              save a country baseline locally only after approval. You can
              request an existing public record from urlscan.io. No new scan is
              submitted. Optional URL intelligence checks configured reputation
              providers and traces public HEAD redirects. It shares the
              submitted URL; never submit private links or access tokens. Google
              Safe Browsing warnings are advisory. Provider coverage varies.
            </p>
            <h2>
              <PanelTop />
              Device access
            </h2>
            <p>
              Browser charts measure this tab. Process &amp; Services Monitor
              can pair with the optional read-only local agent for actual OS
              readings or import a device report. Port Scanner can read a report
              or pair with the optional Python agent for TCP checks on this
              device (127.0.0.1). Monitoring requires explicit --monitor
              activation and supported permissions. Pairing ends when you leave
              the tool. Stop the agent in your terminal with Ctrl+C.
            </p>
            <h2>
              <Database />
              Local reports
            </h2>
            <p>
              Use Save report to keep a result in this browser. Reports can
              include addresses, filenames and process details. Review them
              before sharing. Clearing site data removes local reports.
            </p>
            <h2>
              <ShieldCheck />
              Reading results
            </h2>
            <p>
              A hash identifies content. A pattern match highlights something
              worth checking. Neither can establish whether a file or link is
              safe.
            </p>
          </details>
        </section>
      </div>
    </>
  );
}
export default function Page() {
  const [route, setRoute] = useState("dashboard"),
    [online, setOnline] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [prefs, setPrefs] = useState(defaults),
    [reports, setReports] = useState<Report[]>([]);
  const [events, setEvents] = useState<Entry[]>([]),
    [toast, setToast] = useState("");
  const session = useRef(new Set<string>()),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useCallback((s: string) => {
    clearTimeout(timer.current);
    setToast(s);
    timer.current = setTimeout(() => setToast(""), 3000);
  }, []);
  const log = useCallback(
    (text: string, level = "Info") =>
      setEvents((list) =>
        [{ text, level, time: new Date().toLocaleTimeString() }, ...list].slice(
          0,
          250,
        ),
      ),
    [],
  );
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(prefKey) || "{}");
      setPrefs({
        ...defaults,
        ...p,
        refresh: [1, 2, 5, 10].includes(p.refresh)
          ? p.refresh
          : defaults.refresh,
      });
      const records = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(records))
        setReports(
          records.filter(
            (r) => r && tool(r.type) && r.rows && r.date && r.title,
          ),
        );
    } catch {
      notify("Browser storage is unavailable. You can still download results.");
    }
    const routeChanged = () => {
      const id = getRoute();
      setRoute(id);
      setMenuOpen(false);
      window.scrollTo(0, 0);
      const label = tool(id)?.title || nav.find((n) => n.id === id)?.title;
      document.title = label + " | CYBERVISION";
      log("Opened " + label);
    };
    const connection = () => {
      setOnline(navigator.onLine);
      log(
        navigator.onLine ? "Network connected" : "Network disconnected",
        navigator.onLine ? "Info" : "Warning",
      );
    };
    const visibility = () =>
      log(document.hidden ? "Tab hidden" : "Tab visible");
    const error = () => log("An application error occurred", "Error");
    connection();
    routeChanged();
    window.addEventListener("hashchange", routeChanged);
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("error", error);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("hashchange", routeChanged);
      window.removeEventListener("online", connection);
      window.removeEventListener("offline", connection);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("error", error);
    };
  }, [log, notify]);
  function update(next: Preferences) {
    setPrefs(next);
    try {
      localStorage.setItem(prefKey, JSON.stringify(next));
    } catch {
      notify("Preferences apply to this tab only.");
    }
  }
  function persist(next: Report[]) {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(next.filter((r) => !session.current.has(r.id))),
      );
      setReports(next);
      return true;
    } catch {
      notify("Could not update storage. Try downloading your results.");
      return false;
    }
  }
  function save(r: Report) {
    if (!prefs.remember) {
      session.current.add(r.id);
      setReports([r, ...reports]);
      notify("Saved in this tab");
      return true;
    }
    if (!persist([r, ...reports])) return false;
    log("Saved a " + tool(r.type)?.title + " report");
    notify("Saved to Reports");
    return true;
  }
  function remove(id?: string) {
    if (persist(id ? reports.filter((r) => r.id !== id) : []))
      notify(id ? "Report deleted" : "Reports cleared");
  }
  const current = tool(route),
    Tool = pages[route],
    active = current ? "dashboard" : route;
  return (
    <AppContext.Provider
      value={{
        prefs,
        save,
        reports,
        events,
        log,
        clearEvents: () => setEvents([]),
        notify,
      }}
    >
      <div className={"app" + (prefs.dark ? " dark" : "")}>
        <aside className="desktopSidebar">
          <a className="brand" href="#dashboard" aria-label="CYBERVISION home">
            <img src="/favicon.svg" alt="" width="32" height="34" />
            <span>
              CYBER<b>VISION</b>
            </span>
          </a>
          <a
            className="sideLink"
            href="#dashboard"
            aria-current={route === "dashboard" ? "page" : undefined}
          >
            <PanelTop size={19} /> Dashboard
          </a>

          {tools.map((t) => (
            <a
              key={t.id}
              className="sideLink"
              href={"#" + t.id}
              aria-current={route === t.id ? "page" : undefined}
            >
              <ToolIcon id={t.id} />
              <span>
                {(
                  {
                    processes: "Process & services",
                    logs: "Log detection",
                    system: "System monitoring",
                  } as Record<string, string>
                )[t.id] || t.title}
              </span>
            </a>
          ))}
          <span className="sideDivider" aria-hidden="true" />
          {nav
            .filter((n) => n.id !== "dashboard")
            .map((n) => (
              <a
                key={n.id}
                className="sideLink"
                href={"#" + n.id}
                aria-current={route === n.id ? "page" : undefined}
              >
                <n.icon size={19} />
                {n.title}
              </a>
            ))}
          <span className="sideVersion">Version 3.0</span>
        </aside>
        <header>
          <div className="wrap headerInner">
            <div className="desktopCrumb">Workspace</div>
            <a
              href="#dashboard"
              aria-label="CYBERVISION home"
              className="brand"
            >
              <img src="/favicon.svg" alt="" width="37" height="40" />
              <span>
                CYBER<b>VISION</b>
              </span>
            </a>
            <Nav active={active} />
            <div className="utilities">
              <button
                className="mobileMenu theme"
                aria-label="All tools"
                aria-expanded={menuOpen}
                aria-controls="mobile-tools"
                onClick={() => setMenuOpen((v) => !v)}
              >
                {menuOpen ? <X /> : <Menu />}
              </button>
              <span className={"status" + (online === false ? " offline" : "")}>
                <i />
                {online === null ? "Connecting" : online ? "Online" : "Offline"}
              </span>
              <button
                className="theme"
                aria-label={prefs.dark ? "Light mode" : "Dark mode"}
                title={prefs.dark ? "Light mode" : "Dark mode"}
                onClick={() => update({ ...prefs, dark: !prefs.dark })}
              >
                {prefs.dark ? <Sun /> : <Moon />}
              </button>
            </div>
          </div>
          {menuOpen && (
            <div id="mobile-tools" className="mobileTools">
              <a href="#dashboard" onClick={() => setMenuOpen(false)}>
                Dashboard
              </a>
              {tools.map((t) => (
                <a
                  key={t.id}
                  href={"#" + t.id}
                  onClick={() => setMenuOpen(false)}
                >
                  <ToolIcon id={t.id} />
                  {t.title}
                </a>
              ))}
            </div>
          )}
        </header>
        {route === "dashboard" ? (
          <Dashboard />
        ) : (
          <main
            className={
              "wrap detail detail-" +
              route +
              (route === "ports" ? " portsDetail" : "")
            }
            key={route}
          >
            <a className="back" href="#dashboard">
              <ChevronLeft size={17} />
              Dashboard
            </a>
            {current && (
              <>
                <div className="pageHeading toolHeading">
                  <h1>{current.title}</h1>
                </div>
                <div className={"toolWorkspace workspace-" + route}>
                  <Tool />
                </div>
              </>
            )}
            {route === "reports" && <Reports remove={remove} />}
            {route === "settings" && (
              <SettingsPage update={update} clear={() => remove()} />
            )}
            {route === "about" && <About />}
          </main>
        )}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
