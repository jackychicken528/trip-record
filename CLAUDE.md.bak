# AGENTS.md

Guidance for agents working in this repository.

## Project Overview

This is a Vite + React 18 single-page app for recording trips. The UI is mostly Traditional Chinese and is centered on:

- A map-first trip list at `/`, with future/past tabs, category filtering, trip details, and inline add/edit forms.
- Trip data entry for transport legs plus special categories `住宿` and `觀光`.
- KML/GeoJSON route rendering on Leaflet maps.
- Grouped itineraries with travellers, luggage, todos, PDF viewing, and synced read-only public share links.
- CSV and tab-separated text import/export plus a Recharts dashboard.

The app no longer uses Base44 SDK calls. Data access goes through `src/api/localDb.js`, which chooses between built-in server storage, optional Supabase storage, and browser IndexedDB fallback. Built-in server storage includes local email/password accounts and HTTP-only sessions.

## Required Preview Workflow

After each code or UI change, build and serve a preview for the user to inspect.

1. Run the relevant checks, especially `npm run build`.
2. Start a preview with `npm run preview` so the user can see the built app, not only the dev server.
3. Tell the user the preview URL. If the default port is busy, use the next available Vite preview URL.
4. Keep the preview running until the user has had a chance to inspect it, unless they ask you to stop it.

If a change is documentation-only, say that no app preview was necessary. For any app behavior, layout, storage, map, import/export, or routing change, the preview requirement applies.

## Tech Stack

- React 18, Vite 6, ES modules.
- React Router v6 routes are defined in `src/App.jsx`.
- Tailwind CSS with CSS variables in `src/index.css`.
- shadcn/Radix-style components live in `src/components/ui`.
- Icons are mostly `lucide-react`; category icons are custom SVGs in `src/components/CategoryIcon.jsx`.
- Maps use `react-leaflet` and `leaflet`.
- Charts use `recharts`.
- Local/server/Supabase storage is implemented in `src/api/localDb.js`.
- The Vite plugin in `server/tripRecordStoragePlugin.js` serves the built-in local storage API.

## Commands

Use npm scripts from `package.json`:

- `npm run dev` - start the Vite dev server with the storage plugin.
- `npm run build` - production build.
- `npm run lint` - ESLint with quiet output.
- `npm run lint:fix` - auto-fix lint issues.
- `npm run typecheck` - TypeScript check using `jsconfig.json`.
- `npm run preview` - serve the built app with the same storage plugin.
- `./host-website.sh` - build and host the preview on `0.0.0.0:4173` by default for LAN access.

This repo has `package-lock.json` and `node_modules` in the current workspace. Do not run `npm install` unless dependencies are missing or `package.json` changed.

## Repository Layout

- `src/main.jsx` mounts the app.
- `src/App.jsx` wraps the app in auth context, React Query, router, and the shadcn toaster; it also renders the built-in login/register screen when server auth is required.
- `src/lib/AuthContext.jsx` checks app/auth state through `db.auth` and exposes login, register, logout, and auth-shaped loading/error state.
- `src/api/localDb.js` is the storage adapter for auth, entities, shares, and uploads.
- `server/tripRecordStoragePlugin.js` is the Vite middleware used by both `npm run dev` and `npm run preview`; it implements server auth, record storage, uploads, public shares, and `/health`.
- `supabase/schema.sql` contains the optional Supabase table, trigger, and RLS policies.
- `.env.example` documents server, migration, and Supabase environment variables.
- `src/pages/Home.jsx` is the main map/list/edit experience.
- `src/pages/Dashboard.jsx` computes stats and charts from trips. Country detection uses offline airport/station matching.
- `src/pages/Settings.jsx` edits theme, map style, category colors/icons, route styling, base currency, and advanced mode.
- `src/pages/JoinTrip.jsx` loads `/join?token=...` shares and stores read-only share subscriptions.
- `src/components/TripForm.jsx` owns trip create/edit, local/server/Supabase file upload, duration calculation, coordinate reuse, KML reuse, and offline airport coordinate lookup.
- `src/components/TripMap.jsx` renders Leaflet tiles, lines, markers, and special-category markers.
- `src/components/TripGroupModal.jsx` manages grouped itinerary details, travellers, luggage, todos, PDF preview, and synced share controls.
- `src/components/DataPortalModal.jsx` handles CSV export/import.
- `src/components/TextImportModal.jsx` parses tab-separated trip text.
- `src/lib/tripHelpers.js` contains categories, map tile URLs, date/duration helpers, and KML parsing.
- `src/lib/importDuplicate.js` contains duplicate detection used by CSV and text imports.
- `host-website.sh` is a macOS-friendly helper that runs a production build and Vite preview, with optional `PORT` and `HOST` overrides.
- `entities/*` are retained as data-model documentation.

Generated/runtime directories such as `dist/`, `.server-data/`, `node_modules/`, and environment files are ignored by `.gitignore`; do not treat them as source.

