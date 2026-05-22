# AGENTS.md

Guidance for agents working in this repository.

## Project Overview

This is a Vite + React 18 single-page app for recording trips. The UI is mostly Traditional Chinese and is centered on:

- A map-first trip list at `/`, with future/past tabs, category filtering, trip details, and inline add/edit forms.
- Trip data entry for transport legs plus special categories `住宿` and `觀光`.
- KML/GeoJSON route rendering on Leaflet maps.
- Grouped itineraries with travellers, luggage, todos, PDF viewing, and disabled share-link controls.
- CSV import/export and a Recharts dashboard.

The app is local-first. Data access goes through `src/api/localDb.js`, which stores records in browser IndexedDB.

## Tech Stack

- React 18, Vite 6, ES modules.
- React Router v6 routes are defined in `src/App.jsx`.
- Tailwind CSS with CSS variables in `src/index.css`.
- shadcn/Radix-style components live in `src/components/ui`.
- Icons are mostly `lucide-react`; category icons are custom SVGs in `src/components/CategoryIcon.jsx`.
- Maps use `react-leaflet` and `leaflet`.
- Charts use `recharts`.

## Commands

Use npm scripts from `package.json`:

- `npm run dev` - start the Vite dev server.
- `npm run build` - production build.
- `npm run lint` - ESLint with quiet output.
- `npm run lint:fix` - auto-fix lint issues.
- `npm run typecheck` - TypeScript check using `jsconfig.json`.
- `npm run preview` - preview the build.

This checkout may have no `node_modules` and no lockfile. Install dependencies with `npm install` before running scripts if needed.

## Repository Layout

- `src/main.jsx` mounts the app.
- `src/App.jsx` wraps the app in local auth context, React Query, router, and the shadcn toaster.
- `src/api/localDb.js` is the local IndexedDB data adapter and local upload helper.
- `src/pages/Home.jsx` is the main map/list/edit experience.
- `src/pages/Dashboard.jsx` computes stats and charts from trips.
- `src/pages/Settings.jsx` edits theme, map style, category colors/icons, route styling, base currency, and advanced mode.
- `src/pages/JoinTrip.jsx` displays a disabled-share notice in local-only mode.
- `src/components/TripForm.jsx` owns trip create/edit, local file upload, duration calculation, and KML reuse.
- `src/components/TripMap.jsx` renders Leaflet tiles, lines, markers, and special-category markers.
- `src/components/TripGroupModal.jsx` manages grouped itinerary details, travellers, luggage, todos, PDF preview, and disabled share controls.
- `src/components/DataPortalModal.jsx` handles CSV export/import.
- `src/components/TextImportModal.jsx` parses tab-separated trip text.
- `src/lib/tripHelpers.js` contains categories, map tile URLs, date/duration helpers, and KML parsing.
- `entities/*` are retained as local data-model documentation.

## Data Access Patterns

- Use `db.entities.Trip.list('-date', 500)`, `filter`, `create`, `update`, and `delete` from `src/api/localDb.js`.
- Local file uploads use `db.integrations.Core.UploadFile({ file })` and store a data URL in `booking_pdf_url` or `kml_url`.
- Trip group membership is implicit: `Trip.trip_name` equals the selected group name.
- Public share links are disabled. Use CSV export/import for moving data between computers.

## Disabled Local-Only Features

- AI-assisted airport coordinate lookup in `TripForm.jsx`.
- AI country detection in `Dashboard.jsx`.
- Public share-link generation/import in `TripGroupModal.jsx` and `JoinTrip.jsx`.

## Routing and Auth

Routes:

- `/` -> `Home`
- `/dashboard` -> `Dashboard`
- `/settings` -> `Settings`
- `/join` -> `JoinTrip`

`src/lib/AuthContext.jsx` provides a local always-authenticated user so the app can run without external login.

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
- `住宿` and `觀光` are special categories. They use `service_name` as their visible name and store their map point in `departure_lat`/`departure_lng`; form submit also mirrors station fields to satisfy required fields.
- Duration is calculated by `calcDurationMinutes(depTime, depTzOffset, arrTime, arrDayOffset, arrTzOffset)` and formatted as `HH:MM`.
- `Home.jsx` auto-backfills missing `duration_minutes` for up to 10 trips per load.

## Import and Export Notes

- `DataPortalModal.jsx` has a simple CSV parser/exporter. It is intentionally scoped to the `FIELDS` array and does not overwrite existing data.
- `TextImportModal.jsx` expects tab-separated rows in a very specific transport-record format.
- Imported records are created as new `Trip` entities; IDs and metadata are dropped.
- If adding fields to `Trip`, update the form, detail/list/group displays, CSV `FIELDS`, and any import/export paths that should carry the field.

## Verification

For code changes, prefer:

1. `npm run lint`
2. `npm run typecheck`
3. `npm run build`
4. Manual smoke test with `npm run dev`

If dependencies are not installed, run `npm install` first. If network access is unavailable, note that verification was blocked rather than pretending scripts were run.
