#!/usr/bin/env python3
"""CYBERVISION local TCP checks and optional read-only monitoring. Use Python 3.9+ on a device you administer."""

import argparse
import hmac
import json
import re
import secrets
import socket
import sys
import os
import platform
import subprocess
import shutil
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SITE = "https://cybervision.giftedcamellia9.chatgpt.site"
VERCEL_SITE = "https://cybervision-sepia.vercel.app"
BIND = "127.0.0.1"
PORT = 48731
TIMEOUTS = (500, 1000, 2000, 3000, 5000)
CODE_LIFETIME = 1800
INTERVAL = 0.025
ROUTES = {"/v1/pair", "/v1/scan", "/v1/stop", "/v1/monitor", "/v1/listeners"}


def listener_snapshot(ps):
    """Read local socket metadata only; never connect to another host."""
    rows = []
    for entry in ps.net_connections(kind="inet"):
        if not entry.laddr or entry.type not in (socket.SOCK_STREAM, socket.SOCK_DGRAM):
            continue
        tcp = entry.type == socket.SOCK_STREAM
        if tcp and entry.status != ps.CONN_LISTEN:
            continue
        ip, port = entry.laddr[:2]
        if not 1 <= port <= 65535:
            continue
        pid = entry.pid if entry.pid is not None and entry.pid >= 0 else None
        rows.append({"address": str(ip)[:80], "port": port,
                     "protocol": "TCP" if tcp else "UDP",
                     "pid": pid, "process": None})
    rows.sort(key=lambda r: (r["protocol"], r["port"], r["address"], r["pid"] or 0))
    names = {}
    for row in rows[:1024]:
        pid = row["pid"]
        if pid is not None:
            if pid not in names:
                try:
                    names[pid] = ps.Process(pid).name()[:120]
                except (ps.Error, OSError):
                    names[pid] = None
            row["process"] = names[pid]
    return {"version": 1, "at": int(time.time() * 1000),
            "platform": platform.system()[:80], "truncated": len(rows) > 1024,
            "rows": rows[:1024]}


def parse_ports(spec):
    """Validate before expanding ranges and de-duplicate in input order."""
    if not isinstance(spec, str) or len(spec) > 256:
        raise ValueError("Use at most 256 characters.")
    ports = {}
    for part in spec.split(","):
        match = re.fullmatch(r"([0-9]{1,5})(?: *- *([0-9]{1,5}))?", part.strip())
        if not match:
            raise ValueError("Use comma-separated TCP ports or ranges.")
        start, end = int(match[1]), int(match[2] or match[1])
        if not 1 <= start <= end <= 65535:
            raise ValueError("Use ascending ports from 1 to 65535.")
        if end - start >= 1024:
            raise ValueError("Use up to 1024 ports per scan.")
        ports.update(dict.fromkeys(range(start, end + 1)))
        if len(ports) > 1024:
            raise ValueError("Use up to 1024 ports per scan.")
    return list(ports)


def check_port(port, timeout):
    """Only check IPv4 loopback. Never accept a host or send a payload."""
    start = time.monotonic()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout / 1000)
            sock.connect(("127.0.0.1", port))
        state = "open"
    except ConnectionRefusedError:
        state = "closed"
    except (TimeoutError, socket.timeout):
        state = "timeout"
    except OSError:
        state = "error"
    elapsed = round((time.monotonic() - start) * 1000, 2)
    try:
        service = socket.getservbyport(port, "tcp")
    except (OSError, AttributeError):
        service = ""
    return {"port": port, "state": state, "service": service, "ms": elapsed}


