# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Project Overview

Vite + React 18 SPA for recording trips. Traditional Chinese, English, and Japanese UI (Traditional Chinese by default). Map-first trip list at `/` with future/past tabs, category/date filtering, trip details, inline add/edit forms, batch editing, and a recoverable trash bin. KML/GeoJSON route rendering and an interactive road/rail/custom route generator use Leaflet maps. Grouped itineraries include travellers, luggage, todos, booking PDF viewing, full-itinerary PDF export, and synced read-only public share links. CSV and multiple tab-separated itinerary formats can be imported, while the Recharts dashboard reports trip, distance, duration, fare, route, place, country, and continent statistics.

The app no longer uses Base44 SDK calls. Data access goes through `src/api/localDb.js`, which chooses between built-in server storage, optional Supabase storage, and browser IndexedDB fallback. Built-in server storage includes local email/password accounts and HTTP-only sessions.

## Commands

- `npm run dev` — Vite dev server with the storage plugin
- `npm run build` — production build
- `npm run lint` — ESLint (quiet); `npm run lint:fix` to auto-fix
- `npm run typecheck` — TypeScript check via `jsconfig.json`
- `npm run preview` — serve the built app with the storage plugin
- `node --test` — run the Node test suite in `tests/` (there is currently no `npm test` script)
- `./host-website.sh` — build + preview on `0.0.0.0:4173` for LAN access (supports `PORT`/`HOST` env overrides)

This repo has `package-lock.json` and `node_modules` checked in. Do not run `npm install` unless dependencies are missing or `package.json` changed.

## Architecture

### Storage Backend Selection

`src/api/localDb.js` is the single data adapter. The app imports `db` from it and never talks to storage directly. Selection logic at module load time:

- **Supabase** — when `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` are set
- **Built-in server** — default, unless `VITE_DISABLE_SERVER_STORAGE=true`
- **IndexedDB** — fallback when server API is unreachable, or when `VITE_DISABLE_SERVER_STORAGE=true`

All three modes expose the same shape: `db.auth`, `db.entities.{Trip,TripSettings,TripGroup,TripShare,TripShareSubscription}`, `db.shares`, and `db.integrations.Core.UploadFile`. Each entity has `.list(sortBy, limit)`, `.filter(criteria, sortBy, limit)`, `.get(id)`, `.create(data)`, `.update(id, data)`, `.delete(id)`.

### Built-in Server (Vite Plugin)

`server/tripRecordStoragePlugin.js` is a Vite plugin that handles both dev and preview servers. It:
- Stores all entity records in a single JSON file at `.server-data/trip-record.json`
- Implements PBKDF2 password hashing with per-user salts
- Manages HTTP-only `trip_record_session` cookies (30-day expiry)
- Serves uploaded files by URL: `/api/trip-record/files/<user_id>/<stored-file-name>`
- Exposes public share reads at `/api/trip-record/public-shares/<token>` with rewritten file URLs
- Serializes writes through a promise queue to prevent corruption
- Uses `parseFirstJsonObject` for crash recovery (salvages partial JSON if the file is truncated)

Auth routes are `/api/trip-record/auth/{me,register,login,logout}`. Entity routes are `/api/trip-record/{storeName}[/{id}]` with standard REST verbs (GET list/item, POST, PATCH, DELETE). All entity operations filter by the session user's `user_id`.

### Auth Flow

`src/lib/AuthContext.jsx` calls `db.auth.me()` on mount. In server mode, `App.jsx` renders an `AuthScreen` component (Traditional Chinese login/register form) when `me()` returns 401. In Supabase or IndexedDB mode, `me()` returns a synthetic local user and auth is always "authenticated."

The auth check gate in `App.jsx` (`AuthenticatedApp`) handles three states: loading spinner, error (login screen or user-not-registered), and the main `<Routes>` tree.

### Data Model

Seven public entity stores, with records containing `user_id` for server-mode multi-tenancy:

- **Trip** — core transport record. Required: `date`, `category`, `service_name`, `departure_station`, `arrival_station`. Supports country codes, coordinates (`departure_lat`/`departure_lng`, `arrival_lat`/`arrival_lng`), timezone-aware times, KML/GeoJSON URLs, PDF booking confirmations, fare with currency, seat details, and soft-delete via `trashed_at`.
- **TripSettings** — user preferences: language, theme, map style, route/edge/point/special-marker sizing, base currency, custom categories, and advanced mode. Typically one record per user; `Settings.jsx` creates or updates it automatically after a 600 ms debounce.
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
- Selecting a trip focuses its route without immediately re-fitting all trips when focus closes. `src/lib/mapFit.js` controls this transition; the maximize control increments `resetSignal` to explicitly fit all visible trips.

