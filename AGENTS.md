# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Project Overview

Vite + React 18 SPA for recording trips. Traditional Chinese, English, and Japanese UI (Traditional Chinese by default). Map-first trip list at `/` with future/past tabs, category/date filtering, a card-based trip detail page that also handles adding and editing, batch editing, and a recoverable trash bin. KML/GeoJSON route rendering and an interactive road/rail/custom route generator use Leaflet maps. Grouped itineraries include travellers, luggage, todos, booking PDF viewing, full-itinerary PDF export, and synced read-only public share links. CSV and multiple tab-separated itinerary formats can be imported, while the Recharts dashboard reports trip, distance, duration, fare, route, place, country, and continent statistics.

The app no longer uses Base44 SDK calls. Data access goes through `src/api/localDb.js`, which chooses between built-in server storage, optional Supabase storage, and browser IndexedDB fallback. Built-in server storage includes local email/password accounts and HTTP-only sessions.

## Commands

- `npm run dev` — Vite dev server with the storage plugin
- `npm run build` — production build
- `npm run lint` — ESLint (quiet); `npm run lint:fix` to auto-fix
- `npm run typecheck` — TypeScript check via `jsconfig.json`
- `npm run preview` — serve the built app with the storage plugin (`strictPort`: fails rather than switching ports if 4173 is busy)
- `node --test` — run the Node test suite in `tests/` (there is currently no `npm test` script). One file: `node --test tests/routeBuilder.test.js`; by name: `node --test --test-name-pattern="via" tests/routeBuilder.test.js`
- `npm run test:rail-ui` — run every Playwright spec in `e2e/` (rail, language, mobile layout, device cache) after `npm run build`. One spec: `npx playwright test e2e/language.spec.js`
- `./host-website.sh` — build + preview on `0.0.0.0:4173` for LAN access (supports `PORT`/`HOST` env overrides)
- `./host-https.sh` — build + serve on `127.0.0.1:4173` behind Tailscale Serve HTTPS; the service worker, iPhone Home Screen install, and Web Push need HTTPS

`package-lock.json` is checked in; `node_modules/` is gitignored but installed locally. Do not run `npm install` unless dependencies are missing or `package.json` changed.

The preview server does not reload `server/` code. Restart it after changing server code or server-side env (`RTT_REFRESH_TOKEN`, `TRANSITOUS_API_URL`, `WEB_PUSH_SUBJECT`, `TRIP_RECORD_ALLOWED_HOSTS`); rebuilding only refreshes browser assets. A `404 / Unknown store` from a new endpoint usually means a stale server.

### Test Harness

- `TRIP_RECORD_DATA_DIR` relocates `.server-data/`. Server tests (`tests/serverStorage.test.js`) set it to a temp dir before creating `tripRecordStoragePlugin()`, and Playwright's preview on port 4175 uses a temporary one with service workers blocked. Never point tests at the real `.server-data/`.
- `test-support/loadLocalDb.js` runs the real `src/api/localDb.js` under Node by textually replacing `import.meta.env` and rewriting relative imports. Keep imports in `localDb.js` relative and single-quoted (`from '../lib/x.js'`), not `@/` aliases, or adapter tests break.

## Architecture

### Storage Backend Selection

`src/api/localDb.js` is the single data adapter. The app imports `db` from it and never talks to storage directly. Selection logic at module load time:

- **Supabase** — when `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` are set
- **Built-in server** — default, unless `VITE_DISABLE_SERVER_STORAGE=true`
- **IndexedDB** — fallback when server API is unreachable, or when `VITE_DISABLE_SERVER_STORAGE=true`

All three modes expose the same shape: `db.auth`, `db.entities.{Trip,TripSettings,TripGroup,TripShare,TripShareSubscription,RailFavoriteRoute,RailJourney}`, `db.shares`, `db.railJourneys.save()`, and `db.integrations.Core.UploadFile`. Each entity has `.list(sortBy, limit)`, `.filter(criteria, sortBy, limit)`, `.get(id)`, `.create(data)`, `.update(id, data)`, `.delete(id)`. `db` also exposes `storageMode` (`'supabase' | 'server' | 'local'`), `cache` (device cache), `home.listOwned()`/`home.listShares()`, `notifications.*`, and `railRealtime.lookup()`.