class Monitor:
    """Read-only, bounded telemetry. No command-line arguments or usernames collected."""
    def __init__(self, psutil):
        self.ps = psutil
        self.android = sys.platform == "android" or bool(os.environ.get("ANDROID_ROOT"))
        self.system = "Android / Termux" if self.android else platform.system()
        self.previous = {}
        self.service_cache = None
        self.service_time = 0

    def services(self):
        if self.service_cache is not None and time.monotonic() - self.service_time < 10:
            return self.service_cache
        rows = []
        scope = "Unavailable on this platform"
        try:
            if self.android:
                scope = "Android restricts other applications' service information"
            elif sys.platform == "win32":
                scope = "Windows services visible to this account"
                for service in self.ps.win_service_iter():
                    try:
                        rows.append({"name": service.display_name()[:160],
                                     "state": service.status(), "startup": service.start_type()})
                    except (self.ps.Error, OSError):
                        continue
            elif sys.platform.startswith("linux") and shutil.which("systemctl"):
                scope = "Loaded systemd units (startup type not queried)"
                result = subprocess.run(
                    ["systemctl", "list-units", "--type=service", "--all", "--no-pager", "--no-legend", "--plain"],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=3,
                    encoding="utf-8", errors="replace", env={**os.environ, "LC_ALL": "C", "SYSTEMD_PAGER": "cat"})
                if result.returncode != 0:
                    scope = "systemd is not accessible on this device"
                else:
                    for line in result.stdout.splitlines():
                        parts = line.split(None, 4)
                        if len(parts) >= 4:
                            rows.append({"name": parts[0][:160], "state": parts[2], "startup": None})
            elif sys.platform == "darwin" and shutil.which("launchctl"):
                scope = "launchd jobs visible in the agent's session"
                result = subprocess.run(["launchctl", "list"], stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, text=True, timeout=3, encoding="utf-8", errors="replace")
                if result.returncode != 0:
                    scope = "launchd information unavailable"
                else:
                    for line in result.stdout.splitlines()[1:]:
                        parts = line.split(None, 2)
                        if len(parts) == 3:
                            rows.append({"name": parts[2][:160], "state": "running" if parts[0].isdigit() else "not running", "startup": None})
        except (OSError, subprocess.SubprocessError, self.ps.Error, AttributeError, NotImplementedError):
            scope = "Service information unavailable or permission restricted"
        self.service_cache = {"scope": scope, "count": len(rows) if rows else None,
                              "rows": rows[:500], "truncated": len(rows) > 500}
        self.service_time = time.monotonic()
        return self.service_cache

    def collect(self):
        ps = self.ps
        cpu = memory = uptime = frequency = logical = None
        cores = []
        try:
            # Blocking interval is independent of HTTP handler thread; never use a first zero.
            all_cores = ps.cpu_percent(interval=0.2, percpu=True)
            cores = all_cores[:256]
            if all_cores:
                cpu = round(sum(all_cores) / len(all_cores), 1)
            logical = ps.cpu_count()
        except (ps.Error, OSError, NotImplementedError, AttributeError, RuntimeError, ValueError):
            pass
        try:
            m = ps.virtual_memory()
            memory = {"total": m.total, "available": m.available, "percent": m.percent}
        except (ps.Error, OSError, NotImplementedError, AttributeError, RuntimeError, ValueError):
            pass
        try:
            uptime = max(0, int(time.time() - ps.boot_time()))
        except (ps.Error, OSError, NotImplementedError, AttributeError, RuntimeError, ValueError):
            pass
        try:
            f = ps.cpu_freq()
            if f and f.current > 0:
                frequency = round(f.current)
        except (ps.Error, OSError, NotImplementedError, AttributeError, RuntimeError, ValueError):
            pass
        rows, current = [], {}
        count = denied = 0
        now = time.monotonic()
        try:
            for proc in ps.process_iter(["pid", "name", "status", "create_time", "cpu_times", "memory_info"], ad_value=None):
                count += 1
                try:
                    i = proc.info
                    if not i["name"]:
                        denied += 1
                        continue
                    key = (i["pid"], i["create_time"])
                    usage = None
                    if i["cpu_times"] is not None and i["create_time"] is not None:
                        total = i["cpu_times"].user + i["cpu_times"].system
                        current[key] = (now, total)
                        old = self.previous.get(key)
                        if old and logical and now > old[0] and total >= old[1]:
                            usage = round(min(100, (total - old[1]) / (now - old[0]) / logical * 100), 1)
                    rows.append({"pid": i["pid"], "name": i["name"][:160],
                                 "state": i["status"] or None, "cpu": usage,
                                 "rss": i["memory_info"].rss if i["memory_info"] else None,
                                 "uptime": max(0, int(time.time() - i["create_time"])) if i["create_time"] else None})
                except (ps.Error, OSError, KeyError):
                    denied += 1
        except (ps.Error, OSError, AttributeError, NotImplementedError):
            denied += 1
        self.previous = current
        rows.sort(key=lambda r: (r["cpu"] or 0, r["rss"] or 0), reverse=True)
        return {"version": 1, "at": int(time.time() * 1000), "platform": self.system,
                "scope": "Permission-limited Android view" if self.android else "Local OS, account-visible processes",
                "cpu": cpu, "cores": cores, "logical": logical, "mhz": frequency,
                "uptime": uptime, "memory": memory, "process_count": count,
                "denied": denied, "processes": rows[:500], "truncated": len(rows) > 500,
                "services": self.services()}