### Route Generator

- `RouteBuilderModal.jsx`, opened from the KML/GeoJSON section of `TripForm.jsx`, builds **road**, **rail**, or **custom** routes. The form's existing manual KML/GeoJSON upload remains available.
- Road routing defaults to the OSRM driving service at `router.project-osrm.org`; rail routing defaults to `brouter.de/brouter` with BRouter's `rail` profile. Override them with `VITE_ROAD_ROUTING_URL` and `VITE_RAIL_ROUTING_URL` in `.env.local` for approved/self-hosted deployments; rail overrides must support the BRouter API and `rail` profile.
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
- Dashboard aggregation is intentionally split into pure helpers under `src/lib` so it can be covered by `node --test` even though lint/typecheck do not include that directory.

### Data Syncing

`Home.jsx` syncs visible data every 3 seconds and on window focus/visibility change, so edits from another browser/server-backed session can appear while the app is open.

Future/past list and map filtering uses the trip's arrival time, arrival day offset, and explicit arrival UTC offset (or browser-local time when the offset is absent). Records without a valid arrival time stay future until the arrival day's end. `Home.jsx` checks the clock every second and on focus/visibility changes, updating the shared list/map clock only when a trip changes sections.

## Routing

React Router v6 routes defined in `src/App.jsx`:
- `/` → `Home`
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

`eslint.config.js` and `jsconfig.json` only cover `src/components/**`, `src/pages/**`, and `src/Layout.jsx`. `src/lib` (except the rail helpers in ESLint), `src/api`, and `src/components/ui` are excluded. Do not assume a clean lint/typecheck covers all runtime code.

## Change Checklists

**When changing trip data fields:**
1. Check `entities/Trip` for the schema.
2. Update `TripForm.jsx` (form fields).
3. Update `BatchTripEditModal.jsx` if the field should support bulk changes.
4. Update `TripCard.jsx`, `TripDetail.jsx`, `TripGroupModal.jsx`, and grouped PDF export (display).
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
2. Check `TripForm.jsx` upload integration and `TripMap.jsx` rendering.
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

- `/rail` is the lazy-loaded full Eurail planner, using the existing Trip Record account. Current source was ported from the neighbouring `eurail-planner` working tree; do not add its Next.js/D1 account stack or import its accounts/library automatically.
- Pure timetable helpers live under `src/lib/railPlanner/`; `workflow.js` owns search, direct alternatives, and connection rebuilding with abort-scoped state callbacks. React UI lives under `src/components/rail/` and `src/pages/RailPlanner.jsx`; its CSS is scoped to `.rail-planner-page`. Keep the page scrollable inside the fixed app shell (`app-page`).
- `RailFavoriteRoute` stores ordered API station paths. Loading a favourite only fills the form, preserving date/time/settings and resetting via stopovers to zero.
- `RailJourney` stores the full timetable snapshot and links to normal `Trip` train entries. Walks/check-in stay in the snapshot. `railMetadata.js` holds lightweight identity helpers; `railJourney.js` converts fields and resolves station-local UTC offsets through coordinate timezone lookup and `Intl`. Do not parse Eurail's trailing `Z` as an actual UTC offset.
- `db.railJourneys.save(...)` is the only multi-record journey-save boundary: shared preparation in `railSave.js`, an IndexedDB transaction in `railIndexedDb.js`, the server mutation queue, or the Supabase RPC from `supabase/migrations/20261020_rail_journeys.sql`. Include expected record versions and an idempotency operation ID. Internal `RailSaveOperation` receipts are committed with the snapshot and trains; never fall back to another backend after an uncertain save.
- Superseded trains are soft-deleted; unchanged trains retain identity/annotations. Replacement trains receive fresh booking/seat/route-file fields. Copy/export omits planner linkage. Check snapshot membership and schedule fingerprints before rebuilding; manually changed/missing/trashed members require explicit standalone station resolution. Shared trains remain read-only.
- Verification includes Node engine/conversion/storage tests, embedded PostgreSQL RPC/RLS tests, and `npm run test:rail-ui` after building. Browser tests use isolated temporary storage on port 4175 and mocked timetable responses. `npm run preview` remains mandatory for app changes.
