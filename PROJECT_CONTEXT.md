# AttendX — Project Context (handoff snapshot)

Snapshot date: **2026-12-28**. Repo: `C:\Users\MuhammedAshwathA\AttendX`, remote `https://github.com/EziZ0/AttendX.git`, branch `main`.

> **How this file was made.** It was written at the start of a Claude Code session in which no earlier conversation existed, so it is reconstructed from the working tree, git state, `README.md`, `er-diagram.md`, `AttendX-Miro-wireframe-brief.md`, and a read of the source. Anything about *intent* that is not in those places (decisions made in chat, plans, reasons) is not captured here. Items I checked by running them are marked **verified**; everything else comes from reading code.

---

## 1. What AttendX is

A meetings, rooms and QR-based attendance web app for an EPAM-style organisation. Employees schedule meetings (in person, online or hybrid), book rooms, and take attendance with a **static** or **rotating dynamic** QR code. Admins manage rooms and the people directory and can read every published meeting.

- **Stack:** React 18.3, TypeScript 5.9 (strict), Vite 5, react-router-dom 6 (`HashRouter`), EPAM **UUI 6.5.5** (`@epam/uui`, `uui-core`, `uui-components`, `assets`) with the **Promo** theme, `qrcode.react` (render QR), `jsqr` (decode QR from camera), `vitest` 2 + `jsdom` for tests.
- **No real backend, but an in-memory database server.** (Added later on 2026-12-28; see §5 "In-memory database".) `npm run dev` / `npm run preview` host a small in-memory data server (`server/memoryDb.ts`, a Vite plugin) that stores the whole database as one JSON snapshot; inspect it at `/debug/db`. If no data server answers (e.g. `dist/` on a static host) the app falls back to browser `localStorage`. Either way the app talks to an API-shaped async layer (`src/api/client.ts`) and every open tab/browser shares and live-updates the same data.
- **No real authentication yet.** The app "acts as" a user picked in the account menu (per tab). The `/auth/*` screens are still static mock-ups.

## 2. Current status (as of this snapshot)

| Check | Result |
|---|---|
| `npm test` (vitest) | **Verified:** 3 files, **53 tests pass** (`domain.test.ts` 18, `client.test.ts` 27, `dataServer.test.ts` 8) |
| `npx tsc --noEmit` | **Verified:** exits 0, no errors |
| `npm run build` (tsc + vite build) | **Verified:** builds (only the usual >500 kB chunk warning). `dist/` is gitignored |
| Data server over real HTTP | **Verified** with curl against `vite` (dev) and `vite preview`: `/api/db`, `/api/db/rev`, `PUT` + stale `409`, `/debug/db`, `/debug/db/:table`, bad body `400`; the app's `index.html` is still served |
| Running the app in a browser | **Not done.** The UI path (`main.tsx` awaiting `initDb`, the Developer-tools data note and `/debug/db` link, cross-tab `BroadcastChannel` + 1 s polling) has not been exercised in a real browser |

### Git state — important

`HEAD` is still the **old static prototype**. The whole rewrite into a working local-first app is **uncommitted**:

- `git diff --stat HEAD`: **30 files changed, +4,633 / −3,668**.
- **Staged deletions** (`D `): `src/data.ts`, `src/pages/PrototypeIndex.tsx`, `src/pages/meetings/SchedulerView.tsx`, `src/utils/permissions.ts`.
- **Modified** (` M`): `README.md`, `index.html`, `package.json`, `package-lock.json`, `vite.config.ts`, `src/App.tsx`, `src/main.tsx`, `src/app.css`, `src/screens.ts`, `src/pages/Dashboard.tsx`, all of `src/pages/meetings/*` (AttendanceReview, DynamicQRPresentation, MeetingDetails, MeetingForm, MeetingList, RoomFinder, ScanQR, StaticQRPreview), `src/pages/participants/{InviteDialog,ParticipantList}.tsx`, `src/pages/rooms/{RoomForm,RoomList}.tsx`, `src/ui/{AppShell,Bits,Dialog,FormKit}.tsx`.
- **In-memory database work (added after the first version of this file):** new `server/memoryDb.ts`, `src/api/backends.ts`, `src/api/dataServer.test.ts`; rewritten `src/api/db.ts`; edited `src/api/client.ts`, `src/api/client.test.ts`, `src/main.tsx`, `src/ui/DevTools.tsx`, `vite.config.ts`, `tsconfig.json`, `README.md`. All uncommitted like the rest.
- **Untracked (new):** `server/`, `src/api/`, `src/domain/`, `src/state/`, `src/pages/meetings/{attendance.css,attendanceShared.tsx,meetings.css,useMeetingsData.ts}`, `src/pages/participants/{PeopleDialogs.tsx,participants.css}`, `src/pages/rooms/{roomView.ts,rooms.css}`, `src/ui/{Alerts,CancelMeetingDialog,DevTools,ErrorBoundary,MeetingActions,MeetingRow,QrImage,QrScanner,QueryView,Reminders}.tsx`, `src/ui/{avatar,csv}.ts`.
- This file (`PROJECT_CONTEXT.md`) is also new and untracked.
- Git warns that LF will be replaced by CRLF in several files (Windows autocrlf); harmless but noisy.
- Nothing has been committed or pushed from this work.

### Commit history (newest first)

```
1f42916 removed end date            (RoomFinder.tsx only; author ElzinM)
e95ce0e Added Room finder
a7994fc Revert "Added room finder"
20fb266 Added room finder
7b5d0e7 Employee view
a98af7a feat: changed to employee view
ad1110f Merge branch 'main' of https://github.com/EziZ0/AttendX
24450fe second commit
4bfda06 Merge pull request #1 from EziZ0/feature/dummy
1f39f2a demo
e6fff7b dummy
e113da8 inital
580a3b6 first commit
```
Remote branches: `origin/main`, `origin/feature/dummy`. Git user: Muhammed Ashwath.

### How the project evolved

1. **Prototype** (commit `580a3b6` onward, per the committed README): a "Meetings Portal – UUI prototype", front-end only, static data in `src/data.ts`, a **prototype index** page linking every screen/state, and a **DemoBar** "Prototype state" switcher persisted in the URL as `?state=…`. Host and Employee dashboards were separate (`/host`, `/employee`).
2. Employee view, then Room finder were added (commits above).
3. **Current uncommitted work:** replaced static data with a domain layer + API layer + localStorage DB + live queries, merged dashboards into one role-aware `/dashboard`, removed the prototype index and SchedulerView, added QR scanning/presenting, attendance review/finalize, people management, dev tools, tests.

---

