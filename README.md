# AttendX

Meetings, rooms and QR-based attendance, built with React 18, TypeScript and the EPAM UUI (`@epam/uui` 6.5.5, Promo theme).

The app keeps its data in a **SQLite database file** (`data/attendx.db`) that the dev server (`npm run dev` / `npm run preview`) hosts, behind an API-shaped layer. The data survives restarts, and every open tab, browser and device shares and live-updates the same data, so a meeting you host on a laptop shows up for an invited person on a phone ([Use it from a phone](#use-it-from-a-phone)). You can inspect the data at `/debug/db` ([Inspect the data](#inspect-the-data)). With no data server at all (for example the built `dist/` on a plain static host) it falls back to the browser's `localStorage`, and says so in a banner. You sign in with a username and password ([Signing in](#signing-in)).

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build
npm test           # unit + API flow tests (vitest)
```

The theme loads Source Sans Pro from EPAM's CDN; offline it falls back to a system font.

Needs **Node 22.13 or newer** (the database uses Node's built-in `node:sqlite`, so there is nothing extra to install).

## Where the data is stored

| | |
|---|---|
| File | `data/attendx.db` in the project folder (gitignored: it holds password hashes and QR secrets). Change it with the `ATTENDX_DB` environment variable, e.g. `ATTENDX_DB=D:/attendx/attendx.db`; `ATTENDX_DB=:memory:` keeps nothing on disk |
| What is in it | One snapshot of the whole app database with a revision number, plus the last 5 snapshots that were replaced on purpose (*Reset demo data*, or a newer data format) in `snapshot_backup`. Open it with any SQLite tool, or read it at `/debug/db` |
| Concurrency | A write only succeeds if it was based on the latest revision; the database checks that, so two tabs, devices or even two server processes on the same file never overwrite each other. A conflicting change is re-applied on top of the newer data |
| Startup | The terminal prints `Data: SQLite file ...` so you can see which file is in use |
| Fresh start | Stop the server and delete the `data/` folder, or use *Developer tools → Reset demo data* (the old data is kept as a backup row) |

The sample meetings are created around the date of the first run, so after a few days they are old; use *Reset demo data* to get fresh ones.

## Use it from a phone

A phone has to reach the computer that runs the app, and it has to be **https**: browsers only allow password sign-in (WebCrypto) and the camera on https or `localhost`, so `http://192.168.x.x:5173` shows a sign-in error on a phone.

1. Put the phone and the computer on the same Wi-Fi.
2. On the computer run `npm run dev:lan` (hot reload) or `npm run serve` (builds, then serves the production build on port 4173). Both listen on the network and use a self-signed certificate.
3. Open the **Network** address the terminal prints (for example `https://10.0.0.5:5173`) on the phone, and accept the certificate warning ("Advanced → continue"). The first time, Windows may ask whether Node.js may accept connections on private networks: allow it.
4. Sign in as a different person than on the computer. Both see the same meetings, live.

If a screen shows a yellow *"This device is not connected to a data server"* banner, that device is working on its own private copy of the data (the page was opened from a host that has no data server, such as a static host or an old tab); open the address of the machine running `npm run dev:lan` instead. A red *"Can't reach the data server"* banner means the connection dropped; the screen keeps the last data and reconnects by itself.
## Inspect the data

While `npm run dev` (or `npm run preview`) is running, the whole database is readable in the browser:

| URL | Shows |
|---|---|
| `/debug/db` | Revision, row count per table, and every table |
| `/debug/db/meetings` | One table: `people`, `rooms`, `meetings`, `qrSessions`, `scans`, `records`, `history` |
| `/api/db` | The raw snapshot the app loads (`{ rev, state }`); `rev` goes up on every write |

Account menu → *Developer tools* also says where the data currently lives and links to `/debug/db`. The data lives in the SQLite file described above, so it is shared by every browser and device that opens the app and **is kept when you stop the server**. *Reset demo data* in the developer tools replaces it with fresh sample data (the previous data is kept as a backup row). The `/debug` and `/api/db` routes expose everything, including QR secrets and check-in codes, to anyone who can reach the server, so only use `npm run dev:lan` / `npm run serve` on a network you trust. `/debug/db` hides password hashes; `/api/db` cannot, because the app itself reads them from there.

## Signing in

Open the app and you land on the sign-in page. Sign in with a **username** (the part of the work email before the `@`) or the full work email, plus a password. Every sample account uses the same demo password, **`AttendX@2026`**; the sign-in page also has a *Demo accounts* picker that fills the form for you.

| Username | Role | Notes |
|---|---|---|
| `ashwath` | Admin | Rooms and people; reads every published meeting. Cannot host or be invited |
| `amirta.varshini` | Employee | Hosts *Sprint planning* (in progress, Dynamic QR) |
| `elzin`, `kaviyashree`, `kesika`, `lohieth` | Employee | Invited to *Sprint planning* |
| `kaviyashree` | Employee | Also hosts *Design review* (Static QR) |
| `selva`, `srijeeta`, `swetha`, `varshini` | Employee | |

All ten sample people are Active, so everyone can sign in; there is no sample Invited or Suspended account.

- Your sign-in belongs to **one browser tab** (it lives in `sessionStorage`). Open two tabs and sign in as different people to see a host and a participant side by side. Closing the tab signs you out; *Account menu → Sign out* does it explicitly.
- Opening a link to a page while signed out sends you to sign in first and brings you back to that page afterwards (including a scan link).
- Signing in reads the latest data from the data server first, and a tab that sat in the background refreshes as soon as you look at it again. So whoever you sign in as sees everything that changed while they were away, without a reload.
- Passwords are never stored: each account keeps a salted PBKDF2-SHA256 hash (600,000 iterations), checked with the browser's WebCrypto, so signing in needs `localhost` or https. A wrong password and an unknown username give the same message and take the same time. The demo hashes are in `src/api/demoCredentials.ts`, generated by `node scripts/make-demo-credentials.mjs`.
- The *Forgot password* and *SSO* screens are still static mock-ups.

## Try the whole flow in two tabs

Sample data is generated around the current date the first time you open the app, so something is always happening today.

1. **Tab 1**: sign in as `amirta.varshini` (the host). Open *Sprint planning* (in progress, Dynamic QR) → **Start entry QR**. The presenter shows a QR that rotates every 3 s, and under it a **6-digit check-in code**.
2. **Tab 2**: sign in as `elzin` (a participant). Open the same meeting → **Scan QR**. Scan with the camera on a device that has one, **or type the 6-digit code** from the presenter into *Check-in code*, or paste the scan link. The scan appears in tab 1 immediately.
3. In tab 1: **Stop QR** → **Start exit QR** → participants check in again → **Stop QR** (ends the meeting) → **Review attendance** → resolve *Needs review* rows → **Finalize**.

For static QR sign in as `kaviyashree` and open *Design review* (Amirta Varshini is invited): the host's QR page, with its check-in code, is available 30 minutes before the start and check-ins are accepted ±15 minutes around it.

Developer tools (account menu) also let you pretend the device is at / away from the building or has denied location, add network delay, make requests fail, and reset the demo data.

## What is implemented

| Area | Behaviour |
|---|---|
| Dashboard | Today's numbers, what is happening now, meetings you host, meetings you were invited to (admins: all), pending attendance reviews |
| Meetings | List with tabs, search, filters, sort, paging, CSV export (a table on wide screens, one card per meeting below 900 px; no participants column, though the CSV still lists them); create / edit / save as draft / publish / cancel; room conflict and capacity checks; RSVP; activity history; in-app reminder 15 minutes before |
| Room finder | Real availability for four days, drag to pick a slot |
| Sign-in | Username (or work email) and password, sign out, redirect back to the page you asked for; one session per browser tab |
| Attendance | Start / end meeting, static QR (download, copy link, share), dynamic entry and exit sessions with a rotating code, participant check-in by camera, by typing a 6-digit code, or by link, location validation, host review with manual override and finalize |
| Rooms | Cards, filters, availability timeline per day; admins add / edit / deactivate / delete (blocked while upcoming meetings exist) |
| People | Directory, filters, invite, change role, resend invitation, remove (admins) |

### Rules worth knowing

- **Roles** follow `er-diagram.md`: *Admin* manages rooms and people and can read every published meeting; *Employee* creates meetings and runs their own. Admins cannot create meetings, open QR codes or review attendance.
- **Start**: a host can start a meeting from 30 minutes before it begins. A scheduled meeting that was never started shows as *Missed* once its time has passed.
- **Static QR**: one code per meeting, accepted once per person during the window around the start time.
- **Dynamic QR**: the presenter tab issues a new code every 3 s; a code is redeemable for 10 s after it was issued, so closing the presenter kills the QR. Entry and exit are separate sessions; stopping the exit session ends the meeting.
- **Check-in code** (the second way to check in): every static meeting and every dynamic session also has a 6-digit code, shown next to the QR on the host's pages, which participants type on the scan page. It goes through exactly the same rules as a scan (invited people only, the attendance window, once per person, location check). A static meeting's code is fixed for the meeting. A dynamic session's code changes every 30 s, and each code stays redeemable for 60 s after it was issued (a QR that changes every 3 s is no use to someone reading digits off a screen), so it dies 60 s after the presenter tab closes, like the QR does after 10 s.
- **Attendance** (`src/domain/attendance.ts`): static valid scan → Present; dynamic needs a valid entry and exit; anything else needs review; no scan stays *Not marked* until the host finalizes, which records it as Absent. Manual changes require a reason and are audited.
- **Location**: when required, the scan is compared with the room's building coordinates and radius (GPS accuracy is subtracted). Denied permission blocks the scan; unavailable or far away flags it for review.
- The static QR secret, the live dynamic codes and the check-in codes are only ever returned to the meeting host.

## Architecture

```
src/
  domain/   Pure rules shared by UI and API: types, permissions, meeting lifecycle flags,
            attendance reconciliation, validation, QR codes, geo, time helpers
  api/      client.ts is the application API (async, permission-checked, validated).
            db.ts is the store: synchronous reads from a local copy, writes saved with a revision check (a
            conflicting write is re-applied on top of the newer data). backends.ts is where the data lives:
            the data server, or localStorage when the host has no data server. seed.ts builds demo data
  server/   dataServer.ts is the data server (GET/PUT /api/db, /debug/db), mounted into the Vite dev and preview servers;
            sqliteStore.ts keeps its snapshot in a SQLite file (a memory store is used in tests)
  state/    useLiveQuery (read + auto-refresh), current user, notifications, clock
  ui/       Shared components (shell, dialogs, form kit, states, QR image, meeting actions)
  pages/    One folder per area
```

Pages never touch storage: they call `api.*`. To move to a real backend, re-implement `src/api/client.ts` over HTTP (same method names, same `ApiError` codes) and keep `useLiveQuery` refreshing via polling or a socket. The ER diagram's Redis/PostgreSQL split maps to `qrSessions` (ephemeral, dropped when attendance is finalized) and everything else.

### Who is signed in

`src/api/session.ts` is the only place that knows who "me" is (a user id in `sessionStorage`), and `api.signIn` / `api.signOut` in `src/api/client.ts` are the only things that change it. Every other API call refuses with `UNAUTHENTICATED` when nobody is signed in (or the account was removed or suspended meanwhile), and `CurrentUserProvider` turns that into a redirect to the sign-in page. Sign-in details live in their own `credentials` table, apart from the people directory the UI receives. A real backend replaces `signIn` and the session with its own login and token.

## Known limits

- **Sign-in only controls what the UI shows, it does not protect the data.** The data server stores everything unprotected in a plain SQLite file, and the application rules, including the password check, run in the browser, so anyone who can reach the server or open developer tools can read or change anything, password hashes included. The API hides secrets (static QR code, live dynamic codes, check-in codes) from non-hosts, but that only becomes real protection with real rules on a real server.
- A 6-digit check-in code has a one in a million chance of being guessed per try. Nothing here limits the number of tries; a real backend must rate-limit them (and should lock accounts after repeated failed sign-ins, which this demo does not).
- People who are only *Invited* have no password and no way to set one yet, so they cannot sign in. In the `localStorage` fallback (a host with no data server) the data is per browser profile and not shared with other devices. There is no email delivery; invitations only add the person to the directory and reminders are in-app.
- Other tabs and devices see changes within about a second.
- Camera scanning needs HTTPS or `localhost`. To scan with a phone against a dev server, serve it over HTTPS.
- The rotating QR depends on the presenter tab staying open; browsers throttle background tabs, so keep it visible (the page rotates immediately when it becomes visible again).
- Buildings and their coordinates are fixed reference data (`src/domain/reference.ts`).