`db.home.*` reads the selected backend directly with a 10-second timeout (`networkRead.js`). A failed server read must not fall back to the local IndexedDB database, because that would replace the account's cached snapshot with unrelated data.

### Built-in Server (Vite Plugin)

`server/tripRecordStoragePlugin.js` is a Vite plugin that handles both dev and preview servers. It:
- Stores all entity records in a single JSON file at `.server-data/trip-record.json` (directory overridable with `TRIP_RECORD_DATA_DIR`), plus internal `User`, `Session`, and `RailSaveOperation` stores
- Implements PBKDF2 password hashing with per-user salts
- Manages HTTP-only `trip_record_session` cookies (30-day expiry)
- Serves uploaded files by URL: `/api/trip-record/files/<user_id>/<stored-file-name>`
- Exposes public share reads at `/api/trip-record/public-shares/<token>` with rewritten file URLs
- Holds a mutation lock across the whole read–merge–write for POST/PATCH/DELETE on `auth`, `rail-journeys`, and entity stores, not only the file write, because trip editors autosave concurrently. New mutating routes belong inside that lock
- Uses `parseFirstJsonObject` for crash recovery (salvages partial JSON if the file is truncated)

Auth routes are `/api/trip-record/auth/{me,register,login,logout}`. Entity routes are `/api/trip-record/{storeName}[/{id}]` with standard REST verbs (GET list/item, POST, PATCH, DELETE). All entity operations filter by the session user's `user_id`. Other routes: `rail-journeys` (journey saves), `notifications/{config,status,subscribe,unsubscribe,test}` (Web Push), `realtime/rail` (RTT/Transitous live trains; `realtime/uk-rail` alias), `routing/rail/brouter` (rail routing relay), `rail/eurostar-pass` (B-Europe Eurostar pass-seat sweep, `server/bEuropePassAvailability.js`), and `routing/transit/{plan,geocode}` (train-planner Transitous relay, `server/transitousRouting.js`: whitelisted params, policy User-Agent, cache and rate limits; tested in `tests/transitousRouting.test.js`).

`vite.config.js` `server.fs.deny` blocks `.env*`, certificates, `.server-data/`, and `web-push*.json` from the dev server. Keep it when editing the config.

### Auth Flow

`src/lib/AuthContext.jsx` calls `db.auth.me()` on mount. In server mode, `App.jsx` renders an `AuthScreen` component (Traditional Chinese login/register form) when `me()` returns 401. In Supabase or IndexedDB mode, `me()` returns a synthetic local user and auth is always "authenticated."

The auth check gate in `App.jsx` (`AuthenticatedApp`) handles three states: loading spinner, error (login screen or user-not-registered), and the main `<Routes>` tree.

### Data Model

Seven public entity stores, with records containing `user_id` for server-mode multi-tenancy:

- **Trip** — core transport record. Required: `date`, `category`, `service_name`, `departure_station`, `arrival_station`. Supports country codes, coordinates (`departure_lat`/`departure_lng`, `arrival_lat`/`arrival_lng`), timezone-aware times, KML/GeoJSON URLs, PDF booking confirmations, fare with currency, seat details, and soft-delete via `trashed_at`.
- **TripSettings** — user preferences: language, theme, default map style (`default_map_style`: `auto` follows the theme), RTT refresh profile (`rtt_refresh_profile`), optional train-search default stations (`rail_default_origin`/`rail_default_destination`, applied when `/rail` opens without a trip), the last 10 train searches (`rail_search_history`, written by `/rail` via `src/lib/railPlanner/searchHistory.js`), the train-search timetable source (`rail_search_source`: `transitous` default or `eurail`) and request debug mode (`rail_debug_mode`), route/edge/point/special-marker sizing, base currency, custom categories, and advanced mode. Typically one record per user; `Settings.jsx` creates or updates it automatically after a 600 ms debounce.
- **TripGroup** — per-trip-name group metadata: `travellers` array, `luggage` array, `todos` array. Trip membership is implicit: `Trip.trip_name` equals the group name.
- **TripShare** — bearer-token share records (`token`, `group_name`, `enabled`, `include_details`). Anyone with the token can read the shared grouped itinerary.
- **TripShareSubscription** — read-only subscriptions (`token`, `group_name`, `owner_name`, `joined_date`). Created when a user joins a share.
- **RailFavoriteRoute** — favourite origin/via/destination API-station paths.
- **RailJourney** — private timetable snapshots linked to normal train entries; see Integrated Eurail Planner below.

