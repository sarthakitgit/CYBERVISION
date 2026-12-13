"use client";
import { useState, useContext, useRef, useEffect } from "react";
import {
  Eye,
  EyeOff,
  Copy,
  ShieldCheck,
  RefreshCw,
  Check,
  X,
} from "lucide-react";
import { AppContext, Notice } from "../common";
import { generate, passphrase, breachCheck } from "../../lib/passwords";

export default function Password() {
  const { prefs, notify } = useContext(AppContext);
  const [value, change] = useState(""),
    [visible, show] = useState(false),
    [length, setLength] = useState(24);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [rating, rate] = useState<{ score: number; advice: string }>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!value) return;
    let alive = true;
    const t = setTimeout(() => {
      import("../../lib/strength")
        .then(({ evaluate }) => {
          if (alive) rate(evaluate(value));
        })
        .catch(() => {
          if (alive) setError("Could not load strength estimates.");
        });
    }, 150);
    return () => {
      clearTimeout(t);
      alive = false;
    };
  }, [value]);
  function edit(v: string) {
    controller.current?.abort();
    controller.current = null;
    change(v);
    rate(undefined);
    setMessage("");
    setError("");
    setBusy(false);
  }
  async function check() {
    const job = new AbortController();
    controller.current = job;
    setBusy(true);
    setMessage("");
    const t = setTimeout(() => job.abort(), 10000);
    try {
      const n = await breachCheck(value, job.signal);
      if (job === controller.current)
        setMessage(
          n > 0
            ? "Found in breach data " +
                n.toLocaleString() +
                " times. Avoid this password."
            : "No match in this dataset. Use a unique password for each account.",
        );
    } catch {
      if (job === controller.current)
        setMessage(
          "Breach check unavailable. Local strength checks still work.",
        );
    } finally {
      clearTimeout(t);
      if (job === controller.current) setBusy(false);
    }
  }
  const features: [string, boolean][] = [
    ["Lowercase", /[a-z]/.test(value)],
    ["Uppercase", /[A-Z]/.test(value)],
    ["Number", /\d/.test(value)],
    ["Symbol", /[^a-zA-Z0-9\s]/.test(value)],
  ];
  return (
    <>
      <section className="panel">
        <h2>Check strength</h2>
        <div className="secret">
          <input
            type={visible ? "text" : "password"}
            value={value}
            placeholder="Enter a sample password"
            aria-label="Sample password"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            maxLength={256}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className="plain"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        <div className="meter">
          {[0, 1, 2, 3, 4].map((i) => (
            <i
              key={i}
              style={{
                background:
                  rating && rating.score >= i
                    ? ["#e05355", "#e68330", "#dba421", "#23a67d", "#0b956b"][
                        rating.score
                      ]
                    : undefined,
              }}
            />
          ))}
        </div>
        <div className="sectionBar">
          <strong aria-live="polite">
            {rating
              ? ["Very weak", "Weak", "Fair", "Strong", "Very strong"][
                  rating.score
                ]
              : value
                ? "Checking locally…"
                : "Strength estimate"}
          </strong>
          <span className="hint">{[...value].length} characters</span>
        </div>
        {value && (
          <div className="features">
            {features.map(([name, ok]) => (
              <span key={name}>
                {ok ? <Check size={16} /> : <X size={16} />} {name}
              </span>
            ))}
          </div>
        )}
        <p>
          {rating?.advice ||
            "Use a long, unique password and a password manager."}{" "}
          {value.length > 128
            ? "Only the first 128 characters are scored."
            : ""}
        </p>
        <div className="actions">
          {prefs.external && (
            <button onClick={check} disabled={!value || busy}>
              <ShieldCheck />
              {busy ? "Checking…" : "Check known breaches"}
            </button>
          )}
          {value && (
            <>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(value);
                    notify("Copied to clipboard");
                  } catch {
                    notify("Clipboard unavailable");
                  }
                }}
              >
                <Copy />
                Copy
              </button>
              <button
                className="subtle"
                onClick={() => {
                  edit("");
                  show(false);
                }}
              >
                Clear
              </button>
            </>
          )}
        </div>
        {message && (
          <p role="status">
            <strong>{message}</strong>
          </p>
        )}
        <Notice>{error}</Notice>
        <p>
          {prefs.external
            ? "Only when you select the breach check, the first five characters of the SHA-1 hash go to Have I Been Pwned. The password stays here."
            : "Online breach checks are off in Settings."}{" "}
          Nothing from this tool is saved in reports.
        </p>
      </section>
      <section className="panel">
        <h2>Generator</h2>
        <label className="range">
          Password length <strong>{length}</strong>
          <input
            type="range"
            min="16"
            max="64"
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
          />
        </label>
        <div className="actions">
          <button
            className="primary"
            onClick={() => {
              edit(generate(length));
              show(true);
            }}
          >
            <RefreshCw />
            Generate password
          </button>
          <button
            onClick={() => {
              edit(passphrase());
              show(true);
            }}
          >
            Generate passphrase
          </button>
        </div>
        <p>
          A new password or ten-word passphrase replaces the value above and is
          shown on screen.
        </p>
      </section>
    </>
  );
}
