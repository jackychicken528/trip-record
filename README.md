# Trip Record

A Vite + React app for recording trips, viewing routes on Leaflet maps, grouping itineraries, and importing/exporting trip data.

The Future/Past tabs and map move completed trips to Past after their arrival time, including arrival day and UTC offsets. This updates automatically while the page is open and when returning to it. Missing arrival UTC offsets use the browser's local timezone; trips without an arrival time stay in Future until the arrival day's end.

Owned trips can be copied from their details with **複製行程**. The copy keeps the trip fields, group, route and booking attachments and opens for editing with its own ID. Existing trips and batch edits save valid changes immediately without closing the editor; selecting another trip shows its details while pending saves finish. Incomplete or invalid fields stay in the form with an error, and failed saves offer a retry. New trips still use **新增行程** to create a complete record. Shared trips remain read-only.

## Local Development

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm run preview
```

## One-Click Local Hosting

On macOS, run the hosting helper from Terminal:

```bash
./host-website.sh
```

The script builds the production app and hosts it with Vite preview. By default it listens on `0.0.0.0:4173`, so other devices on the same network can open `http://<this-computer-ip>:4173` while the script window stays open.

Optional overrides:

```bash
PORT=8080 HOST=127.0.0.1 ./host-website.sh
```

## iPhone Home Screen app and private HTTPS hosting

With Tailscale connected **inside WSL**, run:

```bash
./host-https.sh
```

The helper detects the WSL machine's full `*.ts.net` hostname, allows that exact
hostname in Vite, configures Tailscale Serve to proxy HTTPS to the local app, and
builds/starts the app on `127.0.0.1:4173`. Stop any existing app process on that
port first. If prompted, enable HTTPS certificates in the Tailscale admin DNS
settings. The helper prints the HTTPS URL; no purchased domain or router port
forwarding is needed. Access remains private to devices permitted by your
Tailscale network policy. Use the printed hostname without `:4173`.

On iPhone, connect Tailscale, open the HTTPS URL in Safari, then choose **Share →
Add to Home Screen** (enable **Open as Web App** if shown). Launch the installed
icon. The app includes standalone display, Home Screen icons, and safe-area
spacing. Settings also includes installation instructions and an install button
on browsers that expose an installation prompt.

For manual hosting, set `TRIP_RECORD_ALLOWED_HOSTS` to the exact Tailscale
hostname and optionally set `WEB_PUSH_SUBJECT` to your HTTPS URL or a monitored
`mailto:` contact in `.env.local`. Then start the usual hosting script and run
`tailscale serve --bg http://127.0.0.1:4173`. Check the proxy with `tailscale serve
status`, or stop its HTTPS listener with `tailscale serve --https=443 off`.

## Departure notifications

In the Home Screen app, log in and open **設定 → 出發提醒 → 啟用通知**. Allow
notifications, select a lead time (5, 15, 30 or 60 minutes; default 30), and use
**傳送測試通知** to verify delivery. iPhone requires iOS 16.4+ and a Home Screen
installation. Notification permission is requested only after tapping Enable.
Each device opts in separately; disabling notifications or logging out stops
that device/session's reminders. Logging in again requires enabling them again.

The built-in server checks every 30 seconds and sends standard encrypted Web
Push, including while the browser is closed. Only the account owner's active
transport records are included, excluding trash, lodging, sightseeing, and
joined shared itineraries. A trip's explicit departure UTC offset takes
precedence; trips without one use the device's IANA time zone captured when
enabling/updating notifications, including DST. Update the setting after
travelling if that fallback zone should change. Tapping a reminder opens its
trip. Delivery depends on connectivity and OS notification/Focus settings.

Reminder delivery history, device subscriptions, and VAPID keys are private
server files in `.server-data/web-push.json` and
`.server-data/web-push-vapid.json`. Keep these with server backups; deleting the
VAPID keys requires devices to enable notifications again. Expired subscriptions
and expired login sessions are removed automatically. Sent reminders are
deduplicated across server restarts. A server that was temporarily offline only
catches up reminders from the last five minutes, before departure, to avoid
flooding users with old notifications. Failed deliveries are retried during
that window. Test messages are limited to one per device per minute.

