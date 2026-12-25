# CYBERVISION 3.0

CYBERVISION is a security dashboard for phones and computers. Look up IP addresses, inspect URLs, check password strength, calculate file hashes, review port and process reports, analyze logs, and monitor browser performance in real time. Save reports locally or download them as JSON.

[Open the live dashboard](https://cybervision-sepia.vercel.app)

Press `/` or use the search field to find a tool by name, task, or file format.

## Tools

| Module | What it does |
| --- | --- |
| IP Information | Look up an IPv4 or IPv6 address, resolve a public hostname or check your connection. Shows country, region, city, approximate coordinates, ISP and timezone when available. |
| URL Detector | Inspect URL structure locally, optionally check existing public records, or opt into Tier 1 reputation, domain age and public HEAD redirect tracing. |
| Port Scanner | Pair the optional Python agent for local TCP checks, filter live results and save reports. You can also import an existing port table or listening-socket list. |
| Password Checker | Estimate strength with zxcvbn, generate credentials with Web Crypto and optionally check a five-character hash prefix against Pwned Passwords. |
| Process & Services Monitor | Pair the opt-in read-only agent for CPU, RAM, processes and available services, or import device reports. It cannot change other apps. |
| File Analysis | Compute SHA-256, SHA-512, MD5, SHA-1, a four-word fingerprint and entropy. Identify common file signatures. Files up to 200 MB are read in chunks. |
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

The interface uses React and TypeScript with Vinext. The Worker entry is in `worker/index.ts`. The Cloudflare production build uses the Worker for telemetry and network routes; Vercel uses Next.js route handlers. This portable repository runs independently of the hosted site's deployment configuration. It contains no provider keys.

## Check this device’s ports

1. Open [Port Scanner](https://cybervision-sepia.vercel.app/#ports) on the computer or Android phone you administer. Choose **Connect agent** and download [cybervision_agent.py](public/cybervision_agent.py). **View sample results** works without Python and displays labeled examples.
2. Open a terminal in the download folder. With Python 3.9 or later, run `py cybervision_agent.py --vercel` on Windows, `python3 cybervision_agent.py --vercel` on Linux or macOS, or `python cybervision_agent.py --vercel` in Android Termux. No extra Python packages are required. Leave the terminal open.
3. Enter the private code from that terminal in **Connect agent** on the same device. The agent listens only on `127.0.0.1:48731`. Its code expires after 30 minutes. The page keeps the code in memory and clears it on disconnect or when leaving the tool. Ctrl+C stops the agent.
4. Choose up to 1,024 distinct ports, for example `80, 443, 8000-8003`, and a timeout. Confirm authorization and press **Start scan**. Select a count to filter the table. Stop a running scan to keep the readings so far. **Save report** stores a result in Reports History. **Download** saves a JSON file.
5. If your browser blocks pairing, open **Can’t connect from your browser?** in setup for a terminal command using your chosen ports. Copy the output into **Import report** and choose **Review results**. This tab also accepts UTF-8 text and CSV files up to 2 MB.

The agent checks only TCP on the same device’s IPv4 loopback address. It accepts no target address. An accepted connection is open, a refusal is closed, and a timeout or connection error is uncertain. Service names are port-based hints. The test cannot establish external reachability or verify software versions. Imported reports retain their original state labels, including filtered.

### Port Intelligence Toolkit

- **Scan:** existing loopback TCP checks, search, sorting and status filters; save reports or download JSON, CSV and PDF.
- **Listeners:** optionally install `psutil` (`python -m pip install psutil`), download the updated agent and launch it with `--vercel --listeners`. Pair, confirm read authorization and refresh. The read-only inventory shows account-visible TCP listening and UDP bound sockets, local address, binding scope, process name and PID when available. It never probes UDP, sends service payloads, collects remote peer addresses, or changes services/firewall rules. Android/macOS permissions can restrict or prevent enumeration; no elevation is required or requested. All-interface bindings do not establish external reachability.
- **Browser fallback:** run the same agent file with `--listener-report` (requires psutil), copy its JSON into the Listeners import panel. For active TCP scan reports, the original `--report` fallback remains available.
- **Changes:** save complete scans with identical port sets and connection timeout to compare. A closed-to-open change is highlighted in the result and Changes tab; uncertain-to-open is labelled observed open, not proven newly open. History is local to this browser, not a continuous background monitor or globally shared database. Compare only snapshots of the same device.

The public dashboard sends requests directly to the local agent. The agent requires the exact dashboard origin, loopback Host header and session code, and accepts one scan at a time. For local development only, open `http://127.0.0.1:5173/#ports` and use `--dev` instead of `--vercel` in the agent command. This selects the development origin instead of the public site. Run `npm test` with Python 3.9+ available to exercise the local TCP integration tests.

## Try it

1. Open File Analysis and select a file you own. If needed, manually compare the reported SHA-256 with the checksum from a trusted publisher.
2. In Real-Time Log Detection, paste the following three example events. The security entry records an allowed action.
   
   ```text
   [INFO] App started
   [SECURITY] avc: granted read
   [WARNING] Temporary connection timeout
   ```
3. Save the summary, open Reports and download it as JSON. Only totals are kept for log reports.

## Privacy and limits

- Passwords, raw logs and selected file content are processed locally. An optional breach query sends a padded range request to [Pwned Passwords](https://haveibeenpwned.com/Passwords). A missing match does not prove safety.
- A URL check does not open the destination. Public lookups use [Google Public DNS](https://developers.google.com/speed/public-dns/docs/doh/json) and recent [urlscan.io](https://urlscan.io/docs/search/) records. Exact URL matching happens locally. Recorded HTTP status is historical. Categories are heuristic.
- IP metadata comes from one server-side geolocation provider per lookup: IPLocate when configured, otherwise the legacy IPWhois integration. Third-party data can be missing or rate limited. Browser connection type refers to this device only.
- Saved reports can contain identifiers, filenames, paths and process or service names. Treat them as private. Share downloaded reports only when intended. There is no user database or cloud report sync.
- Log and system text imports accept up to 2 MB. The visible log list keeps the most recent 1,000 entries. A following session reads the latest 2 MB. OS reports are snapshots. Browser measurements are scoped to the active page and available browser APIs.
- A file fingerprint is useful for matching bytes. MD5 and SHA-1 are included for compatibility only. File signatures, strings and entropy are clues, not malware verdicts.

## Project structure

- `app/` contains the dashboard, navigation, preferences and tool screens.
- `lib/` contains parsers, hash calculations, the file worker and password logic.
- `worker/` handles the first-party latency check and fixed-host IP, DNS and public record requests.
- `tests/` contains deterministic checks. External services are mocked in the test suite.

The interface uses Lucide icons and a self-hosted Inter font under its included license. The standard Humanhash vocabulary comes from the public-domain humanhash package. File digests use @noble/hashes.


### Vercel Hobby deployment

Import this repository into Vercel with the Next.js preset, root directory `./`,
Node.js 22.x or newer, default output directory and `next build` as the build
command. The checked-in `vercel.json` sets the build and installation commands.
The original `npm run build` remains the Cloudflare/Vinext build. Next.js route
handlers provide the same network lookup and site latency endpoints.

On [CYBERVISION on Vercel](https://cybervision-sepia.vercel.app/#ports), download
the current agent and use the command shown in **Connect agent**, for example
`python cybervision_agent.py --vercel`. That flag selects the exact production
origin for pairing; it does not enable remote-host scans or arbitrary origins.
The original ChatGPT-hosted site continues using the default command.

## Process & Services Monitor 2.0

Open [Process & Services Monitor](https://cybervision-sepia.vercel.app/#processes).
Download the updated agent from the tool. On Windows use `py -m pip install psutil`,
then `py cybervision_agent.py --vercel --monitor`. On Linux/macOS use
`python3` instead of `py`; in Termux use `python` if psutil is supported.
Use the same device/browser, explicitly authorize monitoring and enter the
private pairing code. No elevated access is requested. The code expires
after 30 minutes. Pause, disconnect or Ctrl+C to stop monitoring.
On the original ChatGPT-hosted site omit `--vercel`; for local dev use `--dev` instead.

Monitoring is disabled unless the operator starts the agent with `--monitor`.
The fixed loopback endpoint accepts only the selected site origin, exact Host,
valid code and explicit read-only consent. There are no process control,
service modification or arbitrary command endpoints. The existing port scanner
works without psutil or the monitoring flag. Never expose the agent publicly.

Actual CPU utilization, per-logical-CPU load, physical RAM, frequency (where
available), uptime, account-visible processes and platform-specific services
are collected locally. Process CPU is normalized to total system capacity;
the first sample may be unavailable. RAM per process is resident memory,
which can include shared pages. Service lists refresh at most every 10 seconds:
Windows services, loaded systemd units on Linux, or session-visible launchd jobs
on macOS. Android/Termux has OS permission limits; psutil may be unavailable.
iOS and browsers that prohibit local agent connections can use browser metrics
and imported reports. No root or disabling security protections is recommended.
Missing metrics are shown as unavailable. Lists are capped at 500 entries.
The charts retain at most 60 seconds of actual readings. Reports are local,
and save/download only when requested; process names may be private.

### Browser local network access

Select **Request Local Network Access** in Port Scanner or Process & Services Monitor
before entering the pairing code. This makes an unauthenticated request to the
fixed loopback endpoint, allowing Chrome to show its own permission prompt. A
401 response confirms the endpoint responded, but pairing is still required.
Connect agent also initiates browser access when supported.
Allow local network/loopback access for CYBERVISION if prompted. Notifications are
not required. The permission status is shown when the browser exposes it; older
browsers may not provide this information. If a denied permission is reported,
open the site's browser permissions and allow local access explicitly. The
agent still binds to 127.0.0.1 only, requires the exact origin and private code,
and no security settings should be disabled. Use report import if the browser
cannot connect.

### Offline device snapshot

After installing psutil, run `python cybervision_agent.py --snapshot > cybervision_snapshot.json` (use `py` on Windows or `python3` on macOS/Linux). Open Process & Services Monitor → Import snapshot and select the JSON file. No local network permission or server is needed. This is a recorded sample, not live monitoring. Restricted Android devices can instead import text from top, ps and free. File Analysis also inspects bounded executable headers and ZIP metadata without executing or extracting files.

### Ultra-Minimal interface

The dashboard uses a searchable tool grid and a local report count. Diagnostics use side-by-side input and result panels on desktop, stacked panels on phones, and a direct mobile tool menu. Port scans require pairing before Start scan becomes available. Existing diagnostics, read-only monitoring, report imports and downloads remain available.

### IP Intelligence Toolkit — Tier 1

Set `IPLOCATE_API_KEY` as a server-only Vercel production environment variable (or Cloudflare Worker secret) and redeploy to use [IPLocate](https://www.iplocate.io/docs/). Never use a `NEXT_PUBLIC_` prefix or commit the key. The backend sends it only in the X-API-Key header to IPLocate over HTTPS. An installation without that key uses the existing IPWhois integration; it does not query multiple geolocation providers or automatically fall back when a configured provider fails. The source is shown in results. Public domain resolution uses Google DNS separately.

Use My public IP to explicitly request the visitor's public IP from the trusted hosting edge. Private/reserved addresses never go to geolocation providers. Coordinates are network-based estimates, not GPS. Missing fields are marked unavailable; an ASN owner is not necessarily an ISP. Tier 3 features are available in the Advanced tab.

### IP Intelligence Toolkit — Tier 2

Open IP Information → Intermediate. Look up an IPv4 or IPv6 address for ASN number/owner and public reverse DNS (Google DNS PTR). PTR names are DNS records, not proof of identity. Use Show map to load a Leaflet map with OpenStreetMap tiles and an approximate marker; tiles are only requested on explicit click. Map coverage and provider accuracy vary.

Bulk CSV accepts one IP per row, optionally an IP address header; a header can identify the IP column in multi-column CSV. Only valid IP addresses are sent, not the other CSV columns. Limit: 25 rows, 64 KB, deduplicated; cancel at any time and download completed rows as CSV or save a report. Formula-like text is escaped for spreadsheet safety. Successful Intermediate queries are held in bounded 15-minute in-memory caches in the browser session and warm server instance; no persistent or distributed cache. Provider errors are not cached; cold starts and expiry may cause new requests.


### IP Intelligence Toolkit — Tier 3
- Advanced IP reputation returns explicit provider VPN, proxy, Tor, hosting and reported-abuse signals. Configure the existing server-only IPLocate API key for full data. IPWhois may omit these fields; unknown values stay unavailable. No additional geolocation provider is queried. The transparent signal score is not a probability of abuse: 70 reported abuse, 15 Tor, 10 proxy, 5 VPN, and requires all four known; hosting is context only.
- CIDR calculator works entirely offline, including IPv4 /31 and /32 and IPv6 /0 through /128, without enumerating ranges.
- Location-change alerts are opt-in manual checks of the current visitor country, not actual login monitoring. There is no account system. Remember or clear the country baseline locally; no IP, account or exact location is persisted by this feature.
- Developer endpoint: POST /api/ip-intelligence with Content-Type: application/json and X-Cybervision: 1, JSON body {"host":"8.8.8.8"}. Mode is fixed to Advanced and private/reserved addresses never reach providers. Rate limit: 8 per caller/minute, 60 per warm instance/minute; 429 includes Retry-After and rate limit headers. The fixed-window in-memory limiter uses trusted hosting-edge client identifiers and is not distributed; cold starts or multiple instances can reset or multiply quotas. For enforced global production limits, configure Vercel Firewall or distributed rate limiting. No provider key is exposed.


## URL Intelligence Tier 1 (Vercel)

The URL Detector keeps local checks and existing historical-record lookup. Its opt-in online intelligence mode shares the URL with configured providers and makes bounded, DNS-pinned public IPv4 HEAD requests to follow up to five hops. It rejects credentials, non-default ports, internal addresses and unsupported destinations. HEAD results may differ from GET; it does not render pages or submit new VirusTotal scans. Query strings and fragments are not shown in reports. Never submit sensitive links.

Set these production environment variables in Vercel (secrets, never NEXT_PUBLIC):

- `VIRUSTOTAL_API_KEY` — existing URL report only.
- `GOOGLE_SAFE_BROWSING_API_KEY` — Safe Browsing Lookup API v4 (non-commercial use).
- `URLHAUS_AUTH_KEY` — URLhaus community query authentication.

Missing credentials show Not configured; missing results are not proof of safety. RDAP uses IANA bootstrap and authoritative HTTPS registry endpoints; unsupported/redirecting or unavailable registries show Unavailable. Brand detection is a limited heuristic, not a comprehensive impersonation database. Active tracing is Node/Vercel-only; no new Cloudflare worker support is included. Rate limits are best-effort per instance, not distributed. Review provider terms and quotas before enabling keys on a public site. No Tier 2/3 URL features are included.

## URL Intelligence Tier 2

Scan, QR Code, Bulk and History tabs. Local heuristic scores explain each signal, report reputation coverage, and never treat missing evidence as safety. Online scans include a pinned public IPv4 TLS handshake (initial HTTPS destination only; no application data), trust/date/hostname checks, issuer and SAN. SSRF guard continues to reject private, reserved and unsupported addresses and revalidate redirects. Local-only scans do not resolve DNS. QR decoding is performed on-device for uploaded image files; extracted links are not opened. Batch processing supports up to 15 URLs, pasted or uploaded CSV, with optional online lookups paced at approximately 23 seconds between requests (provider quotas may still limit results). CSV and client-generated PDF downloads are available; CSV prevents formula injection. PDF uses the built-in Latin font and substitutes unsupported characters. Optional local IndexedDB history retains 100 reports per browser, with search and clear; query and fragment values are redacted, but URL paths may contain sensitive information. No server-side storage or Tier 3 features.

## URL Intelligence Tier 3 (Advanced)

- Public historical screenshot preview via urlscan.io: sends hostname only, requires an exact URL match in the provider's recent public records, verifies PNG and caps image size. It never opens or executes the destination, submits a new scan or claims the image reflects current content. No dedicated fresh Playwright renderer is deployed. Anonymous provider quotas may make captures unavailable; query strings and fragments are rejected.
- Favicon SHA-256 comparison: reads only the fixed public /favicon.ico, DNS-pins a public IPv4, blocks redirects, limits bytes and validates image signature. Compares against available official Google, GitHub, Microsoft and PayPal reference icons, temporarily cached. Exact bytes only; a foreign hostname match is an investigative clue, not a verdict. Missing or different favicon bytes are not proof of safety.
- Chart.js risk history from opted-in IndexedDB records. Scores are the stored scores from individual scans (not invented or rescanned); points with incomplete evidence are marked amber. History is local to the browser.
- Separate bounded Vercel Node route /api/url-visual, opt-in per lookup, per-instance rate limiting. No extra keys, paid services, or changes to Tier 1/2 settings.