## Storage Model

`src/api/localDb.js` exposes a Base44-like shape for the rest of the app:

- `db.auth.me`, `login`, `register`, `logout`, and related auth stubs
- `db.entities.Trip`
- `db.entities.TripSettings`
- `db.entities.TripGroup`
- `db.entities.TripShare`
- `db.entities.TripShareSubscription`
- `db.shares.createOrReuseGroupShare`, `fetchPublicShare`, `joinShare`, and subscription helpers
- `db.integrations.Core.UploadFile`

Storage selection:

- Supabase mode is used when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set.
- Built-in server mode is the default when Supabase is not configured and `VITE_DISABLE_SERVER_STORAGE` is not `true`; it requires users to register or log in before entity APIs can read/write private data.
- IndexedDB mode is a fallback when the server API is unavailable or when `VITE_DISABLE_SERVER_STORAGE=true`.

Built-in server storage:

- API base defaults to `/api/trip-record`.
- Records and uploads are stored under `.server-data/` by default.
- Set `TRIP_RECORD_DATA_DIR` to move server-side storage.
- The JSON store includes `User`, `Session`, `Trip`, `TripSettings`, `TripGroup`, `TripShare`, and `TripShareSubscription`.
- `User` records store PBKDF2 password hashes with per-user salts; `Session` records are referenced by the `trip_record_session` HTTP-only cookie.
- Entity records are scoped by `user_id`; server list/get/create/update/delete routes only operate on records owned by the current session user.
- `server/tripRecordStoragePlugin.js` supports auth, `Trip`, `TripSettings`, `TripGroup`, `TripShare`, `TripShareSubscription`, file uploads, private file serving by URL, public share reads, share-scoped file URLs, and `/health`.
- `VITE_MIGRATE_INDEXEDDB_TO_SERVER=true` copies old browser IndexedDB records into the server store; leave it false unless migration is intentional.

Supabase storage:

- Run `supabase/schema.sql` in Supabase before using remote storage.
- `VITE_SUPABASE_OWNER_ID` scopes records. It is not a full user account system; Supabase mode bypasses the built-in email/password screen and returns a local auth-shaped user.
- `VITE_SUPABASE_TABLE` defaults to `trip_record_records`.
- If `VITE_SUPABASE_FILE_BUCKET` is set, uploads go to Supabase Storage. If it is omitted, uploads are stored as data URLs inside records.
- A public bucket makes uploaded PDFs/KML/GeoJSON open by URL, so do not enable that casually for private files.
- Supabase list operations page through records in batches of 1000; do not add arbitrary UI limits unless the workflow needs a deliberate cap.

## Data Model

The active stores are:

- `Trip`: core trip records. Required fields are effectively `date`, `category`, `service_name`, `departure_station`, and `arrival_station`.
- `TripSettings`: user settings for theme, map style, line/point sizing, base currency, advanced mode, and categories.
- `TripGroup`: per-trip-name group metadata for travellers, luggage, and todos.
- `TripShare`: bearer-token share records for owner-editable grouped itineraries.
- `TripShareSubscription`: read-only subscriptions that merge shared trips into the local list/map.
- `User` and `Session`: built-in server-only account/session records. They are not exposed through `db.entities`.

Share tokens are bearer secrets: anyone with the token can read the shared grouped itinerary. IndexedDB-only sharing works only in the same browser profile; cross-user syncing needs the built-in server API on a reachable host or Supabase with `supabase/schema.sql` applied.

## Data Access Patterns

- Import `db` from `@/api/localDb`.
- Use existing calls such as `db.entities.Trip.list('-date')`, `filter`, `get`, `create`, `update`, and `delete`.
- Avoid historical hard-coded caps like `500`, `1000`, or `5000` when loading all trips for the map, dashboard, sharing, or import duplicate detection.
- Sorting and filtering are implemented in the adapter, not in a database query language.
- File uploads use `db.integrations.Core.UploadFile({ file })`; the returned `file_url` may be a server URL, Supabase URL, or data URL depending on storage mode.
- Trip group membership is implicit: `Trip.trip_name` equals the selected group name.
- Imported records are created as new records. IDs and metadata are dropped by import flows.
- CSV and text imports call `findDuplicateTrips` before creating records; keep duplicate handling consistent between both import paths.

## Local Deterministic Features

- Airport coordinate lookup in `TripForm.jsx` uses bundled reference data in `src/lib/airportData.js` through `src/lib/locationLookup.js`.
- Country detection in `Dashboard.jsx` uses airport/station matches and nearby known airport coordinates; unmatched station names remain unknown.
- Public share-link generation/import in `TripGroupModal.jsx` and `JoinTrip.jsx` uses synced, owner-editable/read-only-recipient shares without AI or Base44 services.

## Routing and Auth

Routes:

- `/` -> `Home`
- `/dashboard` -> `Dashboard`
- `/settings` -> `Settings`
- `/join` -> `JoinTrip`

In built-in server storage mode, `src/lib/AuthContext.jsx` calls `db.auth.me()` on load and `src/App.jsx` shows a Traditional Chinese login/register screen when no valid session exists. Registration creates a server user and session; login/logout use the same `/api/trip-record/auth/*` API.

In Supabase mode or forced IndexedDB mode, `db.auth` returns an auth-shaped local user so the app can run without the built-in server account system.

## Styling and UX Conventions

- Keep UI copy in Traditional Chinese unless changing an explicitly English error/support view.
- Prefer Tailwind utilities and existing app CSS variables: `bg-app-bg`, `bg-app-panel`, `text-app-fg`.
- Respect the dark/light theme mechanism in `src/lib/theme.js` and `.theme-light` variables in `src/index.css`.
- Reuse shadcn components from `src/components/ui` for buttons, inputs, labels, selects, textareas, dialogs, etc.
- Prefer `lucide-react` icons for controls. Category icons should go through `CategoryIcon.jsx` and category settings.
- Mobile matters: `Home.jsx` uses a bottom panel/list toggle and always renders the map so Leaflet initializes correctly.

## Map and Trip Rules

- Normal transport trips render a route line from KML/GeoJSON when `kml_url` exists, otherwise from departure/arrival coordinates.
- `TripMap.jsx` supports KML via `parseKML` in `tripHelpers.js` and GeoJSON via local parsing.
- `住宿` and `觀光` are special categories. They use `service_name` as their visible name and store their map point in `departure_lat`/`departure_lng`; form submit mirrors station fields to satisfy required fields.
- Duration is calculated by `calcDurationMinutes(depTime, depTzOffset, arrTime, arrDayOffset, arrTzOffset)` and formatted as `HH:MM`.
- `Home.jsx` auto-backfills missing `duration_minutes` for up to 10 trips per load.
- `Home.jsx` syncs visible data every 3 seconds and on focus/visibility changes, so edits from another browser/server-backed session can appear while the app is open.

## Import and Export Notes

- `DataPortalModal.jsx` has a CSV parser/exporter scoped to the `FIELDS` array and does not overwrite existing data.
- CSV export writes a UTF-8 BOM and CRLF line endings for spreadsheet compatibility; CSV import handles quoted fields, escaped quotes, embedded newlines, CRLF/LF, and optional BOM.
- `TextImportModal.jsx` expects tab-separated rows in a specific transport-record format.
- Imported records are created as new `Trip` entities; IDs and metadata are dropped.
- If adding fields to `Trip`, update the form, detail/list/group displays, CSV `FIELDS`, and any import/export paths that should carry the field.

## Linting and Type Checking Scope

`eslint.config.js` and `jsconfig.json` only cover selected files:

- Included: `src/components/**/*.{js,mjs,cjs,jsx}`, `src/pages/**/*.{js,mjs,cjs,jsx}`, and `src/Layout.jsx`.
- Excluded/ignored: `src/lib`, `src/api`, `src/components/ui`, and some generated/plugin areas.

Do not assume a clean lint/typecheck covers all runtime code. For risky changes, manually inspect affected files and run the app.

## Change Checklist

When changing trip data:

1. Check `entities/Trip`.
2. Update `TripForm.jsx`.
3. Update `TripCard.jsx`, `TripDetail.jsx`, and `TripGroupModal.jsx` if the field should display.
4. Update CSV/text import/export if relevant.
5. Confirm map behavior in `TripMap.jsx` if the field touches coordinates, KML, categories, or route styling.
6. Run `npm run build`, then `npm run preview`, and provide the preview URL.

When changing storage:

1. Check `src/api/localDb.js`.
2. Check `server/tripRecordStoragePlugin.js` for built-in server behavior.
3. Check `.env.example`, `README.md`, and `supabase/schema.sql` if env vars or remote persistence changed.
4. Verify server mode and fallback behavior where practical.
5. Run `npm run build`, then `npm run preview`, and provide the preview URL.

When changing settings/categories:

1. Check `TripSettings` schema.
2. Update `src/lib/tripHelpers.js` defaults/helpers.
3. Update `Settings.jsx`.
4. Check map/list/detail/category icon consumers.
5. Run `npm run build`, then `npm run preview`, and provide the preview URL.

When changing sharing/groups:

1. Check `TripGroupModal.jsx`.
2. Check `JoinTrip.jsx`.
3. Keep shared trips read-only for recipients unless intentionally changing the sharing model.
4. Run `npm run build`, then `npm run preview`, and provide the preview URL.

## Verification

For code changes, prefer:

1. `npm run lint`
2. `npm run typecheck`
3. `npm run build`
4. `npm run preview`
5. Manual smoke test in the preview URL

The preview step is mandatory for app changes. If a command cannot be run, explain exactly why and still provide the best available way for the user to inspect the result.