Windows, WSL, Tailscale, and the app server must stay running for hosting and
scheduled reminders. Tailscale Serve's `--bg` persists the HTTPS proxy; it does
not start the Node server after a reboot. Restart `./host-https.sh` after
restarting WSL. The phone needs Tailscale to open the private app; Web Push is
delivered through the browser vendor's push service over the internet.

Notifications currently require built-in server storage and its authenticated
accounts. Supabase and browser-only IndexedDB retain Home Screen support but
show notifications as unavailable. The service worker only caches a static
connection-help page and an icon; it does not cache private trips, booking
documents, or API responses, and it does not provide offline trip editing.

## Data Storage

By default, trip records, settings, itinerary group details, PDFs, KML, and GeoJSON files are stored on the app server under `.server-data/`. Users must create an account or log in; each browser sees only the logged-in user's data.

The built-in JSON store has this shape:

```json
{
  "User": [],
  "Session": [],
  "Trip": [],
  "TripSettings": [],
  "TripGroup": []
}
```

`Trip`, `TripSettings`, and `TripGroup` records include `user_id`, and server routes filter records by the current HTTP-only session cookie. Passwords are stored as PBKDF2 hashes with per-user salts.

Uploads are saved per user:

```text
.server-data/uploads/<user_id>/<uuid>-filename.pdf
.server-data/uploads/<user_id>/<uuid>-route.kml
.server-data/uploads/<user_id>/<uuid>-route.geojson
```

Trip records store URLs such as `/api/trip-record/files/<user_id>/<stored-file-name>` plus the original and stored filenames, for example `booking_pdf_file_name`, `booking_pdf_stored_file_name`, `kml_file_name`, and `kml_stored_file_name`. Uploaded file URLs are public-by-URL so every user who can see a trip record can load its PDF, KML, or GeoJSON from the server.

### Map route builder

The trip form keeps the original KML/GeoJSON upload control and also provides a map route builder:

