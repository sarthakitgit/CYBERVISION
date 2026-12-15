"use client";
import { useEffect, useState } from "react";
import { localPermission, type LocalPermission } from "../../lib/local-ports";
export default function LocalPermissionHelp() {
  const [state, setState] = useState<LocalPermission>("unavailable");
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
      window.removeEventListener("focus", update);
    };
  }, []);
  const text =
    state === "granted"
      ? "Allowed by browser"
      : state === "denied"
        ? "Blocked by browser — check site settings"
        : state === "prompt"
          ? "Browser may ask when connecting"
          : "Permission status not exposed by this browser";
  return (
    <div className="localPermissionInfo">
      <strong>Local network access</strong>
      <p role="status">{text}</p>
      <p>
        Choose Connect agent to request access to this device only. If Chrome
        asks for local network or loopback access, choose Allow for CYBERVISION.
        Notifications are not required.
      </p>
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