## 3. Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc --noEmit && vite build
npm run preview
npm test           # vitest run
```
Theme font (Source Sans Pro) loads from EPAM's CDN; offline falls back to a system font. Camera scanning needs HTTPS or `localhost`.

### Two-tab demo flow (from README)

Sample data is generated relative to "now" on first load.

1. **Tab 1** (Anna Kowalski, host, default user): open *Sprint planning* (in progress, Dynamic QR) → **Start entry QR**. QR rotates every 3 s.
2. **Tab 2**: account menu → *Switch user and developer tools* → pick *Marcus Lee* → open the same meeting → **Scan QR**; paste the code or scan link (or use camera). Scan appears in tab 1 immediately.
3. Tab 1: **Stop QR** → **Start exit QR** → participants scan again → **Stop QR** (ends meeting) → **Review attendance** → resolve *Needs review* rows → **Finalize**.

Static QR: use *Design review* (host Priya Natarajan; Anna invited).

---

## 4. Roles and rules

Source of truth: `er-diagram.md`; implemented in `src/domain/permissions.ts` and enforced again in `src/api/client.ts`.

| | Admin | Employee |
|---|---|---|
| Create meetings | No | Yes |
| Edit/cancel/run a meeting | No | Only their own (host) |
| See meetings | Every **published** meeting (not drafts) | Own (host) + invited; drafts only for host |
| QR (static page, dynamic presenter), attendance review | No | Host only |
| Scan as participant | No | Invited, non-host, meeting has attendance |
| Rooms (create/edit/deactivate/delete) | Yes | No |
| People (invite, change role, resend, remove) | Yes | No |

### Meeting lifecycle (`src/domain/meetingFlow.ts`)

- `status`: Draft → Scheduled → In progress → Completed (or Cancelled before start). Display adds **Missed** (scheduled, time passed, never started).
- `phase`: Not Started → Started (dynamic) / In Progress (static or none) → Entry QR Active → In Progress → Exit QR Active → Ended → Attendance Finalized.
- **Start:** host can start from **30 min before** the start until the end time (`START_EARLY_MINUTES = 30`). Starting marks the host Present (if attendance is not `None`).
- **Edit/cancel:** only Draft, or Scheduled with phase Not Started. A published meeting can't go back to Draft. Cancelling a Draft **deletes** it (and its history).
- **Reply (RSVP):** invited non-host participants, while Scheduled and before the end.
- **Participants** always include the host; Suspended people are filtered out on save.

### Meeting form validation (`src/domain/validation.ts`)

- Draft needs only a title. Link, if present, must be `https://…`.
- Publish: date ≥ today; start/end required, end after start; not already past today; **room or online link required**; room must be active and capacity ≥ invitees **including host**; Static QR window 1–120 min; location radius 10–2000 m when location required.
- Room conflict: overlapping Scheduled/In progress/Completed meetings in the same room block publishing (touching slots OK; cancelled and drafts don't hold a room). Conflicts return titles masked to "Another booking" for people who can't see those meetings.
- Meeting type is derived: room+link → Hybrid, room only → In person, otherwise Online.
- Room validation: name required, building required, unique name per building (case-insensitive), capacity integer 1–200, floor −2..40.

### Attendance rules (`src/domain/attendance.ts`, `src/api/client.ts`)

- **Static QR:** one code per meeting (`staticQRCode`), accepted once per person within `windowMinutes` (default 15) before/after start. Valid scan → Present; any other recorded scan → Needs Review. The host's QR page becomes visible `max(30, window)` min before start and closes `window` min after start.
- **Dynamic QR:** separate **Entry** and **Exit** sessions. While running, a valid entry counts as Present (provisional). After the meeting ends: valid entry + valid exit → Present; entry without valid exit → Needs Review; exit without entry → Needs Review. **Stopping the Exit session ends the meeting.** Exit session requires an earlier entry session (phase In Progress).
- No scan → **Not Marked** until the host finalizes, which records **Absent**.
- **Finalize** requires phase Ended and **zero** Needs Review rows; then drops the meeting's `qrSessions` (stand-in for Redis TTL) and logs `ATTENDANCE_FINALIZED`.
- **Manual override** (Present/Absent) needs a reason; sets validation `Manual Override`; audited in history; not allowed after finalize. Overridden/finalized records are skipped by recompute.
- One scan per person per session type; repeats return `already-scanned`.
- **Dynamic code format:** `MTG-{meetingId}-{ENTRY|EXIT|STATIC}-{timestampMs}-{8 hex nonce}`. Rotated every **3 s** by the presenter tab calling `api.rotateQr`; the **previous** code stays valid; any code older than **10 s** (`QR_TTL_MS`) is dead even if rotation stopped.
- **Location** (`requireLocation` and a building with coordinates): device location vs building coordinates and `buildingRadius` (default 100 m). GPS accuracy is subtracted from distance before flagging. **Denied** → scan rejected (`location-denied`, nothing recorded). **Unavailable** → recorded as `Location Unavailable` → Needs Review. **Far** → `Different Location` → Needs Review.
- Secrets: the static QR code and live dynamic codes are only returned to the host (`forViewer`, `getQrState` is host-only; `getScanContext` never returns a code).

### Rooms and people rules

- Delete room is blocked while it has Scheduled/In-progress meetings that haven't ended (`CONFLICT` carrying a list of those meetings). Past meetings keep their record but lose the `roomId`.
- Rooms are "Maintenance" when `active=false`; otherwise Occupied while a booking covers now (`src/pages/rooms/roomView.ts`).
- People: can't change/remove yourself in a way that removes your admin role; must keep **≥ 1 admin**; can't remove someone who hosts upcoming meetings or drafts (`CONFLICT`); removing people strips them from future/unstarted meetings. Invite parses addresses, reports per-address result (invalid / already a participant / ok); invited people are created as `Invited`, department `Unassigned`. **No email is sent.**

---

## 5. Architecture

```
src/
  main.tsx, App.tsx     entry + routes (each page lazy-loaded)
  domain/               pure rules shared by UI and API
  api/                  the "backend": client.ts (public API), db.ts (store), backends.ts (server | localStorage), seed.ts, session.ts, devSettings.ts, errors.ts
  server/               memoryDb.ts: in-memory data server, mounted into the Vite dev and preview servers (outside src/, included by tsconfig)
  state/                React state: CurrentUser, useLiveQuery, useNotify, useNow, useMeetingActions, location
  ui/                   shared components (shell, dialogs, form kit, states, QR, meeting rows/actions, dev tools, reminders)
  pages/                one folder per area: auth, meetings, rooms, participants (+ Dashboard)
```

**Rule:** pages never touch storage — they call `api.*`. To add a real backend, re-implement `src/api/client.ts` over HTTP (same method names and `ApiError` codes) and make `useLiveQuery` refresh by polling/socket.

### Key mechanics

- **`api/db.ts`** — see "In-memory database" below. `DB_VERSION = 1` (bump to invalidate stored data / force reseed). Reads (`getDb()`) are synchronous against a local copy; `transact()` is **async** (returns a Promise), deep-clones (`structuredClone`), runs the mutator, and only saves if it doesn't throw (atomic); `notify()` fires listeners.
- **`api/client.ts`** — every call goes through `call()`, which applies artificial latency, optional forced failure, and resolves the acting user. Permission checks, validation, conflict checks and history logging live here. Errors are `ApiError` with `code` (`NOT_FOUND`, `FORBIDDEN`, `INVALID_STATE`, `VALIDATION`, `CONFLICT`, `UNAVAILABLE`) and optional payload (field errors, conflicting meetings, pending count). UI switches on `code`, never on message.
- **`api/session.ts`** — "who am I": per-tab `sessionStorage` key `attendx.session.userId`, default user id 1. **The only place that knows the current user**, so real auth replaces just this.
- **`api/devSettings.ts`** — `localStorage` key `attendx.dev`: `latency` (default 150 ms), `failRequests`, `location` (`real | at-building | far-away | denied | unavailable`).
- **`state/useLiveQuery`** — runs an API read, refreshes when stored data changes (any tab) or the acting user switches; keeps stale data visible while refreshing (`loading` vs `refreshing`).
- **`state/CurrentUser`** — loads `me` + `people`; shows an error state if the app can't start.
- **`ui/QueryView`** — standard loading/error/data wrapper. **`ui/ErrorBoundary`** — last-resort crash screen. **`ui/Reminders`** — in-app reminder shown once per meeting when it's about to start (15 min, if "remind everyone" is on). **`ui/csv.ts`** — CSV export that neutralises spreadsheet formula injection (`= + - @`).
- **Redis analogy:** the ER diagram's Redis/PostgreSQL split maps to `qrSessions` (ephemeral, dropped on finalize) vs everything else.

### In-memory database (added 2026-12-28)

Requested as "an in-memory db so I can check it"; the chosen design was a small server holding the data in memory (over a pure in-browser store or just a viewer). Business rules still run in the browser (`client.ts`); the server only stores and serves one JSON snapshot.

- **`server/memoryDb.ts`** — `createMemoryDb()` request handler + `memoryDbPlugin()` Vite plugin (hooks `configureServer` and `configurePreviewServer`, so `npm run dev` and `npm run preview` both host it; no second process). State lives in that process's memory: **stopping the server wipes it**. Routes: `GET /api/db` → `{rev,state}` (`state` is `null` until a client seeds it); `GET /api/db/rev`; `PUT /api/db` with `{baseRev,state,force?}` → `{rev}` or `409` + latest snapshot when `baseRev` is stale; `GET /debug/db` (rev, per-table counts, everything, pretty-printed); `GET /debug/db/:table`. Body limit 10 MB. Uses small local `Req`/`Res` interfaces because `@types/node` is not installed.
- **`src/api/backends.ts`** — `Backend` interface (`load`, `save(baseRev,state,force)`, `watch`) with two implementations: `createServerBackend()` (fetch with 2 s timeout; HTML/non-JSON/404 reply = "no server"; `watch` polls `/api/db/rev` every 1 s and listens on a `BroadcastChannel`) and `createBrowserBackend()` (localStorage keys `attendx.db` + `attendx.db.rev`, in-memory fallback if storage is blocked, `storage` event for `watch`, plus sync `loadSync/saveSync`).
- **`src/api/db.ts`** — `initDb()` (called in `main.tsx` before first render; never rejects) tries the data server and falls back to the browser backend; `getDb()` lazily boots the browser backend if `initDb` was never called (this is what tests use); `getDbMode()` → `'server' | 'browser'`. `transact()` and `refresh()` run one at a time per tab; a save with a stale revision gets the latest snapshot back and the mutator is **re-run on the newer data** (up to 5 attempts), so concurrent writers don't lose changes. An empty or old-version store is seeded with `buildSeed()`; if the server restarted and lost its data, the next change or poll recreates the demo data. `resetDb()` is now async (force-writes a fresh seed).
- **Consequences for code:** `transact` returns a Promise, so `call()` in `client.ts` returns `Promise<Awaited<T>>`, and `submitScan`/`invitePeople` are typed `Promise<…>`. Mutators must stay pure over the draft because they can run twice. Tests `await resetDb()`.
- **Where to look:** Developer tools dialog states which store is active and links to `/debug/db`; README has an "Inspect the data" section.
- **Security note:** `/api/db` and `/debug/db` expose everything, including QR secrets, with no authentication. Vite binds to localhost by default; don't use `--host` with real data.

### Routes (`src/App.tsx`)

| Path | Screen |
|---|---|
| `/auth/sign-in`, `/auth/forgot`, `/auth/reset`, `/auth/sso` | Static mock-ups with DemoBar state switchers (outside `CurrentUserProvider`) |
| `/` → `/dashboard` | Dashboard (role-aware) |
| `/meetings` | MeetingList (tabs, search, filters, sort, paging, CSV export) |
| `/meetings/new`, `/meetings/:id/edit` | MeetingForm (create / edit / save draft / publish) with embedded RoomFinder |
| `/meetings/:id` | MeetingDetails (history, RSVP, actions) |
| `/meetings/:id/qr/static` | StaticQRPreview (host: download, copy link, share) |
| `/meetings/:id/qr/dynamic` | DynamicQRPresentation (presenter; rotates code) |
| `/meetings/:id/scan` | ScanQR (camera, paste, or `?code=` link) |
| `/meetings/:id/attendance/review` | AttendanceReview (override, finalize) |
| `/rooms` | RoomList (cards, filters, availability timeline) |
| `/rooms/new`, `/rooms/:id/edit` | RoomForm |
| `/participants` | ParticipantList (directory, invite, role, resend, remove) |
| `*` | → `/dashboard` |

Nav (`AppShell`): Dashboard, Meetings, Rooms, People (collapses into a burger). Account menu → "Switch user and developer tools" (`DevTools` dialog: acting-as picker, device-location override, network delay, fail requests, reset demo data).

### Domain data model (`src/domain/types.ts`)

Ids are **numbers**; dates are local `YYYY-MM-DD`, times `HH:mm` (time zone of the viewer; nothing depends on UTC offset).

`Person {id,name,email,department,title,role:'Admin'|'Employee',status:'Active'|'Invited'|'Suspended',invitedAt?}` · `Room {id,name,building,floor,capacity,equipment[],description,active}` · `Meeting {id,title,date,start,end,roomId|null,link,type,host,participantIds[],responses{},status,agenda,reminder,attendanceMethod:'Static QR'|'Dynamic QR'|'None',attendanceConfig{windowMinutes,buildingId,buildingRadius,requireLocation}|null,phase,staticQRCode|null,cancelNote|null,createdAt,updatedAt}` · `QRSession` · `AttendanceScan` · `AttendanceRecord {…,attendanceStatus,validationStatus,entryScan,exitScan,manualOverride,overrideReason,finalizedAt}` · `HistoryEntry {action ∈ MEETING_CREATED|UPDATED|PUBLISHED|CANCELLED|STARTED|ENDED, QR_SESSION_STARTED|STOPPED, ATTENDANCE_OVERRIDDEN|FINALIZED}` · `DbState {version,people,rooms,meetings,qrSessions,scans,records,history,seq}`.

Reference data (fixed, `src/domain/reference.ts`): buildings **HQ North** (40.7580, −73.9855), **HQ South** (40.7489, −73.9680), **Annex** (40.7614, −73.9776); equipment options; room timelines show 08:00–18:00 by default.

### API surface (`api` in `src/api/client.ts`)

People/session: `me`, `listPeople`, `invitePeople`, `setPersonRole`, `resendInvitation`, `removePeople`.
Rooms: `listRooms`, `getRoom`, `listBookings({date|from})`, `createRoom`, `updateRoom`, `deleteRoom`.
Meetings: `listMeetings`, `getMeeting`, `saveMeeting(input,{id?,draft})`, `cancelMeeting`, `respond`, `startMeeting`, `endMeeting`.
QR: `getQrState`, `startQrSession`, `rotateQr`, `stopQrSession`.
Attendance: `getScanContext`, `submitScan` (returns outcomes — `entry-recorded | exit-recorded | present | needs-review | expired | invalid | already-scanned | window-closed | location-denied` — instead of throwing for expected rejections), `getAttendance`, `overrideAttendance`, `finalizeAttendance`.
Maintenance: `resetDemoData`.

### Seed / demo data (`src/api/seed.ts`)

- **People (13):** Anna Kowalski (id 1, Employee, default, Engagement Manager), Marcus Lee 2, Priya Natarajan 3, Tomasz Nowak 4, Sofia Ricci 5, Daniel Okafor 6, Hana Sato 7 (Invited), Liam Murphy 8, Elena Petrova 9, Omar Haddad 10 (**Suspended**), Grace Chen 11, Viktor Horvat 12 (Invited), **Rahul Verma 13 (Admin)**. All `@epam.com`.
- **Rooms (8):** Aurora, Borealis, Cascade, Delta (**inactive**/refit), Everest (30 seats), Fjord, Glacier, Horizon — across HQ North / HQ South.
- **Meetings:** today — 101 *Sprint planning* (In progress, Dynamic QR, host Anna, room Aurora), 102 *Design review: booking flow* (Static QR, host Priya, Borealis), 103 *Client sync – Northwind* (online), plus filler bookings 120–125 to make room timelines busy; tomorrow — 104 *Quarterly business review* (Dynamic), 105 *Onboarding* (Static), 126 *Team lunch*; +2 days — 106; +3 days — 109 *Hiring panel* (Draft); yesterday — 107 *Retrospective* (finalized, includes a manual override), 110 *Weekly sync* (ended, **needs review** rows), 108 *Vendor call* (cancelled). Times for 101/102/103 are derived from the current clock. Sequences start at: person 14, room 9, meeting 300.

### Tests

- `src/domain/domain.test.ts` — reconcile rules, QR codes, meeting/room validation, permissions/flags, scan availability, static QR visibility window, geo distance.
- `src/api/client.test.ts` — visibility & permissions (drafts, admin read-only, host-only actions, static QR secret hidden), creating/editing/cancelling meetings, room conflicts and masking, lifecycle (30-min start lead), RSVP, **end-to-end dynamic QR** (entry → exit → review → finalize), rotated/expired/foreign codes, previous-code grace, location rules, ordering of sessions, static QR window and radius, room delete/duplicate/inactive rules, invites and last-admin protection, removing hosts. Uses a faked clock "Mon 28 Dec 2026, 10:00".
- `src/api/dataServer.test.ts` — the real data-server handler behind a fake `fetch`: revisions and stale-write `409`/force, HTML-instead-of-JSON means "no server", `/debug/db` output and unknown-table `404`, a second client joining without reseeding, two clients writing concurrently (mutator re-run, both changes kept), a throwing mutator saves nothing, recovery after a server restart, fallback to the browser store. Polling and `BroadcastChannel` are stubbed out there.
- UI components and pages have **no automated tests**.

---

## 6. Reference documents in the repo

| File | What it is | Status |
|---|---|---|
| `README.md` | Current, accurate description of the working app (modified, uncommitted). The committed version still describes the old prototype | Current |
| `er-diagram.md` + `image.png` | Production schema (PostgreSQL: roles, users, rooms, meetings, meeting_participants, meeting_history) and Redis QR-session design, reconciliation pseudocode, permission model, indexing, migration notes. `image.png` is the rendered ER diagram (made with Eraser) | Design reference |
| `AttendX-Miro-wireframe-brief.md` | Brief for building a Miro wireframe board from the **old prototype** (commit `580a3b6`): 15 catalog entries / 93 screen-state combos with `?state=` links, walkthroughs, reviewer picker | **Outdated** for everything except `/auth/*`; "Board publication and click-through testing in Miro are pending" |

### Where the app deliberately differs from `er-diagram.md`

- IDs are numeric (`Person.id`) rather than `employee_id varchar`; no `password_hash`/`roles` table (role is a string on `Person`).
- Extra `Draft` meeting status and extra person fields (department, title, `Invited`/`Suspended`).
- `meeting_participants` is split into `meeting.participantIds`/`responses` + `records` (attendance); `meeting_history` carries actor and detail.
- `qrSessions`, scans and records live in the same store (the ER diagram keeps scans/sessions in Redis and only final attendance in PostgreSQL).
- Rooms: the ER diagram says "optional (online meetings)"; implemented as *room or link required*. Room fields are richer (building, floor, equipment).
- Buildings with coordinates are reference data in code (the ER diagram says a `buildings` table "can be added if location validation needed").

---

## 7. Known limits and rough edges

- **Not secure by design:** the in-memory data server is unauthenticated and the rules run in the browser, so anyone who can reach the server or open dev tools can read or change anything (in the localStorage fallback, anyone with dev tools). The API hides secrets from non-hosts, but that is only real protection with real rules on a real server.
- **In-memory means temporary:** restarting `vite`/`vite preview` clears the data (the next load recreates the demo data). Changes made elsewhere show up within about a second (1 s polling; same-browser tabs also get a `BroadcastChannel` nudge).
- **No email delivery:** invitations only add the person to the directory; reminders are in-app.
- **Auth not built:** `SignIn`, `ForgotPassword`, `ResetPassword`, `Sso` under `src/pages/auth/` are static mock-ups; `src/screens.ts` and `src/ui/DemoBar.tsx` (the `?state=` switcher) now exist **only** for them.
- **Presenter tab must stay visible:** the rotating QR is driven by the presenter page (3 s timer; browsers throttle background tabs; it rotates immediately on `visibilitychange`).
- **Camera:** needs HTTPS or `localhost`; to test on a phone against the dev server, serve over HTTPS.
- Buildings/coordinates are fixed in code.
- Third-party UUI logs a harmless `[RouterContext] there is not Router Adapter provided` notice (from the old README).
- `.gitignore` contains only `node_modules` and `dist`. `.codemie/` exists but is empty.

## 8. Suggested next steps (my inference from the repo — not decisions made by the user)

1. **Commit the refactor** in logical chunks (domain/api/state → UI components → pages → docs/tests). Right now the only copy of this work is the working tree.
2. Run `npm run build` and click through the two-tab flow in a browser to confirm nothing regressed (only tests and type-check were run).
3. Decide the fate of `AttendX-Miro-wireframe-brief.md` (regenerate for the current UI, or retire it).
4. Wire authentication: implement sign-in against `src/api/session.ts`, then retire the DemoBar/`screens.ts` mock-ups and the "Switch user" picker.
5. Build a real backend by re-implementing `src/api/client.ts` over HTTP (Postgres + Redis per `er-diagram.md`); add polling/socket refresh to `useLiveQuery`.
6. Add UI-level tests (scan page, presenter, attendance review) — currently only domain and API logic are covered.