### Special Categories

`住宿` and `觀光` are special: they use `service_name` as their display name and store their map point in `departure_lat`/`departure_lng`. When submitting the form, station fields are mirrored from other fields to satisfy the required field constraints. `tripHelpers.js` always ensures these two categories are present in `getCategories()`.

### Share System

- `src/components/TripGroupModal.jsx` manages owner-editable shares, travellers, luggage, todos, PDF preview, and synced share controls.
- `src/pages/JoinTrip.jsx` loads `/join?token=...` shares and creates `TripShareSubscription` records.
- `Home.jsx` calls `db.shares.listJoinedSharePayloads()` and merges shared trips into the local list with virtual IDs prefixed `shared-{token}-{originalId}`. Shared trips are read-only.
- Share tokens are `crypto.randomUUID()` with dashes removed.

### Map Behavior

- Normal transport trips render a route line from KML/GeoJSON when `kml_url` exists, otherwise from departure/arrival coordinates.
- `TripMap.jsx` uses `parseKML` from `tripHelpers.js` (DOM-based XML parsing) and native GeoJSON parsing.
- Coordinate-only flights render an interpolated great-circle arc and unwrap longitudes when crossing the antimeridian. Other coordinate-only transport records use a straight segment.
- `住宿`/`觀光` render as single-point markers at `departure_lat`/`departure_lng`.
- Map tile URLs are defined in `MAP_STYLES` in `tripHelpers.js` (OpenStreetMap, CartoDB dark/light, ArcGIS satellite).
- `Home.jsx` always renders the map (even on mobile where the list panel overlays it) so Leaflet initializes correctly.
- `Home.jsx` applies `default_map_style` once per visit (`resolveDefaultMapStyle()` in `tripHelpers.js`); the map's layer picker only changes the current visit. Legacy `map_style` values are ignored.
- Selecting a trip focuses its route without immediately re-fitting all trips when focus closes. `src/lib/mapFit.js` controls this transition; the maximize control increments `resetSignal` to explicitly fit all visible trips.

### Route Generator

- `RouteBuilderModal.jsx`, opened from the location-and-route card of `TripDetail.jsx`, builds **road**, **rail**, or **custom** routes. The form's existing manual KML/GeoJSON upload remains available.
- Road routing defaults to the OSRM driving service at `router.project-osrm.org`; rail routing defaults to `brouter.de/brouter` with BRouter's `rail` profile, requested through the validated same-origin relay `/api/trip-record/routing/rail/brouter` with a direct BRouter fallback (`tests/railRoutingRelay.test.js`). Override them with `VITE_ROAD_ROUTING_URL` and `VITE_RAIL_ROUTING_URL` in `.env.local` for approved/self-hosted deployments; rail overrides must support the BRouter API and `rail` profile.
- Place search uses Nominatim via `VITE_NOMINATIM_URL` and `searchOsmPlaces()` in `src/lib/routeBuilder.js`. Searches are explicit and throttled to at most one request per second for the default public service.
- Road/rail endpoints can be set by search, numeric coordinates, or map click. After route generation, users can drag the start/end markers, drag existing via markers, or drag the route line to insert a via point; each change requests a new route. Custom mode records map clicks as a point-by-point line and supports undo/clear.
- `src/lib/routeBuilder.js` owns service URL construction, route fetching, via-point ordering, Haversine distance calculation, and generated GeoJSON/file names. Keep its functions browser- and Node-test-compatible.
- Leaflet/UI points use `[lat, lng]`; OSRM, BRouter, and GeoJSON coordinates use `[lng, lat]`. BRouter waypoints use `|` separators, and its GeoJSON metric strings are converted to numeric distance/duration. Preserve the explicit conversions in `RouteBuilderModal.jsx` and `createRouteGeoJSON()`.
- Generated routes are serialized as `.geojson` files and uploaded through `db.integrations.Core.UploadFile`, then stored in the existing `kml_url`, `kml_file_name`, and `kml_stored_file_name` fields. The route's first/last coordinates update the trip endpoints, and generated distance fills `distance_km` only when the user has not already entered a distance. Place searches do not rewrite station names.

