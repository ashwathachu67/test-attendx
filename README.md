# AttendX

Meetings, rooms and QR-based attendance, built with React 18, TypeScript and the EPAM UUI (`@epam/uui` 6.5.5, Promo theme).

The app keeps its data in an **in-memory database** hosted by the dev server (`npm run dev` / `npm run preview`), behind an API-shaped layer. Every open tab, browser and device shares and live-updates the same data, and you can inspect it at `/debug/db` ([Inspect the data](#inspect-the-data)). With no data server (for example the built `dist/` on a static host) it falls back to the browser's `localStorage`. Authentication is not wired up yet (see [Acting as a user](#acting-as-a-user)).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build
npm test           # unit + API flow tests (vitest)
```

The theme loads Source Sans Pro from EPAM's CDN; offline it falls back to a system font.

## Inspect the data

While `npm run dev` (or `npm run preview`) is running, the whole database is readable in the browser:

| URL | Shows |
|---|---|
| `/debug/db` | Revision, row count per table, and every table |
| `/debug/db/meetings` | One table: `people`, `rooms`, `meetings`, `qrSessions`, `scans`, `records`, `history` |
| `/api/db` | The raw snapshot the app loads (`{ rev, state }`); `rev` goes up on every write |

Account menu → *Switch user and developer tools* also says where the data currently lives and links to `/debug/db`. The data is held in the memory of the Vite process: it is shared by every browser that opens the app and is **cleared when you stop the server** (the next page load recreates the demo data, and any open tab recovers on its next change). *Reset demo data* in the developer tools does the same without restarting. The `/debug` and `/api/db` routes expose everything, including QR secrets, so keep the server on localhost (Vite's default) and do not use `--host` with real data.

## Try the whole flow in two tabs

Sample data is generated around the current date the first time you open the app, so something is always happening today.

1. **Tab 1** (Anna Kowalski, host): open *Sprint planning* (in progress, Dynamic QR) → **Start entry QR**. The presenter shows a QR that rotates every 3 s.
2. **Tab 2**: account menu → *Switch user and developer tools* → pick *Marcus Lee* (a participant). Open the same meeting → **Scan QR**. Paste the code (or the scan link) from the presenter, or use the camera on a device that has one. The scan appears in tab 1 immediately.
3. In tab 1: **Stop QR** → **Start exit QR** → participants scan again → **Stop QR** (ends the meeting) → **Review attendance** → resolve *Needs review* rows → **Finalize**.

For static QR use *Design review* (host Priya Natarajan, Anna is invited): the host's QR page is available 30 minutes before the start and scans are accepted ±15 minutes around it.

Developer tools (account menu) also let you pretend the device is at / away from the building or has denied location, add network delay, make requests fail, and reset the demo data.

## What is implemented

| Area | Behaviour |
|---|---|
| Dashboard | Today's numbers, what is happening now, meetings you host, meetings you were invited to (admins: all), pending attendance reviews |
| Meetings | List with tabs, search, filters, sort, paging, CSV export; create / edit / save as draft / publish / cancel; room conflict and capacity checks; RSVP; activity history; in-app reminder 15 minutes before |
| Room finder | Real availability for four days, drag to pick a slot |
| Attendance | Start / end meeting, static QR (download, copy link, share), dynamic entry and exit sessions with a rotating code, participant scan (camera, paste, or link), location validation, host review with manual override and finalize |
| Rooms | Cards, filters, availability timeline per day; admins add / edit / deactivate / delete (blocked while upcoming meetings exist) |
| People | Directory, filters, invite, change role, resend invitation, remove (admins) |

### Rules worth knowing

- **Roles** follow `er-diagram.md`: *Admin* manages rooms and people and can read every published meeting; *Employee* creates meetings and runs their own. Admins cannot create meetings, open QR codes or review attendance.
- **Start**: a host can start a meeting from 30 minutes before it begins. A scheduled meeting that was never started shows as *Missed* once its time has passed.
- **Static QR**: one code per meeting, accepted once per person during the window around the start time.
- **Dynamic QR**: the presenter tab issues a new code every 3 s; a code is redeemable for 10 s after it was issued, so closing the presenter kills the QR. Entry and exit are separate sessions; stopping the exit session ends the meeting.
- **Attendance** (`src/domain/attendance.ts`): static valid scan → Present; dynamic needs a valid entry and exit; anything else needs review; no scan stays *Not marked* until the host finalizes, which records it as Absent. Manual changes require a reason and are audited.
- **Location**: when required, the scan is compared with the room's building coordinates and radius (GPS accuracy is subtracted). Denied permission blocks the scan; unavailable or far away flags it for review.
- The static QR secret and live dynamic codes are only ever returned to the meeting host.

## Architecture

```
src/
  domain/   Pure rules shared by UI and API: types, permissions, meeting lifecycle flags,
            attendance reconciliation, validation, QR codes, geo, time helpers
  api/      client.ts is the application API (async, permission-checked, validated).
            db.ts is the store: synchronous reads from a local copy, writes saved with a revision check (a
            conflicting write is re-applied on top of the newer data). backends.ts is where the data lives:
            the in-memory data server, or localStorage as a fallback. seed.ts builds demo data
  server/   memoryDb.ts is the in-memory data server, mounted into the Vite dev and preview servers
  state/    useLiveQuery (read + auto-refresh), current user, notifications, clock
  ui/       Shared components (shell, dialogs, form kit, states, QR image, meeting actions)
  pages/    One folder per area
```

Pages never touch storage: they call `api.*`. To move to a real backend, re-implement `src/api/client.ts` over HTTP (same method names, same `ApiError` codes) and keep `useLiveQuery` refreshing via polling or a socket. The ER diagram's Redis/PostgreSQL split maps to `qrSessions` (ephemeral, dropped when attendance is finalized) and everything else.

### Acting as a user

Until sign-in is built, the app acts as the user picked in *account menu → Switch user and developer tools* (stored per tab, default Anna Kowalski). `src/api/session.ts` is the only place that knows who "me" is, so authentication replaces it without touching pages. The sign-in, forgot / reset password and SSO screens under `/auth/*` are still the static mock-ups with their state switchers.

## Known limits

- The data server stores everything unprotected and in memory (gone when it stops), and the application rules still run in the browser, so anyone who can reach the server or open developer tools can read or change anything. The API hides secrets (static QR code, live dynamic codes) from non-hosts, but that only becomes real protection with real rules on a real server. In the `localStorage` fallback the data is per browser profile. There is no email delivery; invitations only add the person to the directory and reminders are in-app.
- Other tabs and devices see changes within about a second.
- Camera scanning needs HTTPS or `localhost`. To scan with a phone against a dev server, serve it over HTTPS.
- The rotating QR depends on the presenter tab staying open; browsers throttle background tabs, so keep it visible (the page rotates immediately when it becomes visible again).
- Buildings and their coordinates are fixed reference data (`src/domain/reference.ts`).
