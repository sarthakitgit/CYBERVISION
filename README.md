# CYBERVISION

CYBERVISION is a security dashboard for phones and computers. Look up IP addresses, inspect URLs, check password strength, verify file hashes, review port and process reports, analyze logs, and monitor browser performance in real time. Save reports locally or export them as JSON.

[Open the live dashboard](https://cybervision.giftedcamellia9.chatgpt.site)

Press `/` or use the search field to find a tool by name, task, or file format.

## Tools

| Module | What it does |
| --- | --- |
| IP Information | Look up an IPv4 or IPv6 address, resolve a public hostname or check your connection. Shows approximate location and network organization when available. |
| URL Detector | Inspect URL structure locally. Optional hostname-only lookups check DNS and existing public records. Import a matching HAR to trace a recorded response and redirects locally. |
| Port Scanner | Review states, services and versions in an existing text report or listening-socket list. It never probes hosts. |
| Password Checker | Estimate strength with zxcvbn, generate credentials with Web Crypto and optionally check a five-character hash prefix against Pwned Passwords. |
| Process & Services Monitor | See tab activity and parse Android, Linux and Windows process and service listings. It cannot change other apps. |
| File Analysis | Compute SHA-256, SHA-512, MD5, SHA-1, a four-word fingerprint and entropy. Compare a checksum and identify common file signatures. Files up to 200 MB are read in chunks. |
| Real-Time Log Detection | Filter live app events or classify imported log lines. Follow a local text file in browsers that support the File System Access API. |
| Real-Time System Monitoring | Measure round trips to this site, animation frames and browser heap where exposed. Import device snapshots for OS-level metrics. |

Reports History stores selected results in the current browser. Use the moon or sun button in the header to switch themes. Settings controls the refresh interval, online lookups and report storage. About explains the limits of each type of result.

## Getting started

Use Node.js 22.13 or later and npm. Use the local address printed by the development server.

```sh
npm ci
npm run dev
```

To check the application and build its Cloudflare Worker and static assets, run

```sh
npm test
npm run typecheck
npm run build
npm start
```

The interface uses React and TypeScript with Vinext. The Worker entry is in `worker/index.ts`. The production build requires the Worker for the telemetry and network routes. This portable repository runs independently of the hosted site's deployment configuration. It contains no provider keys.

## Try it

1. Open File Analysis and select a file you own. Compare the computed SHA-256 with the checksum from a trusted publisher.
2. In Real-Time Log Detection, paste the following three example events. The security entry records an allowed action.
   
   ```text
   [INFO] App started
   [SECURITY] avc: granted read
   [WARNING] Temporary connection timeout
   ```
3. Save the summary, open Reports and export it as JSON. Only totals are kept for log reports.

## Privacy and limits

- Passwords, raw logs, HAR files and selected file content are processed locally. An optional breach query sends a padded range request to [Pwned Passwords](https://haveibeenpwned.com/Passwords). A missing match does not prove safety.
- A URL check does not open the destination. Public lookups use [Google Public DNS](https://developers.google.com/speed/public-dns/docs/doh/json) and recent [urlscan.io](https://urlscan.io/docs/search/) records. Exact URL matching happens locally. Recorded HTTP status is historical. Categories are heuristic.
- IP metadata comes from host request metadata, [IPWhois](https://ipwhois.io/documentation) or [ipapi.co](https://ipapi.co/api/). Third-party data can be missing or rate limited. Browser connection type refers to this device only.
- Saved reports can contain identifiers, filenames, paths and process or service names. Treat them as private. Export only what you intend to share. There is no user database or cloud report sync.
- Log and system text imports accept up to 2 MB. The visible log list keeps the most recent 1,000 entries. A following session reads the latest 2 MB. OS reports are snapshots. Browser measurements are scoped to the active page and available browser APIs.
- A file fingerprint is useful for matching bytes. MD5 and SHA-1 are included for compatibility only. File signatures, strings and entropy are clues, not malware verdicts.

## Project structure

- `app/` contains the dashboard, navigation, preferences and tool screens.
- `lib/` contains parsers, hash calculations, the file worker and password logic.
- `worker/` handles the first-party latency check and fixed-host IP, DNS and public record requests.
- `tests/` contains deterministic checks. External services are mocked in the test suite.

The interface uses Lucide icons and a self-hosted Inter font under its included license. The standard Humanhash vocabulary comes from the public-domain humanhash package. File digests use @noble/hashes.