### Trash and Batch Operations

- Deleting an owned trip is a soft delete: `src/lib/trashTrips.js` sets `trashed_at`. Active/trashed filtering happens after entity reads because storage adapters still return both.
- Trashed trips are excluded from the map, lists/groups, shared payloads, imports' active baselines, and dashboard statistics. `TrashBinModal.jsx` supports individual or batch restore and confirmed permanent deletion.
- `TripList.jsx` selection excludes read-only shared trips. Selected owned trips can be soft-deleted or edited with `BatchTripEditModal.jsx`; empty batch fields mean “leave unchanged,” and changes to time fields recalculate duration.
- Keep active/trashed filtering and shared-trip read-only checks intact when adding new trip consumers or bulk operations.

### Duration Calculation

Timezone-aware: `calcDurationMinutes(depTime, depTzOffset, arrTime, arrDayOffset, arrTzOffset)` converts both times to UTC minutes, accounts for arrival day offset, and returns total minutes. `Home.jsx` auto-backfills missing `duration_minutes` for up to 10 trips per load.

### Import / Export

- `DataPortalModal.jsx` — CSV export (UTF-8 BOM, CRLF) and import (handles quoted fields, escaped quotes, embedded newlines, optional BOM). Scoped to a `FIELDS` array.
- `TextImportModal.jsx` delegates row parsing to `src/lib/textImport.js`. It accepts the legacy transport-record format, spreadsheet-style itinerary rows with an optional weekday column, and shorter `住宿`/`觀光` rows. Country and currency codes are normalized, placeholders are discarded, and airport coordinates are filled where possible.
- Both use `findDuplicateTrips` from `src/lib/importDuplicate.js` before creating records. Imported records are created as new entities; IDs and metadata are dropped.

### Grouped PDF Export

- `TripGroupModal.jsx` exports a grouped itinerary through `exportGroupedTripPdf()` in `src/lib/groupTripPdfExport.js`.
- The export is generated entirely in the browser with `html2canvas` and `jsPDF`. It paginates a landscape itinerary and traveller list, preserves category styling, and adds clickable booking-document links over the rasterized table.
- The report DOM is rendered off-screen and removed in `finally`; keep cleanup and cross-origin image/file behavior in mind when changing the template.

### Dashboard Statistics

- `Dashboard.jsx` reads only active trips and delegates aggregation to `src/lib/dashboardStats.js`, time-metric configuration to `dashboardTimeMetrics.js`, and asynchronous currency conversion to `fareStats.js`.
- The dashboard includes historical totals, monthly/yearly activity, cumulative distance, category and route rankings, flight-specific metrics, visited places/countries/continents, and a bundled GeoJSON country map rendered by `VisitedCountryMap.jsx`.
- Dashboard aggregation is intentionally split into pure helpers under `src/lib` so it can be covered by `node --test`; ESLint does not lint that directory.

### Data Syncing

`Home.jsx` syncs visible data every 3 seconds and on window focus/visibility change, so edits from another browser/server-backed session can appear while the app is open.

Future/past list and map filtering uses the trip's arrival time, arrival day offset, and explicit arrival UTC offset (or browser-local time when the offset is absent). Records without a valid arrival time stay future until the arrival day's end. `Home.jsx` checks the clock every second and on focus/visibility changes, updating the shared list/map clock only when a trip changes sections.

