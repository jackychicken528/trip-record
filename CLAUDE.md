# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Vite + React 18 SPA for recording trips. Traditional Chinese UI. Map-first trip list at `/` with future/past tabs, category filtering, trip details, and inline add/edit forms. KML/GeoJSON route rendering on Leaflet maps. Grouped itineraries with travellers, luggage, todos, PDF viewing, and synced read-only public share links. CSV and tab-separated text import/export plus a Recharts dashboard.

The app no longer uses Base44 SDK calls. Data access goes through `src/api/localDb.js`, which chooses between built-in server storage, optional Supabase storage, and browser IndexedDB fallback. Built-in server storage includes local email/password accounts and HTTP-only sessions.

## Commands

- `npm run dev` — Vite dev server with the storage plugin
- `npm run build` — production build
- `npm run lint` — ESLint (quiet); `npm run lint:fix` to auto-fix
- `npm run typecheck` — TypeScript check via `jsconfig.json`
- `npm run preview` — serve the built app with the storage plugin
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

Five entity stores, with records containing `user_id` for server-mode multi-tenancy:

- **Trip** — core transport record. Required: `date`, `category`, `service_name`, `departure_station`, `arrival_station`. Supports coordinates (`departure_lat`/`departure_lng`, `arrival_lat`/`arrival_lng`), timezone-aware times, KML/GeoJSON URLs, PDF booking confirmations, fare with currency, seat details, and soft-delete via `trashed_at`.
- **TripSettings** — user preferences: theme, map style, line/point sizing, base currency, custom categories, advanced mode. Typically one record per user.
- **TripGroup** — per-trip-name group metadata: `travellers` array, `luggage` array, `todos` array. Trip membership is implicit: `Trip.trip_name` equals the group name.
- **TripShare** — bearer-token share records (`token`, `group_name`, `enabled`, `include_details`). Anyone with the token can read the shared grouped itinerary.
- **TripShareSubscription** — read-only subscriptions (`token`, `group_name`, `owner_name`, `joined_date`). Created when a user joins a share.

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
- `住宿`/`觀光` render as single-point markers at `departure_lat`/`departure_lng`.
- Map tile URLs are defined in `MAP_STYLES` in `tripHelpers.js` (OpenStreetMap, CartoDB dark/light, ArcGIS satellite).
- `Home.jsx` always renders the map (even on mobile where the list panel overlays it) so Leaflet initializes correctly.

### Duration Calculation

Timezone-aware: `calcDurationMinutes(depTime, depTzOffset, arrTime, arrDayOffset, arrTzOffset)` converts both times to UTC minutes, accounts for arrival day offset, and returns total minutes. `Home.jsx` auto-backfills missing `duration_minutes` for up to 10 trips per load.

### Import / Export

- `DataPortalModal.jsx` — CSV export (UTF-8 BOM, CRLF) and import (handles quoted fields, escaped quotes, embedded newlines, optional BOM). Scoped to a `FIELDS` array.
- `TextImportModal.jsx` — tab-separated rows in a specific transport-record format.
- Both use `findDuplicateTrips` from `src/lib/importDuplicate.js` before creating records. Imported records are created as new entities; IDs and metadata are dropped.

### Data Syncing

`Home.jsx` syncs visible data every 3 seconds and on window focus/visibility change, so edits from another browser/server-backed session can appear while the app is open.

## Routing

React Router v6 routes defined in `src/App.jsx`:
- `/` → `Home`
- `/dashboard` → `Dashboard`
- `/settings` → `Settings`
- `/join` → `JoinTrip`

## Important Conventions

- **UI copy in Traditional Chinese** unless changing an explicitly English error/support view.
- **CSS variables** for theming: `bg-app-bg`, `bg-app-panel`, `text-app-fg`. Dark/light toggle via `src/lib/theme.js` with `.theme-light` class.
- **shadcn UI components** in `src/components/ui` — prefer these for buttons, inputs, dialogs, selects, etc.
- **lucide-react icons** for controls; `CategoryIcon.jsx` for category-specific icons.
- **Mobile**: `Home.jsx` uses a bottom panel/list toggle. Window resize listener tracks `isMobile` at 768px breakpoint.

## Linting and Type Checking Scope

`eslint.config.js` and `jsconfig.json` only cover `src/components/**`, `src/pages/**`, and `src/Layout.jsx`. `src/lib`, `src/api`, and `src/components/ui` are excluded. Do not assume a clean lint/typecheck covers all runtime code.

## Change Checklists

**When changing trip data fields:**
1. Check `entities/Trip` for the schema.
2. Update `TripForm.jsx` (form fields).
3. Update `TripCard.jsx`, `TripDetail.jsx`, `TripGroupModal.jsx` (display).
4. Update CSV/text import/export if the field should be portable.
5. Confirm map behavior in `TripMap.jsx` if it touches coordinates, KML, categories, or route styling.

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

**When changing sharing/groups:**
1. Check `TripGroupModal.jsx` and `JoinTrip.jsx`.
2. Keep shared trips read-only for recipients unless intentionally changing the sharing model.

## Verification

After any app behavior, layout, storage, map, import/export, or routing change:
1. `npm run lint`
2. `npm run typecheck`
3. `npm run build`
4. `npm run preview` and provide the preview URL for manual smoke test

The preview step is mandatory for app changes. If a command cannot be run, explain why and still provide the best available way to inspect the result.
