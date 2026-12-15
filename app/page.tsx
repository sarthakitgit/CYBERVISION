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
        !(e.target instanceof HTMLInputElement)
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
  const [query, setQuery] = useState("");
  const shown = tools.filter((t) =>
    [t.title, t.tags, t.caption]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  return (
    <main className="wrap home">
      <section className="hero">
        <div>
          <h1>Main Dashboard</h1>
          <p>Security tools for your network, files, and device.</p>
        </div>
        <img
          alt=""
          aria-hidden="true"
          src="/guardian.svg"
          width="560"
          height="210"
        />
      </section>
      <div className="sectionBar">
        <h2>Tools</h2>
        <SearchBox value={query} change={setQuery} placeholder="Search tools" />
      </div>
      <div className="toolGrid">
        {shown.map((t) => (
          <a className="tile" key={t.id} href={"#" + t.id} aria-label={t.title}>
            <span className="iconSquare">
              <ToolIcon id={t.id} />
            </span>
            <h3>{t.title}</h3>
            <p>{t.caption}</p>
          </a>
        ))}
      </div>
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
function Reports({ remove }: { remove: (id: string) => void }) {
  const { reports, prefs } = useContext(AppContext);
  const [query, setQuery] = useState(""),
    [opened, setOpened] = useState(""),
    [ask, setAsk] = useState("");
  const shown = reports.filter((r) =>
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
        <p>
          {prefs.remember
            ? "Saved on this browser only."
            : "New reports are kept in this tab until you reload."}{" "}
          Download a copy to keep it.
        </p>
      </div>
      {!reports.length ? (
        <section className="panel empty">
          <History size={40} />
          <h2>No saved reports</h2>
          <p>
            Choose “Save report” after running a tool to see the results here.
          </p>
          <a className="button primary" href="#dashboard">
            Explore tools
          </a>
        </section>
      ) : (
        <>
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
              Download {query ? "results" : "all"}
            </button>
          </div>
          {!shown.length && <p>No reports match this search.</p>}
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
                    {tool(r.type)?.title} · {new Date(r.date).toLocaleString()}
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
        </>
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
        <p>Preferences apply to this browser.</p>
      </div>
      <section className="panel">
        <h2>Monitoring</h2>
        <label className="setting">
          <div>
            <strong>Refresh interval</strong>
            <p>How often live performance readings update.</p>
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
      </section>
      <section className="panel">
        <h2>Privacy & storage</h2>
        {setting(
          "external",
          "Online lookups",
          "Allow IP, DNS, public URL records and optional breach checks. These run only when requested.",
        )}
        {setting(
          "remember",
          "Keep saved reports",
          "Store reports you save on this browser. Turning this off keeps existing reports until deleted.",
        )}
        <div className="setting">
          <div>
            <strong>
              {reports.length} saved{" "}
              {reports.length === 1 ? "report" : "reports"}
            </strong>
            <p>Anyone using this browser profile can view them.</p>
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
    </>
  );
}
function About() {
  return (
    <>
      <div className="pageHeading">
        <h1>About CYBERVISION</h1>
        <p>A collection of eight security tools for phones and computers.</p>
      </div>
      <section className="panel explain">
        <h2>
          <LockKeyhole />
          Private inputs
        </h2>
        <p>
          Files, passwords and imported logs are processed on your device. Only
          a five-character hash prefix goes to Have I Been Pwned if you choose a
          breach check. Passwords never appear in reports.
        </p>
        <h2>
          <Globe />
          Online checks
        </h2>
        <p>
          IP lookups use network metadata, IPWhois or ipapi.co. Public domain
          lookups use Google Public DNS. You can request an existing public
          record from urlscan.io. No new scan is submitted. Provider coverage
          varies.
        </p>
        <h2>
          <PanelTop />
          Device access
        </h2>
        <p>
          Browser charts measure this tab. Process &amp; Services Monitor can
          pair with the optional read-only local agent for actual OS readings or
          import a device report. Port Scanner can read a report or pair with
          the optional Python agent for TCP checks on this device (127.0.0.1).
          Monitoring requires explicit --monitor activation and supported
          permissions. Pairing ends when you leave the tool. Stop the agent in
          your terminal with Ctrl+C.
        </p>
        <h2>
          <Database />
          Local reports
        </h2>
        <p>
          Use Save report to keep a result in this browser. Reports can include
          addresses, filenames and process details. Review them before sharing.
          Clearing site data removes local reports.
        </p>
        <h2>
          <ShieldCheck />
          Reading results
        </h2>
        <p>
          A hash identifies content. A pattern match highlights something worth
          checking. Neither can establish whether a file or link is safe.
        </p>
      </section>
    </>
  );
}
export default function Page() {
  const [route, setRoute] = useState("dashboard"),
    [online, setOnline] = useState<boolean | null>(null);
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
        <header>
          <div className="wrap headerInner">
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
        </header>
        {route === "dashboard" ? (
          <Dashboard />
        ) : (
          <main
            className={
              "wrap detail" + (route === "ports" ? " portsDetail" : "")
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
                  <span className="iconSquare">
                    <ToolIcon id={route} />
                  </span>
                  <div>
                    <h1>{current.title}</h1>
                    <p>{current.intro}</p>
                  </div>
                </div>
                <Tool />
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