### Trip Detail Page

`TripDetail.jsx` is the single inspector for viewing, creating and editing a trip; there is no separate form. The top card shows the trip type icon and title, then a status banner (relative day or live delay, total time, distance), then departure and arrival stacked vertically (`StationStop` in `src/components/trip-detail/DetailCards.jsx`: station name and time share one font size, with live times and a platform badge). Ticket, seat, vehicle, route, location/route-file and notes are `EditableCard`s: pressing one swaps it for its editor fields, and `完成` closes it. New trips open with the basic, departure and arrival cards in edit mode; validation errors open the card that holds the field (`CARD_FIELDS`). Shared trips and read-only sessions cannot open cards. Route/coordinate reuse only runs once a card is open, so viewing a trip never writes.

### Autosave

Existing trips and batch edits save valid field changes immediately through `createTripAutoSaver` (`src/lib/tripAutoSave.js`: one writer per trip, later edits merged while a save is in flight). Invalid fields stay in the form with an error, and failed saves offer a retry. `UnsavedChangesContext.jsx` guards navigation. Only new trips use an explicit create action.

### Offline Cache and Service Worker

- `src/lib/deviceCache.js` stores the last successful Home trips, settings, and subscribed shared itineraries per account and backend in a separate `trip-record-device-cache` IndexedDB. It is shown while data refreshes and cleared on a rejected session, an account switch, or logout.
- `public/sw.js`, registered by `src/lib/pwa.js` only in a secure context (HTTPS or localhost), caches the SPA shell, static assets, and `offline.html`. It must not cache API responses, booking PDFs, uploads, or map tiles. Offline edits are not queued.

### Departure Notifications

Web Push works only in built-in server mode (`server/webPush.js`; client calls through `db.notifications`). The server checks every 30 s, and also right after a client RTT lookup. VAPID keys, subscriptions, and delivery history live in `.server-data/web-push*.json`. Reminders include only the owner's active transport trips, never trash, `住宿`/`觀光`, or shared trips. A trip's explicit departure UTC offset takes precedence; otherwise the device's IANA time zone captured when subscribing is used.