- **Car/bus** routes use the OSRM driving profile with OpenStreetMap road data.
- **Train** routes use the BRouter API at `https://brouter.de/brouter` with the `rail` profile, matching [BRouter Web](https://brouter.de/brouter-web/). Start, end, and via points keep their order, and dragging markers or the route line recalculates the route.
- **Custom** routes are drawn point-by-point on the Leaflet map.

Generated routes are serialized as GeoJSON and uploaded through the same storage adapter as manually uploaded route files. The generated file URL and filenames are stored in `kml_url`, `kml_file_name`, and `kml_stored_file_name`; route endpoints and distance are copied into the trip record.

The default public route and geocoding services are best-effort and unsuitable for heavy traffic. Default BRouter rail requests use a validated same-origin relay to avoid browser connection failures, with a direct BRouter request as the fallback. Override `VITE_ROAD_ROUTING_URL`, `VITE_RAIL_ROUTING_URL`, and `VITE_NOMINATIM_URL` with approved or self-hosted instances for production deployments. Rail overrides must be BRouter-compatible API endpoints supporting the `rail` profile; replace any previous Signal/OSRM rail URL in `.env.local`.

Set `VITE_CARTO_BASEMAP_KEY` in `.env.local` to enable the CARTO dark and plain raster basemaps without the API-key watermark. CARTO and OpenStreetMap attribution remains visible on the map.

### UK National Rail live information

Set `RTT_REFRESH_TOKEN` in `.env.local` and restart the Vite dev/preview server. The server exchanges this credential for a short-lived access token at `https://data.rtt.io/api/get_access_token`; neither token is included in the browser bundle. The implementation uses the [RTT next-generation API specification](https://realtimetrains.github.io/api-specification/) (`/data/locations_ungrouped`, `/gb-nr/location`, `/gb-nr/service`, version `2026-04-09`). A static-only host must also provide this server endpoint; Supabase and IndexedDB storage still require the Vite server for RTT.

Rail trips with both country codes set to `GB` (or `UK`) are checked, excluding Underground, metro, tram and DLR services. Enter the station's English name or CRS code, for example `London Euston`, `EUS`, or `London Euston (EUS)`. Matching uses the original departure date/time in `Europe/London`, including British Summer Time, and checks that the train calls at the destination after departure. Ambiguous or absent services show a warning. The original trip timetable and manually entered vehicle model remain saved; when RTT supplies the train class/branding, trip details show that model instead.

While the Home page is visible, eligible trips are left idle until four hours before departure: adding, copying, importing or editing a later train makes no RTT request and shows no live-information/loading panel. The first check runs when the train enters the four-hour window, or when it is added within that window. No further RTT query is made until two hours before departure. Updates then run every ten minutes, switching to every minute from ten minutes before departure. After departure, updates run every ten minutes until ten minutes before RTT's latest expected arrival, then every minute until actual arrival. When no forecast is available, the planned arrival is used, with a six-hour grace period for missing arrival reports. Returning to the page resumes due updates. List and grouped timings share one row, for example `21:46 [P11] → 22:09 [P4]`. Trip details place the planned time, live time and platform in three aligned rows beneath each station, without a separate RTT panel. Live values and platforms use bold text. On-time and early live times are green; changes strike through the planned time and show the live time in parentheses in compact rows, red for delays. Platform confirmation and forecast/actual status remain available through tooltips and accessible labels. Planned times are always retained, and overnight live times include their day offset.

Public timetable cache and rolling API usage are shared across browsers/users and persisted in `.server-data/rtt-cache.json`. Requests are capped at 10/minute, 100/hour, 1000/day and 10000/week, including reference-data and token requests; RTT `Retry-After` is respected. When limits or network failures prevent an update, the last successful data is retained and marked stale. Timings are best-effort if multiple trips exhaust the shared allowance. History older than 14 days is not queried. Real-time data is derived, so it is not written back into trip records, shared-trip ownership, CSV exports, or itinerary PDFs.

Polling excludes journeys beyond the arrival grace period, including previously unchecked historical records, so old trips do not consume the allowance needed for current services. Restart the running Vite preview server after changing server code or RTT credentials: rebuilding the browser assets alone leaves the old API running. An RTT request returning `404 / Unknown store` means that preview server has not loaded the RTT endpoint; the UI asks for a server restart in this case.

IndexedDB is now only a fallback when the server API is unavailable, or when `VITE_DISABLE_SERVER_STORAGE=true`.

Use the CSV export/import dialog to move existing browser-local data into the server-backed app if you created records before server storage was enabled. Alternatively, set `VITE_MIGRATE_INDEXEDDB_TO_SERVER=true` temporarily to copy old IndexedDB records into the server store; keep it unset or false for a blank test environment.

The built-in server storage is local to the machine running `npm run dev` or `npm run preview`. To share data across different computers, run the app on a reachable server or configure Supabase.

To persist data after closing the browser or switching devices, configure Supabase:

1. Create a Supabase project.
2. Run `supabase/schema.sql` in the Supabase SQL editor.
3. Optionally create a public Storage bucket named `trip-files` for uploaded PDF/KML/GeoJSON files.
4. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_SUPABASE_OWNER_ID`.
5. Restart `npm run dev`.

When Supabase variables are present, the app uses Supabase. When they are absent, it uses the built-in server-side storage API.

`VITE_SUPABASE_OWNER_ID` scopes which records the app reads and writes. Use the same value on each device to see the same data. This is not a full user account system; for a public multi-user deployment, add Supabase Auth and user-specific row-level security. If you use `VITE_SUPABASE_FILE_BUCKET`, make the bucket public only if reservation PDFs and route files are safe to open by URL.

## Local Deterministic Features

The app avoids AI and hosted Base44 services. These features are implemented with local/server/Supabase storage and offline lookup data:

- Airport coordinate lookup in the trip form uses bundled airport reference data.
- Dashboard country detection uses deterministic airport/station and nearby-coordinate matching.
- Public `/join?token=...` links create synced, read-only subscriptions to a grouped itinerary.

Share tokens are bearer secrets: anyone with the token can read the shared grouped itinerary. IndexedDB-only sharing works only in the same browser profile; cross-user syncing needs the built-in server API on a reachable host or Supabase with `supabase/schema.sql` applied.
