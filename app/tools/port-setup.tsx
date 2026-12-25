"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, KeyRound, Plug, X } from "lucide-react";
import { friendly, Notice } from "../common";
import LocalPermissionHelp from "./local-permission";
import { pairAgent } from "../../lib/local-ports";

const platforms = ["Windows", "Mac / Linux", "Android"];
const filename = "cybervision_agent.py";

export default function PortSetup({
  close,
  onPair,
  scanAfter,
  ports,
  timeout,
  toImport,
}: {
  close: () => void;
  onPair: (code: string, seconds: number) => void;
  scanAfter: boolean;
  ports: string;
  timeout: number;
  toImport: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [platform, setPlatform] = useState(() =>
    /Android/i.test(navigator.userAgent)
      ? 2
      : /Windows/i.test(navigator.userAgent)
        ? 0
        : 1,
  );
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const launch = ["py ", "python3 ", "python "][platform] + filename;
  const dev = location.origin === "http://127.0.0.1:5173";
  const vercel = location.origin === "https://cybervision-sepia.vercel.app";
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      pending.current?.abort();
      el.close();
    };
  }, []);
  function command(value: string) {
    return (
      <div className="portCommand">
        <code>{value}</code>
        <button
          className="plain"
          aria-label={copied === value ? "Copied" : "Copy command"}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(value);
            } catch {
              setError("Clipboard unavailable. Select the command to copy it.");
            }
          }}
        >
          {copied === value ? <Check /> : <Copy />}
        </button>
      </div>
    );
  }
  async function connect() {
    if (busy) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const seconds = await pairAgent(code.trim(), controller.signal);
      if (!controller.signal.aborted) onPair(code.trim(), seconds);
    } catch (e) {
      setError(
        controller.signal.aborted
          ? "Connection timed out. Allow local access if prompted, check the agent and try again."
          : friendly(e),
      );
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="portSetup"
      aria-labelledby="port-setup-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="portRow">
        <h2 id="port-setup-title">
          <Plug size={22} />
          Connect local agent
        </h2>
        <button className="plain" onClick={close} aria-label="Close setup">
          <X />
        </button>
      </div>
      <p>
        Run the agent on the same device as this browser. It checks only this
        device’s IPv4 loopback address.
      </p>
      <div className="portSwitch" role="group" aria-label="Device platform">
        {platforms.map((name, i) => (
          <button
            key={name}
            aria-pressed={platform === i}
            onClick={() => setPlatform(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <ol>
        <li>
          <strong>Download the Python agent</strong>
          <p>
            {platform === 2
              ? "Use Termux with Python 3.9 or later. Save the file in a folder Termux can read."
              : "You’ll need Python 3.9 or later. No extra packages are required."}
          </p>
          <a className="button" href={"/" + filename} download={filename}>
            <Download />
            Download agent
          </a>{" "}
          <a
            className="textLink"
            href="https://github.com/sarthakitgit/CYBERVISION/blob/main/public/cybervision_agent.py"
            target="_blank"
            rel="noopener noreferrer"
          >
            View source
          </a>
        </li>
        <li>
          <strong>Start the agent</strong>
          <p>
            Open {["PowerShell", "a terminal", "Termux"][platform]} in the
            folder containing the file, run this command and keep the window
            open.
          </p>
          {command(launch + (dev ? " --dev" : vercel ? " --vercel" : ""))}
        </li>
        <li>
          <strong>
            <label htmlFor="port-pair-code">Enter your pairing code</label>
          </strong>
          <p>
            The agent displays a private code valid for 30 minutes. Press Ctrl+C
            in the terminal to stop the agent.
          </p>
          <LocalPermissionHelp />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connect();
            }}
          >
            <div className="portCode">
              <KeyRound size={18} />
              <input
                id="port-pair-code"
                type="password"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Paste pairing code"
                required
                maxLength={48}
                value={code}
                disabled={busy}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError("");
                }}
              />
            </div>
            <Notice>{error}</Notice>
            <button className="primary" disabled={busy || !code.trim()}>
              {busy
                ? "Waiting for local access…"
                : scanAfter
                  ? "Connect & start scan"
                  : "Connect agent"}
            </button>
          </form>
        </li>
      </ol>
      <details>
        <summary>Need listening-service inventory?</summary>
        <p>Install psutil, then start with <code>--listeners</code> to opt in to read-only TCP and UDP inventory.</p>
        {command(launch + (dev ? " --dev" : vercel ? " --vercel" : "") + " --listeners")}
        {command(launch + " --listener-report")}
      </details>
      <details>
        <summary>Can’t connect from your browser?</summary>
        <p>
          If your browser blocks local connections, you can check this device
          from the terminal. Run this command only if you have permission to
          check these ports.
        </p>
        {ports ? (
          command(launch + " --report " + ports + " --timeout " + timeout)
        ) : (
          <p>Correct the port range first.</p>
        )}
        <p>Copy the resulting table, then paste it into Import report.</p>
        <button className="subtle" onClick={toImport}>
          Import report
        </button>
      </details>
    </dialog>
  );
}
