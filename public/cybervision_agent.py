#!/usr/bin/env python3
"""CYBERVISION local TCP checks. Use Python 3.9+ on a device you administer."""

import argparse
import hmac
import json
import re
import secrets
import socket
import sys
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
ROUTES = {"/v1/pair", "/v1/scan", "/v1/stop"}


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


class Agent(ThreadingHTTPServer):
    """One scan at a time. Keep the short-lived pairing code in memory."""
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self, origin=SITE, port=PORT):
        super().__init__((BIND, port), Handler)
        self.origin = origin
        self.code = secrets.token_urlsafe(18)
        self.expires = time.monotonic() + CODE_LIFETIME
        self.lock = threading.Lock()
        self.active = None
        self.next_scan = 0.0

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
    args = parser.parse_args()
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
    try:
        agent = Agent("http://127.0.0.1:5173" if args.dev else VERCEL_SITE if args.vercel else SITE)
    except OSError:
        sys.exit("Cannot start on 127.0.0.1:48731. Check whether the agent is already running.")
    with agent:
        print(f"CYBERVISION | Local TCP checks on this device only\n"
              f"Open {agent.origin}/#ports on this device. Choose Connect agent.\n"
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
