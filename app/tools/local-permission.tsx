"use client";
import { useEffect, useRef, useState } from "react";
import {
  localPermission,
  requestLocalAccess,
  type LocalPermission,
} from "../../lib/local-ports";
export default function LocalPermissionHelp() {
  const [state, setState] = useState<LocalPermission>("unavailable");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    const update = () => {
      void localPermission().then((value) => {
        if (active) setState(value);
      });
    };
    update();
    window.addEventListener("focus", update);
    return () => {
      active = false;
      pending.current?.abort();
      pending.current = null;
      window.removeEventListener("focus", update);
    };
  }, []);
  async function requestAccess() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFeedback("");
    const timer = setTimeout(() => controller.abort(), 60000);
    let reached = false;
    let unexpected = false;
    try {
      // Start fetch directly in the click handler, without waiting for pairing.
      await requestLocalAccess(controller.signal);
      reached = true;
    } catch (error) {
      unexpected =
        error instanceof Error &&
        error.message.startsWith("Unexpected local response");
    } finally {
      clearTimeout(timer);
      const permission = await localPermission();
      if (pending.current === controller) {
        pending.current = null;
        setState(permission);
        setBusy(false);
        setFeedback(
          reached
            ? "Local endpoint responded. Enter your pairing code to verify and connect the agent."
            : permission === "denied"
              ? "Local access is blocked. In Chrome, open this site's permissions and allow local or loopback access."
              : controller.signal.aborted
                ? "Request timed out. Allow local access if prompted, then try again."
                : unexpected
                  ? "Unexpected local response. Start the CYBERVISION agent."
                  : "No local connection. Keep the agent running on this device and allow access if Chrome asks. If it still fails, use Import report.",
        );
      }
    }
  }
  const text =
    state === "granted"
      ? "Allowed by browser"
      : state === "denied"
        ? "Blocked by browser — check site settings"
        : state === "prompt"
          ? "Browser may ask when you request access"
          : "Permission status not exposed by this browser";
  return (
    <div className="localPermissionInfo">
      <strong>Local network access</strong>
      <p role="status">{text}</p>
      <p>
        Request access to the local agent before entering your pairing code. If
        Chrome asks for local network or loopback access, choose Allow for
        CYBERVISION. Notifications are not required.
      </p>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={requestAccess}
      >
        {busy ? "Waiting for browser…" : "Request Local Network Access"}
      </button>
      {feedback && <p role="status">{feedback}</p>}
      <details>
        <summary>Not seeing a permission prompt?</summary>
        <p>
          Open CYBERVISION directly in Chrome, tap the site information icon,
          and check Local Network Access or Loopback Network in site
          permissions, if available. Some browsers do not offer this permission.
          Keep the agent running on this device; no root, firewall changes or
          disabled browser security are required.
        </p>
        <button
          type="button"
          className="subtle"
          onClick={async () => setState(await localPermission())}
        >
          Check permission again
        </button>
      </details>
    </div>
  );
}