Devices with `rail_updates` enabled (default) also get train change pushes: each tick refreshes the owner's in-window UK and European trains through the shared RTT/Transitous services (using their `rtt_refresh_profile`) and compares against a per-device `rail_seen` snapshot (`src/lib/railUpdateNotifications.js`). The first live time/platform and any later time, platform or cancellation change are pushed with the trip's own `service_name` as the train number (never RTT's headcode), stations, planned vs expected/actual times and platforms, in the owner's settings language. RTT lookups run before the state queue is taken.

### UK Rail Live Information (RTT)

`server/ukRailRealtime.js` exchanges `RTT_REFRESH_TOKEN` for access tokens and keeps a shared timetable cache and rate limits in `.server-data/rtt-cache.json`. The polling schedule and matching live in `src/lib/ukRailRealtime.js` and `useUkRailRealtime.js`; the schedule follows the user's `rtt_refresh_profile` (`src/lib/railRefreshProfile.js`, edited with the draggable `RailRefreshTimeline.jsx` in Settings). The cache is shared between accounts, so the server re-plans each cached entry with the caller's profile instead of trusting a stored `nextRefreshAt`. Intervals are clamped to 1–120 min; `RailRealtimeInfo.jsx` renders it. `RTT_REFRESH_TOKEN` is server-only, so never give it a `VITE_` prefix. Live data is derived: never write it into trip records, shares, CSV, or PDF exports.

### European Rail Live Information (Transitous)

`railRealtimeProvider()` in `src/lib/ukRailRealtime.js` routes domestic GB trains to RTT and other European trains (including Eurostar from London) to Transitous; `/api/trip-record/realtime/rail` dispatches by provider (`uk-rail` is the old alias). `server/transitousRailRealtime.js` queries the public MOTIS API (`TRANSITOUS_API_URL`, default `https://api.transitous.org`) with its own rate limits and `.server-data/transitous-cache.json`. Its usage policy requires a User-Agent with app name, version and contact (`TRANSITOUS_CONTACT`, else `WEB_PUSH_SUBJECT`) and a visible link to `https://transitous.org/sources/` (shown in trip details); pure matching lives in `src/lib/transitousRail.js` (`tests/transitousRail.test.js`). Both providers return the same result shape, and Transitous events carry their station's IANA `timeZone`, so format times with `formatRailTime(time, event.timeZone)` rather than assuming London. Non-RTT trip times resolve through `railStationTimeZone()` (explicit offset, then coordinates via `tz-lookup`, then country).

### Eurostar Pass Seats (B-Europe)

The `/rail` header button opens `EurostarPassModal.jsx`: London St Pancras to/from Paris Nord, Bruxelles-Midi and Amsterdam Centraal for one date and class, one column per terminal and one row per train number (Brussels and Amsterdam share trains). `server/bEuropePassAvailability.js` opens a B-Europe session per sweep (dossier ID from the Pass page plus cookies) and pages `ShowTrainSelectionOutbound` by departure hour with an Interrail card (`IR1`/`IR2`, residence `GB`), caching results 10 minutes under its own rate limits. B-Europe omits trains whose pass quota is sold out, so `src/lib/eurostarPassAvailability.js` merges its answer with the full-day Transitous timetable and marks missing trains as having no pass seats. Built-in server mode only; tests in `tests/eurostarPassAvailability.test.js`.

### Code Shared with the Server

`server/webPush.js` imports `src/lib/tripReminders.js`, `src/lib/ukRailRealtime.js` and `src/lib/railUpdateNotifications.js`; `server/ukRailRealtime.js` imports `src/lib/ukRailRealtime.js` and `src/lib/railRefreshProfile.js`; `server/transitousRailRealtime.js` imports `src/lib/ukRailRealtime.js` and `src/lib/transitousRail.js`. Keep these modules Node-compatible: relative imports only, with no DOM, `import.meta.env`, or `@/` alias.

## Routing

React Router v6 routes defined in `src/App.jsx`, all `lazy()`-loaded:
- `/` → `Home`
- `/rail` → `RailPlanner`
- `/dashboard` → `Dashboard`
- `/settings` → `Settings`
- `/join` → `JoinTrip`

## Important Conventions

- **UI copy is localized** with `t()` from `src/lib/i18n.js` and messages in `src/lib/locales/messages.js` (Traditional Chinese source, English and Japanese translations). Subscribe translated React components with `useLanguage()`. Keep stored category values and user-entered content intact; use `categoryLabel()` only for built-in type display names.
- **CSS variables** for theming: `bg-app-bg`, `bg-app-panel`, `text-app-fg`. Dark/light toggle via `src/lib/theme.js` with `.theme-light` class.
- **shadcn UI components** in `src/components/ui` — prefer these for buttons, inputs, dialogs, selects, etc.
- **lucide-react icons** for controls; `CategoryIcon.jsx` for category-specific icons.
- **Mobile**: `Home.jsx` uses a bottom panel/list toggle. Window resize listener tracks `isMobile` at 768px breakpoint.

## Linting and Type Checking Scope

- ESLint covers `src/components/**` (except `ui/`), `src/pages/**`, `src/lib/rail*.js`, and `src/lib/railPlanner/**`.
- `tsc` (`checkJs`) starts from `src/pages/*.jsx`. The `src/components/**/*.js` include matches nothing because components are `.jsx`. It follows imports, so most of `src/components`, `src/lib`, `src/api`, and the imported `src/components/ui` files are type-checked despite the `exclude` list.
- Neither tool covers `server/`, `tests/`, `e2e/`, `test-support/`, or `public/sw.js`. Do not assume a clean lint/typecheck covers all runtime code.

## Change Checklists

**When changing trip data fields:**
1. Check `entities/Trip` for the schema.
2. Update `TripDetail.jsx` (its cards hold both the display and the editor fields).
3. Update `BatchTripEditModal.jsx` if the field should support bulk changes.
4. Update `TripCard.jsx`, `TripGroupModal.jsx`, and grouped PDF export (display).
5. Update dashboard aggregation if the field affects statistics.
6. Update CSV/text import/export if the field should be portable.
7. Confirm map/route-generator behavior in `TripMap.jsx`, `RouteBuilderModal.jsx`, and `routeBuilder.js` if it touches coordinates, KML/GeoJSON, distance, categories, or route styling.

**When changing storage:**
1. Check `src/api/localDb.js` (client adapter).
2. Check `server/tripRecordStoragePlugin.js` (built-in server).
3. Check `.env.example` and `supabase/schema.sql` if env vars or remote persistence changed.
4. Verify server mode and fallback behavior.

**When changing settings/categories:**
1. Check `TripSettings` schema.
2. Update `src/lib/tripHelpers.js` defaults/helpers.
3. Update `Settings.jsx`.
4. Check map/list/detail/category icon consumers.
5. Preserve debounced autosave and immediate theme application; there is no manual save button.

**When changing sharing/groups:**
1. Check `TripGroupModal.jsx` and `JoinTrip.jsx`.
2. Check `src/lib/groupTripPdfExport.js` when changing grouped itinerary or traveller fields.
3. Keep shared trips read-only for recipients unless intentionally changing the sharing model.

**When changing route generation:**
1. Update `src/lib/routeBuilder.js` for service/data transformations and `RouteBuilderModal.jsx` for interactions.
2. Check `TripDetail.jsx` upload integration and `TripMap.jsx` rendering.
3. Keep `[lat, lng]` versus `[lng, lat]` conversions explicit and test URL, distance, via-point, and GeoJSON helpers in `tests/routeBuilder.test.js`.
4. Document any new external endpoint or environment variable in `.env.example` and `README.md`.

## Verification

After any app behavior, layout, storage, map, import/export, or routing change:
1. `node --test`
2. `npm run lint`
3. `npm run typecheck`
4. `npm run build`
5. `npm run preview` and provide the preview URL for manual smoke test

The preview step is mandatory for app changes. If a command cannot be run, explain why and still provide the best available way to inspect the result.

### Integrated Eurail Planner

- Route search source: Transitous (MOTIS) by default, Eurail as an option (`snapshot.source`, chosen with debug mode on the Settings page, not in `/rail`). `fetchNativeTimetable` in `journey-planner.js` dispatches to `fetchTransitousTimetable` or `fetchEurailTimetable`; every other planner function stays source-neutral because `src/lib/railPlanner/transitous.js` converts MOTIS itineraries into the Eurail journey shape (station-local wall clock with trailing `Z`, every transit leg is `TRAIN_TRAVEL` with `transport.mode`, walks are `WALK_STATION_CHANGE`/`PLATFORM_CHANGE` with `_walkingOptimized`). Transitous stations carry `provider: 'transitous'` and a MOTIS stop ID; Eurail/legacy stations (numeric IDs) are sent to MOTIS as coordinates, and `eurailStations.js` maps Transitous stations to Eurail IDs by nearby name match. Query objects built from scratch must carry `routeSearchOptions(search)` (source, `transitModes`, `routingOptions`). Saved journeys without `settings.source` came from Eurail (`savedJourneySource`).
- Pass coverage: `passCoverage.js` estimates (country via `tz-lookup` zone, `NOT_COVERED_OPERATORS`, reservation patterns); `eurailEnrichment.js` replaces the estimate with Eurail's train (matched by arrive-by search, departure minute and train number) and keeps it as `_eurailLeg` for seat checks. Non-rail modes are `separate-ticket` and never `INVALID`, so the pass filter only removes trains. Verify operator rules against the Eurail timetable before adding them.
- The London optimisation, close-station walks and the pass-network filter are Eurail-only: `/rail` shows them only for Eurail and the workflow gates them with `eurailOnlyOption()`, because MOTIS routes London transfers and walks itself. With Transitous, Eurostar check-in feeders only have to depart after the requested time (`eurostarQuery`), because MOTIS seeds reach the Eurostar just in time.
- Transitous answers bursts over about three parallel requests with a 429 that has no CORS header (a direct browser request then fails as "Failed to fetch"). `transitousGet` therefore shares two request slots and retries 429/network failures, and the server relay queues upstream requests two at a time and backs off a few seconds on a 429 without `Retry-After`. Via searches fan out one request per seed, so keep new planner requests going through `transitousGet`.
- `/rail` is the lazy-loaded full Eurail planner, using the existing Trip Record account. Current source was ported from the neighbouring `eurail-planner` working tree; do not add its Next.js/D1 account stack or import its accounts/library automatically.
- Pure timetable helpers live under `src/lib/railPlanner/`; `workflow.js` owns search, direct alternatives, and connection rebuilding with abort-scoped state callbacks. React UI lives under `src/components/rail/` and `src/pages/RailPlanner.jsx`; its CSS is scoped to `.rail-planner-page`. Keep the page scrollable inside the fixed app shell (`app-page`).
- A via with `resumeStation` is a self-arranged gap: the rail section ends at the via, the next section starts at `resumeStation` after `stopoverMinutes` or at `departureTime`, and the journey carries a `SELF_TRANSFER` leg between them. `adjustRailTrain` rebuilds only the section holding the changed train (`selfTransferSections`) and rejects changes that break the gap (`retimeSelfTransfers`).
- `RailFavoriteRoute` stores ordered API station paths. Clicking a favourite fills the form (preserving date/time/settings and resetting via stopovers to zero) and searches immediately. The "exclude routes not covered by the pass" filter is on by default.
- `RailJourney` stores the full timetable snapshot and links to normal `Trip` train entries. Walks/check-in stay in the snapshot. `railMetadata.js` holds lightweight identity helpers; `railJourney.js` converts fields and resolves station-local UTC offsets through coordinate timezone lookup and `Intl`. Do not parse Eurail's trailing `Z` as an actual UTC offset.
- `db.railJourneys.save(...)` is the only multi-record journey-save boundary: shared preparation in `railSave.js`, an IndexedDB transaction in `railIndexedDb.js`, the server mutation queue, or the Supabase RPC from `supabase/migrations/20261020_rail_journeys.sql`. Include expected record versions and an idempotency operation ID. Internal `RailSaveOperation` receipts are committed with the snapshot and trains; never fall back to another backend after an uncertain save.
- Saved trips take their category (`類型`) from the result badge (`trainTripCategory`: HSR → HSR, IC → Intercity, NT → Night Train, EXP → Express, T → Train, METRO → Metro, BUS → Bus, FERRY → Ferry). Before saving, `RailSaveDialog` routes each new leg with `generateRailRouteFiles` (`src/lib/railTripRoutes.js`): buses use the OSRM road router, trains and city rail the BRouter rail profile, each from departure to arrival station only (long routes with many vias exceed public BRouter's 4-second limit), ferries and flights keep the straight line. The uploaded GeoJSON goes into the save request as `routeFiles` keyed by leg key, and `prepareRailSave` stores it on new trips only, so there is no follow-up edit to conflict with the saved trip versions. A failed route is skipped. Saved station names pass through `cleanStationName` (letters, numbers and spaces only; hyphens become spaces).
- Superseded trains are soft-deleted; unchanged trains retain identity/annotations. Replacement trains receive fresh booking/seat/route-file fields. Copy/export omits planner linkage. Check snapshot membership and schedule fingerprints before rebuilding; manually changed/missing/trashed members require explicit standalone station resolution. Shared trains remain read-only.
- Verification includes Node engine/conversion/storage tests, embedded PostgreSQL RPC/RLS tests, and `npm run test:rail-ui` after building (it runs all `e2e/` specs, not only rail). Browser tests use isolated temporary storage on port 4175 and mocked Transitous (relay and public URL) and Eurail responses. `npm run preview` remains mandatory for app changes.

`CLAUDE.md.bak` is an outdated June snapshot of agent guidance; use this file instead.