class Agent(ThreadingHTTPServer):
    """One scan at a time. Keep the short-lived pairing code in memory."""
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self, origin=SITE, port=PORT, monitor=None, listeners=None):
        super().__init__((BIND, port), Handler)
        self.origin = origin
        self.code = secrets.token_urlsafe(18)
        self.expires = time.monotonic() + CODE_LIFETIME
        self.lock = threading.Lock()
        self.active = None
        self.next_scan = 0.0
        self.monitor = monitor
        self.monitor_lock = threading.Lock()
        self.next_monitor = 0.0
        self.listeners = listeners
        self.listener_lock = threading.Lock()
        self.next_listener = 0.0

    def get_request(self):
        client, address = super().get_request()
        client.settimeout(5)
        return client, address


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        # Do not log requests or secrets.
        pass

    def allowed(self):
        return (
            self.headers.get_all("Host") == [f"{BIND}:{self.server.server_port}"]
            and self.headers.get_all("Origin") == [self.server.origin]
            and self.path in ROUTES
        )

    def reply(self, status, body=None, stream=False):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        if self.allowed():
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Vary", "Origin")
            if self.command == "OPTIONS":
                self.send_header("Access-Control-Allow-Methods", "POST")
                self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
                if self.headers.get("Access-Control-Request-Private-Network") == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Type", "application/x-ndjson" if stream else "application/json")
        self.end_headers()
        if body is not None:
            self.event(body)

    def event(self, data):
        self.wfile.write((json.dumps(data) + "\n").encode("utf-8"))
        self.wfile.flush()

    def do_OPTIONS(self):
        if not self.allowed() or self.headers.get("Access-Control-Request-Method") != "POST":
            return self.reply(403)
        self.reply(204)

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        agent = self.server
        auth = self.headers.get("Authorization", "")
        if (not auth.isascii() or not hmac.compare_digest(auth, "Bearer " + agent.code)
                or time.monotonic() >= agent.expires):
            return self.reply(401)
        if (self.headers.get_content_type() != "application/json"
                or "Transfer-Encoding" in self.headers
                or len(self.headers.get_all("Content-Length", [])) != 1):
            return self.reply(415)
        try:
            length = int(self.headers["Content-Length"])
            if not 1 <= length <= 1024:
                return self.reply(413)
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(data, dict):
                return self.reply(400)
            if self.path == "/v1/pair":
                if data:
                    return self.reply(400)
                return self.reply(200, {"agent": "cybervision-local-v1",
                                        "seconds": max(0, int(agent.expires - time.monotonic()))})
            if self.path == "/v1/monitor":
                if data != {"authorized": True} or data.get("authorized") is not True:
                    return self.reply(400)
                if agent.monitor is None:
                    return self.reply(403, {"error": "Monitoring is not enabled"})
                if not agent.monitor_lock.acquire(blocking=False):
                    return self.reply(429)
                try:
                    if time.monotonic() < agent.next_monitor:
                        return self.reply(429)
                    agent.next_monitor = time.monotonic() + 1
                    try:
                        result = agent.monitor.collect()
                    except (OSError, RuntimeError, ValueError, NotImplementedError):
                        return self.reply(503, {"error": "Monitoring data unavailable"})
                    if time.monotonic() >= agent.expires:
                        return self.reply(401)
                    return self.reply(200, result)
                finally:
                    agent.monitor_lock.release()
            if self.path == "/v1/listeners":
                if set(data) != {"authorized"} or data.get("authorized") is not True:
                    return self.reply(400)
                if agent.listeners is None:
                    return self.reply(403, {"error": "Listener inventory is not enabled"})
                if not agent.listener_lock.acquire(blocking=False):
                    return self.reply(429)
                try:
                    if time.monotonic() < agent.next_listener:
                        return self.reply(429)
                    agent.next_listener = time.monotonic() + 2
                    try:
                        result = listener_snapshot(agent.listeners)
                    except (agent.listeners.Error, OSError, RuntimeError, NotImplementedError):
                        return self.reply(503, {"error": "Socket inventory unavailable"})
                    if time.monotonic() >= agent.expires:
                        return self.reply(401)
                    return self.reply(200, result)
                finally:
                    agent.listener_lock.release()
            job = data.get("id")
            if not isinstance(job, str) or not re.fullmatch("[a-f0-9-]{36}", job):
                return self.reply(400)
            if self.path == "/v1/stop":
                if set(data) != {"id"}:
                    return self.reply(400)
                with agent.lock:
                    if agent.active and agent.active[0] == job:
                        agent.active[1].set()
                return self.reply(204)
            if (set(data) != {"id", "ports", "timeout", "authorized"}
                    or data["authorized"] is not True
                    or type(data["timeout"]) is not int or data["timeout"] not in TIMEOUTS):
                return self.reply(400)
            ports = parse_ports(data["ports"])
        except (ValueError, RecursionError):
            return self.reply(400)

        stop = threading.Event()
        with agent.lock:
            if agent.active or time.monotonic() < agent.next_scan:
                return self.reply(429)
            agent.active = (job, stop)
        try:
            self.reply(200, stream=True)
            for port in ports:
                if stop.is_set() or time.monotonic() >= agent.expires:
                    return
                result = check_port(port, data["timeout"])
                if stop.is_set():
                    return
                self.event(result)
                if stop.wait(INTERVAL):
                    return
            self.event({"done": len(ports)})
        except OSError:
            # Stop checks if the client disconnected.
            pass
        finally:
            with agent.lock:
                agent.active = None
                agent.next_scan = time.monotonic() + 0.5


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", metavar="PORTS",
                        help="Check this device and print a table for Import report.")
    parser.add_argument("--timeout", type=int, choices=TIMEOUTS, default=2000,
                        help="Timeout in milliseconds for --report.")
    origin_group = parser.add_mutually_exclusive_group()
    origin_group.add_argument("--vercel", action="store_true",
                              help="Pair only with cybervision-sepia.vercel.app.")
    origin_group.add_argument("--dev", action="store_true",
                        help="Pair only with local CYBERVISION development on 127.0.0.1:5173.")
    parser.add_argument("--monitor", action="store_true",
                        help="Explicitly enable read-only CPU, memory, process and service monitoring (requires psutil).")
    parser.add_argument("--snapshot", action="store_true", help="Print one read-only JSON device snapshot without starting a server (requires psutil).")
    parser.add_argument("--listeners", action="store_true", help="Enable read-only local TCP/UDP socket inventory (requires psutil).")
    parser.add_argument("--listener-report", action="store_true", help="Print a local listener snapshot as JSON without starting a server.")
    args = parser.parse_args()
    if args.listener_report and (args.report is not None or args.snapshot or args.monitor or args.listeners):
        parser.error("--listener-report must be used by itself")
    if args.listener_report or args.listeners:
        try:
            import psutil
        except (ImportError, OSError):
            sys.exit("Listener inventory requires psutil. Install with python -m pip install psutil.")
        if args.listener_report:
            try:
                print(json.dumps(listener_snapshot(psutil)), flush=True)
            except (psutil.Error, OSError, RuntimeError, NotImplementedError):
                sys.exit("Socket inventory unavailable with this account or OS.")
            return
    if args.snapshot and (args.monitor or args.report is not None):
        parser.error("--snapshot cannot be combined with --monitor or --report")
    if args.report is not None:
        try:
            ports = parse_ports(args.report)
        except ValueError as error:
            parser.error(str(error))
        print("PORT STATE SERVICE DETAILS", flush=True)
        for port in ports:
            row = check_port(port, args.timeout)
            print(f"{port}/tcp {row['state']} {row['service'] or '-'} {row['ms']:.2f} ms", flush=True)
            time.sleep(INTERVAL)
        return
    monitor = None
    if args.monitor or args.snapshot:
        try:
            import psutil
            monitor = Monitor(psutil)
        except (ImportError, OSError):
            sys.exit("Monitoring requires psutil. Install with python -m pip install psutil; on restricted devices use Import report.")
    if args.snapshot:
        print(json.dumps(monitor.collect()), flush=True)
        return
    try:
        agent = Agent("http://127.0.0.1:5173" if args.dev else VERCEL_SITE if args.vercel else SITE, monitor=monitor, listeners=psutil if args.listeners else None)
    except OSError:
        sys.exit("Cannot start on 127.0.0.1:48731. Check whether the agent is already running.")
    with agent:
        print(f"CYBERVISION | Local checks on this device only\n"
              f"Open {agent.origin}/#{'processes' if monitor else 'ports'} on this device. Choose Connect agent.\n"
              f"Private pairing code (30 minutes): {agent.code}\n"
              "Keep this window open. Press Ctrl+C to stop.", flush=True)
        agent.timeout = 0.5
        while time.monotonic() < agent.expires:
            agent.handle_request()
        print("Session expired. Run again for a new code.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nAgent stopped.", file=sys.stderr)
