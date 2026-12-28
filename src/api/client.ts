// The application API. Everything the UI knows about data goes through here; swapping this module for HTTP calls
// is the only change a real backend needs. Rules (permissions, conflicts, validation) are enforced here, not in pages.
import type {
    AttendanceRecord, AttendanceScan, AttendanceStatus, DbState, HistoryEntry, Meeting, MeetingInput, Person, QRSession, QRSessionType, Response, Room, RoomInput, UserRole, ValidationStatus,
} from '../domain/types';
import { ApiError } from './errors';
import { getDb, resetDb, syncDb, transact } from './db';
import { getDevSettings } from './devSettings';
import { NO_SUCH_ACCOUNT, verifyPassword } from './password';
import { clearSession, getSessionUserId, setSessionUserId } from './session';
import { buildingById, buildingByName } from '../domain/reference';
import { distanceMeters } from '../domain/geo';
import { extractCode, makeQrCode, makeShortCode, parseQrCode, parseShortCode, QR_TTL_MS, SHORT_CODE_ROTATION_SECONDS, SHORT_CODE_TTL_MS } from '../domain/qr';
import { toDateStr } from '../domain/time';
import { emptyRecord, reconcile, summarize } from '../domain/attendance';
import { canCreateMeeting, canManageMeeting, canManagePeople, canManageRooms, canScanAsParticipant, canViewMeeting, isAdmin, isHost, isParticipant } from '../domain/permissions';
import { endOf, scanAvailability, startOf } from '../domain/meetingFlow';
import { EMAIL_RE, meetingTypeFor, roomConflicts, validateMeeting, validateRoom } from '../domain/validation';
import type { FieldErrors, MeetingField, RoomField } from '../domain/validation';

// ---- plumbing ---------------------------------------------------------------------------------------------

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The artificial latency and injected failure from the developer tools. */
async function network(): Promise<void> {
    const dev = getDevSettings();
    if (dev.latency > 0) await wait(dev.latency * (0.6 + Math.random() * 0.8));
    if (dev.failRequests) throw new ApiError('UNAVAILABLE', 'The service is not responding. Check your connection and try again.');
}

/** Wraps a handler with latency, optional injected failure and the signed-in user. Refuses when nobody is signed in. */
async function call<T>(fn: (ctx: Ctx) => T): Promise<Awaited<T>> {
    await network();
    const id = getSessionUserId();
    const user = id === null ? undefined : getDb().people.find((p) => p.id === id);
    // Also covers a session that outlived its account: someone removed or suspended in another tab or browser.
    if (!user || user.status === 'Suspended') throw new ApiError('UNAUTHENTICATED', 'Sign in to continue.');
    // Writes return a promise (they are saved to the data store); reads return the value directly.
    return await fn({ user, now: new Date() });
}

interface Ctx { user: Person; now: Date }

const notFound = (what: string) => new ApiError('NOT_FOUND', `${what} not found.`);
const forbidden = (msg = 'You do not have permission to do that.') => new ApiError('FORBIDDEN', msg);
const invalid = (msg: string) => new ApiError('INVALID_STATE', msg);

const findMeeting = (db: DbState, id: number): Meeting => db.meetings.find((m) => m.id === id) ?? (() => { throw notFound('Meeting'); })();
const personName = (db: DbState, id: number) => db.people.find((p) => p.id === id)?.name ?? 'Someone';

function logHistory(db: DbState, meetingId: number, action: HistoryEntry['action'], actorId: number, now: Date, detail: string | null = null) {
    db.history.push({ id: db.seq.history++, meetingId, action, actorId, at: now.toISOString(), detail });
}

/** Meeting visible to the acting user, or the right error. Hides existence from people who cannot see it. */
function visibleMeeting(db: DbState, id: number, user: Person): Meeting {
    const m = findMeeting(db, id);
    if (!canViewMeeting(m, user)) throw notFound('Meeting');
    return m;
}

function hostMeeting(db: DbState, id: number, user: Person): Meeting {
    const m = visibleMeeting(db, id, user);
    if (!canManageMeeting(m, user)) throw forbidden('Only the meeting host can do that.');
    return m;
}

/** The static QR secret (and the short code that stands in for it) is only ever sent to the host; everyone else would be able to "scan" without being there. */
const forViewer = (m: Meeting, user: Person): Meeting =>
    (m.staticQRCode || m.staticShortCode) && !canManageMeeting(m, user) ? { ...m, staticQRCode: null, staticShortCode: null } : m;

const recordOf = (db: DbState, meetingId: number, participantId: number): AttendanceRecord => {
    let r = db.records.find((x) => x.meetingId === meetingId && x.participantId === participantId);
    if (!r) {
        r = emptyRecord(meetingId, participantId);
        db.records.push(r);
    }
    return r;
};

/** One record per participant; the host is marked present when the meeting starts. */
function ensureRecords(db: DbState, m: Meeting) {
    m.participantIds.forEach((pid) => recordOf(db, m.id, pid));
    db.records = db.records.filter((r) => r.meetingId !== m.id || m.participantIds.includes(r.participantId));
}

/** Recompute automatic statuses from scans. Manual overrides and finalized records are left alone. */
function recompute(db: DbState, m: Meeting) {
    const ended = m.phase === 'Ended' || m.phase === 'Attendance Finalized';
    db.records
        .filter((r) => r.meetingId === m.id && !r.manualOverride && !r.finalizedAt && r.participantId !== m.host)
        .forEach((r) => {
            const entry = db.scans.filter((s) => s.meetingId === m.id && s.participantId === r.participantId && s.sessionType === 'Entry').at(-1) ?? null;
            const exit = db.scans.filter((s) => s.meetingId === m.id && s.participantId === r.participantId && s.sessionType === 'Exit').at(-1) ?? null;
            const rec = reconcile(m, entry, exit, ended);
            r.entryScan = entry;
            r.exitScan = exit;
            r.attendanceStatus = rec.attendanceStatus;
            r.validationStatus = rec.validationStatus;
        });
}

const stopSessions = (db: DbState, meetingId: number, now: Date) =>
    db.qrSessions.filter((s) => s.meetingId === meetingId && !s.endedAt).forEach((s) => { s.endedAt = now.toISOString(); });

// ---- view models ------------------------------------------------------------------------------------------

export interface MeetingDetail {
    meeting: Meeting;
    room: Room | null;
    host: Person;
    participants: Person[];
    history: (HistoryEntry & { actor: string })[];
    myRecord: AttendanceRecord | null;
    /** Host/admin only: every participant's record. */
    records: AttendanceRecord[] | null;
}

export interface Booking {
    meetingId: number;
    roomId: number;
    date: string;
    start: string;
    end: string;
    /** Hidden ("Booked") from people who cannot see the meeting. */
    title: string;
    /** False when the viewer cannot open the meeting (title is masked). */
    visible: boolean;
    mine: boolean;
}

export interface QrState {
    meeting: Meeting;
    session: QRSession | null;
    scanned: { participant: Person; scan: AttendanceScan }[];
    totalParticipants: number;
}

export type ScanOutcome =
    | 'entry-recorded'
    | 'exit-recorded'
    | 'present'
    | 'needs-review'
    | 'expired'
    | 'invalid'
    | 'already-scanned'
    | 'window-closed'
    | 'location-denied';

export interface ScanResult {
    outcome: ScanOutcome;
    validationStatus: ValidationStatus;
    scannedAt: string;
    /** Distance from the building in metres, when it was measured. */
    distance: number | null;
}

export type ScanLocation = { latitude: number; longitude: number; accuracy: number | null } | { error: 'denied' | 'unavailable' } | null;

/** A meeting reduced to what is safe to show someone who may not be allowed to open it. */
export interface MeetingSummary { id: number; title: string; date: string; start: string; end: string; visible: boolean }

const summarizeFor = (m: Meeting, user: Person): MeetingSummary => {
    const visible = canViewMeeting(m, user);
    return { id: m.id, title: visible ? m.title : 'Another booking', date: m.date, start: m.start, end: m.end, visible };
};

export interface InviteResult { email: string; ok: boolean; reason?: string; person?: Person }

// ---- the API ----------------------------------------------------------------------------------------------

const SIGN_IN_FAILED = 'The username or password is incorrect.';

export const api = {
    // Sign-in ------------------------------------------------------------------------------------------------
    /**
     * Signs this tab in with a username (or work email) and password. The latest data is read first, so the view you land
     * on shows everything that changed while you were away, and so a removed or suspended account cannot sign in on a
     * stale copy. A wrong username and a wrong password give the same answer and take the same time.
     */
    signIn: async (identifier: string, password: string): Promise<Person> => {
        const login = identifier.trim().toLowerCase();
        const errors: FieldErrors<'username' | 'password'> = {};
        if (!login) errors.username = 'Enter your username or work email.';
        if (!password) errors.password = 'Enter your password.';
        if (Object.keys(errors).length) throw new ApiError<FieldErrors<'username' | 'password'>>('VALIDATION', 'Fix the highlighted fields.', errors);

        await network();
        await syncDb();
        const db = getDb();
        const byEmail = db.people.find((p) => p.email.toLowerCase() === login);
        const cred = db.credentials.find((c) => c.username === login) ?? (byEmail ? db.credentials.find((c) => c.personId === byEmail.id) : undefined);
        const passwordOk = await verifyPassword(password, cred ?? NO_SUCH_ACCOUNT);
        const person = cred ? db.people.find((p) => p.id === cred.personId) : undefined;
        if (!cred || !person || !passwordOk) throw new ApiError('UNAUTHENTICATED', SIGN_IN_FAILED);
        // Only said once the password is right, so it cannot be used to find out who has an account.
        if (person.status === 'Suspended') throw new ApiError('FORBIDDEN', 'This account is suspended. Contact an administrator.');
        setSessionUserId(person.id);
        return person;
    },

    /** Ends this tab's session. Nothing is stored server-side, so there is nothing to wait for. */
    signOut: (): void => clearSession(),

    // People -------------------------------------------------------------------------------------------------
    me: () => call(({ user }) => user),
    listPeople: () => call(() => [...getDb().people]),

    // Rooms --------------------------------------------------------------------------------------------------
    listRooms: () => call(() => [...getDb().rooms]),
    getRoom: (id: number) => call(() => getDb().rooms.find((r) => r.id === id) ?? (() => { throw notFound('Room'); })()),

    /** Every booking on a date, from all meetings. Titles are only revealed for meetings you can see. */
    listBookings: (opts: { date?: string; from?: string } = {}) =>
        call(({ user }): Booking[] =>
            getDb().meetings
                .filter((m) => m.roomId !== null && m.status !== 'Cancelled' && m.status !== 'Draft' && (opts.date ? m.date === opts.date : opts.from ? m.date >= opts.from : true))
                .map((m) => ({
                    meetingId: m.id,
                    roomId: m.roomId!,
                    date: m.date,
                    start: m.start,
                    end: m.end,
                    title: canViewMeeting(m, user) ? m.title : 'Booked',
                    visible: canViewMeeting(m, user),
                    mine: isHost(m, user),
                })),
        ),

    createRoom: (input: RoomInput) =>
        call(({ user }) => {
            if (!canManageRooms(user)) throw forbidden('Only administrators can create rooms.');
            return transact((db) => {
                const errors = validateRoom(input, db.rooms);
                if (Object.keys(errors).length) throw new ApiError<FieldErrors<RoomField>>('VALIDATION', 'Fix the highlighted fields.', errors);
                const room: Room = { id: db.seq.room++, name: input.name.trim(), building: input.building!, floor: input.floor, capacity: input.capacity!, equipment: input.equipment, description: input.description.trim(), active: input.active };
                db.rooms.push(room);
                return room;
            });
        }),

    updateRoom: (id: number, input: RoomInput) =>
        call(({ user }) => {
            if (!canManageRooms(user)) throw forbidden('Only administrators can edit rooms.');
            return transact((db) => {
                const room = db.rooms.find((r) => r.id === id);
                if (!room) throw notFound('Room');
                const errors = validateRoom(input, db.rooms, id);
                if (Object.keys(errors).length) throw new ApiError<FieldErrors<RoomField>>('VALIDATION', 'Fix the highlighted fields.', errors);
                Object.assign(room, { name: input.name.trim(), building: input.building!, floor: input.floor, capacity: input.capacity!, equipment: input.equipment, description: input.description.trim(), active: input.active });
                return room;
            });
        }),

    /** Rooms with upcoming meetings cannot be deleted; the error carries those meetings so the UI can list them. */
    deleteRoom: (id: number) =>
        call(({ user, now }) => {
            if (!canManageRooms(user)) throw forbidden('Only administrators can delete rooms.');
            return transact((db) => {
                const room = db.rooms.find((r) => r.id === id);
                if (!room) throw notFound('Room');
                const upcoming = db.meetings.filter((m) => m.roomId === id && (m.status === 'Scheduled' || m.status === 'In progress') && endOf(m) > now);
                if (upcoming.length) throw new ApiError<MeetingSummary[]>('CONFLICT', `${room.name} has upcoming meetings.`, upcoming.map((m) => summarizeFor(m, user)));
                db.rooms = db.rooms.filter((r) => r.id !== id);
                // Past meetings keep the booking for history; they just lose the live room reference.
                db.meetings.filter((m) => m.roomId === id).forEach((m) => { m.roomId = null; });
            });
        }),

    // Meetings -----------------------------------------------------------------------------------------------
    listMeetings: () => call(({ user }) => getDb().meetings.filter((m) => canViewMeeting(m, user)).map((m) => forViewer(m, user))),

    getMeeting: (id: number) =>
        call(({ user }): MeetingDetail => {
            const db = getDb();
            const meeting = visibleMeeting(db, id, user);
            const manage = canManageMeeting(meeting, user) || isAdmin(user);
            return {
                meeting: forViewer(meeting, user),
                room: db.rooms.find((r) => r.id === meeting.roomId) ?? null,
                host: db.people.find((p) => p.id === meeting.host)!,
                participants: meeting.participantIds.map((pid) => db.people.find((p) => p.id === pid)).filter((p): p is Person => !!p),
                history: db.history.filter((h) => h.meetingId === id).map((h) => ({ ...h, actor: personName(db, h.actorId) })).reverse(),
                myRecord: db.records.find((r) => r.meetingId === id && r.participantId === user.id) ?? null,
                records: manage ? db.records.filter((r) => r.meetingId === id) : null,
            };
        }),

    saveMeeting: (input: MeetingInput, opts: { id?: number; draft: boolean }) =>
        call(({ user, now }) => {
            if (!canCreateMeeting(user)) throw forbidden('Only employees can create meetings.');
            return transact((db) => {
                const existing = opts.id ? findMeeting(db, opts.id) : null;
                if (existing) {
                    if (!canManageMeeting(existing, user)) throw forbidden('Only the meeting host can edit it.');
                    if (existing.status !== 'Draft' && !(existing.status === 'Scheduled' && existing.phase === 'Not Started')) throw invalid('This meeting has already started, so it can no longer be edited.');
                    if (existing.status === 'Scheduled' && opts.draft) throw invalid('A published meeting cannot go back to draft. Cancel it instead.');
                }
                const room = db.rooms.find((r) => r.id === input.roomId) ?? null;
                if (input.roomId !== null && !room) throw notFound('Room');
                const errors = validateMeeting(input, { now, room, draft: opts.draft });
                if (Object.keys(errors).length) throw new ApiError<FieldErrors<MeetingField>>('VALIDATION', 'Fix the highlighted fields.', errors);

                if (!opts.draft && room && input.date && input.start && input.end) {
                    const clashes = roomConflicts(db.meetings, room.id, input.date, input.start, input.end, existing?.id);
                    if (clashes.length) throw new ApiError<MeetingSummary[]>('CONFLICT', `${room.name} is already booked at that time.`, clashes.map((m) => summarizeFor(m, user)));
                }

                const participantIds = Array.from(new Set([user.id, ...input.participantIds.filter((id) => db.people.some((p) => p.id === id && p.status !== 'Suspended'))]));
                const building = buildingByName(room?.building);
                const method = input.attendanceMethod;
                const status: Meeting['status'] = opts.draft ? 'Draft' : 'Scheduled';
                const stamp = now.toISOString();

                const responses: Meeting['responses'] = {};
                participantIds.forEach((pid) => { responses[pid] = pid === user.id ? 'Accepted' : existing?.responses[pid] ?? 'Pending'; });

                const fields = {
                    title: input.title.trim(),
                    date: input.date ?? toDateStr(now),
                    start: input.start ?? '09:00',
                    end: input.end ?? '10:00',
                    roomId: room?.id ?? null,
                    link: input.link.trim(),
                    type: meetingTypeFor(room?.id ?? null, input.link),
                    participantIds,
                    responses,
                    status,
                    agenda: input.agenda.trim(),
                    reminder: input.reminder,
                    attendanceMethod: method,
                    attendanceConfig: method === 'None' ? null : { windowMinutes: input.windowMinutes, buildingId: building?.id ?? null, buildingRadius: input.buildingRadius, requireLocation: !!building && input.requireLocation },
                    updatedAt: stamp,
                };

                let meeting: Meeting;
                if (existing) {
                    const wasDraft = existing.status === 'Draft';
                    Object.assign(existing, fields);
                    existing.staticQRCode = method === 'Static QR' ? existing.staticQRCode ?? makeQrCode(existing.id, 'STATIC') : null;
                    existing.staticShortCode = method === 'Static QR' ? existing.staticShortCode ?? makeShortCode() : null;
                    meeting = existing;
                    logHistory(db, meeting.id, wasDraft && !opts.draft ? 'MEETING_PUBLISHED' : 'MEETING_UPDATED', user.id, now);
                } else {
                    const id = db.seq.meeting++;
                    meeting = {
                        id,
                        host: user.id,
                        phase: 'Not Started',
                        staticQRCode: method === 'Static QR' ? makeQrCode(id, 'STATIC') : null,
                        staticShortCode: method === 'Static QR' ? makeShortCode() : null,
                        cancelNote: null,
                        createdAt: stamp,
                        ...fields,
                    };
                    db.meetings.push(meeting);
                    logHistory(db, id, 'MEETING_CREATED', user.id, now, opts.draft ? 'Saved as draft' : null);
                }
                if (!opts.draft) ensureRecords(db, meeting);
                else db.records = db.records.filter((r) => r.meetingId !== meeting.id);
                return meeting;
            });
        }),

    cancelMeeting: (id: number, note: string) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.status === 'Draft') {
                    // A draft was never announced, so cancelling it simply discards it.
                    db.meetings = db.meetings.filter((x) => x.id !== id);
                    db.history = db.history.filter((h) => h.meetingId !== id);
                    return null;
                }
                if (m.status !== 'Scheduled' || m.phase !== 'Not Started') throw invalid('A meeting that has started cannot be cancelled. End it instead.');
                m.status = 'Cancelled';
                m.cancelNote = note.trim() || null;
                m.updatedAt = now.toISOString();
                logHistory(db, id, 'MEETING_CANCELLED', user.id, now, m.cancelNote);
                return m;
            }),
        ),

    respond: (id: number, response: Response) =>
        call(({ user }) =>
            transact((db) => {
                const m = visibleMeeting(db, id, user);
                if (!isParticipant(m, user) || isHost(m, user)) throw forbidden('You are not an invited participant.');
                if (m.status !== 'Scheduled') throw invalid('This meeting is no longer open for replies.');
                m.responses[user.id] = response;
                return m;
            }),
        ),

    startMeeting: (id: number) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.status !== 'Scheduled' || m.phase !== 'Not Started') throw invalid('This meeting cannot be started.');
                if (now.getTime() < startOf(m).getTime() - 30 * 60000) throw invalid('You can start a meeting up to 30 minutes before it begins.');
                if (now >= endOf(m)) throw invalid('This meeting\'s time has passed.');
                m.status = 'In progress';
                m.phase = m.attendanceMethod === 'Dynamic QR' ? 'Started' : 'In Progress';
                m.updatedAt = now.toISOString();
                ensureRecords(db, m);
                const hostRecord = recordOf(db, m.id, m.host);
                if (m.attendanceMethod !== 'None') Object.assign(hostRecord, { attendanceStatus: 'Present' satisfies AttendanceStatus, validationStatus: 'Valid' satisfies ValidationStatus });
                logHistory(db, id, 'MEETING_STARTED', user.id, now);
                return m;
            }),
        ),

    endMeeting: (id: number) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.status !== 'In progress') throw invalid('Only a meeting in progress can be ended.');
                stopSessions(db, id, now);
                m.status = 'Completed';
                m.phase = 'Ended';
                m.updatedAt = now.toISOString();
                recompute(db, m);
                logHistory(db, id, 'MEETING_ENDED', user.id, now);
                return m;
            }),
        ),

    // QR sessions --------------------------------------------------------------------------------------------
    /** Host view of the current QR state, including the live code. Participants never receive the code. */
    getQrState: (id: number) =>
        call(({ user }): QrState => {
            const db = getDb();
            const meeting = hostMeeting(db, id, user);
            const sessions = db.qrSessions.filter((s) => s.meetingId === id);
            const session = sessions.find((s) => !s.endedAt) ?? sessions.at(-1) ?? null;
            const type: QRSessionType | null = session?.type ?? null;
            const scanned = db.scans
                .filter((s) => s.meetingId === id && (!type || s.sessionType === type))
                .map((scan) => ({ participant: db.people.find((p) => p.id === scan.participantId)!, scan }))
                .reverse();
            return { meeting, session, scanned, totalParticipants: meeting.participantIds.filter((p) => p !== meeting.host).length };
        }),

    startQrSession: (id: number, type: QRSessionType) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.attendanceMethod !== 'Dynamic QR') throw invalid('This meeting does not use dynamic QR attendance.');
                if (m.status !== 'In progress') throw invalid('Start the meeting before opening a QR session.');
                if (type === 'Exit' && m.phase !== 'In Progress' && m.phase !== 'Exit QR Active') throw invalid('Run an entry session before the exit session.');
                if (type === 'Entry' && m.phase !== 'Started' && m.phase !== 'In Progress' && m.phase !== 'Entry QR Active') throw invalid('The entry session cannot be opened now.');
                stopSessions(db, id, now);
                const session: QRSession = {
                    id: db.seq.session++,
                    meetingId: id,
                    type,
                    startedAt: now.toISOString(),
                    endedAt: null,
                    currentQRCode: makeQrCode(id, type === 'Entry' ? 'ENTRY' : 'EXIT', now.getTime()),
                    previousQRCode: null,
                    lastRotatedAt: now.toISOString(),
                    shortCodes: [{ code: makeShortCode(), issuedAt: now.toISOString() }],
                };
                db.qrSessions.push(session);
                m.phase = type === 'Entry' ? 'Entry QR Active' : 'Exit QR Active';
                m.updatedAt = now.toISOString();
                logHistory(db, id, 'QR_SESSION_STARTED', user.id, now, `${type} session`);
                return session;
            }),
        ),

    /** Issue a fresh code. The previous one stays redeemable for a few seconds so slow scans still land. */
    rotateQr: (id: number) =>
        call(({ user, now }) =>
            transact((db) => {
                hostMeeting(db, id, user);
                const s = db.qrSessions.find((x) => x.meetingId === id && !x.endedAt);
                if (!s) throw invalid('There is no active QR session.');
                s.previousQRCode = s.currentQRCode;
                s.currentQRCode = makeQrCode(id, s.type === 'Entry' ? 'ENTRY' : 'EXIT', now.getTime());
                s.lastRotatedAt = now.toISOString();
                // The typeable code changes far less often than the QR; keep the last two so one being typed still works.
                const newest = s.shortCodes.at(-1);
                if (!newest || now.getTime() - new Date(newest.issuedAt).getTime() >= SHORT_CODE_ROTATION_SECONDS * 1000) {
                    s.shortCodes = [...s.shortCodes, { code: makeShortCode(s.shortCodes.map((c) => c.code)), issuedAt: now.toISOString() }].slice(-2);
                }
                return s;
            }),
        ),

    stopQrSession: (id: number) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                const s = db.qrSessions.find((x) => x.meetingId === id && !x.endedAt);
                if (!s) throw invalid('There is no active QR session.');
                s.endedAt = now.toISOString();
                logHistory(db, id, 'QR_SESSION_STOPPED', user.id, now, `${s.type} session`);
                if (s.type === 'Exit') {
                    // Closing the exit session wraps up the meeting.
                    m.status = 'Completed';
                    m.phase = 'Ended';
                    recompute(db, m);
                    logHistory(db, id, 'MEETING_ENDED', user.id, now);
                } else {
                    m.phase = 'In Progress';
                }
                m.updatedAt = now.toISOString();
                return m;
            }),
        ),

    // Attendance ---------------------------------------------------------------------------------------------
    /** What a participant needs to know before scanning: eligibility and their own record. Never the code. */
    getScanContext: (id: number) =>
        call(({ user, now }) => {
            const db = getDb();
            const meeting = visibleMeeting(db, id, user);
            const availability = scanAvailability(meeting, user, now);
            const myScans = db.scans.filter((s) => s.meetingId === id && s.participantId === user.id);
            return { meeting: forViewer(meeting, user), building: buildingById(meeting.attendanceConfig?.buildingId) ?? null, availability, myScans, myRecord: db.records.find((r) => r.meetingId === id && r.participantId === user.id) ?? null };
        }),

    /**
     * Redeem a scanned QR code, or the 6-digit code typed in its place (the second way to check in). Both go through
     * the same rules. Rejections are returned as outcomes (not thrown) because they are expected, user-facing results.
     */
    submitScan: (id: number, rawCode: string, location: ScanLocation) =>
        call(({ user, now }): Promise<ScanResult> => {
            const code = extractCode(rawCode);
            const short = parseShortCode(code);
            return transact((db) => {
                const m = visibleMeeting(db, id, user);
                const at = now.toISOString();
                const result = (outcome: ScanOutcome, validationStatus: ValidationStatus, distance: number | null = null): ScanResult => ({ outcome, validationStatus, scannedAt: at, distance });

                if (m.attendanceMethod === 'None') throw invalid('This meeting does not track attendance.');
                if (!canScanAsParticipant(m, user)) throw forbidden('Only invited participants can scan for attendance.');
                if (m.status !== 'Scheduled' && m.status !== 'In progress') return result('window-closed', 'Window Closed');

                // Which session does this scan belong to?
                let type: QRSessionType = 'Entry';
                let qrOk = false;
                let staleShort = false;
                const parsed = parseQrCode(code);
                if (m.attendanceMethod === 'Static QR') {
                    const w = scanAvailability(m, user, now);
                    if (!w.ok && (w.reason === 'before-window' || w.reason === 'window-closed')) return result('window-closed', 'Window Closed');
                    qrOk = short ? !!m.staticShortCode && short === m.staticShortCode : !!m.staticQRCode && code === m.staticQRCode;
                } else {
                    const session = db.qrSessions.find((s) => s.meetingId === id && !s.endedAt);
                    if (!session) return result('window-closed', 'Window Closed');
                    type = session.type;
                    if (short) {
                        // A typed code is redeemable for a minute after it was issued, then it is dead even if the presenter
                        // stopped rotating, for the same reason as the QR below.
                        const hit = session.shortCodes.find((c) => c.code === short);
                        staleShort = !!hit && now.getTime() - new Date(hit.issuedAt).getTime() > SHORT_CODE_TTL_MS;
                        qrOk = !!hit && !staleShort;
                    } else {
                        // Codes carry their issue time (MTG-id-KIND-timestamp-nonce). A code older than the TTL is dead even
                        // if the presenter stopped rotating (closed or backgrounded tab), so a screenshot cannot be reused.
                        const alive = now.getTime() - Number(code.split('-')[3]) <= QR_TTL_MS;
                        qrOk = (code === session.currentQRCode || code === session.previousQRCode) && alive;
                    }
                }
                if (!qrOk) {
                    if (short) return staleShort ? result('expired', 'Expired QR') : result('invalid', 'Invalid QR');
                    const sameMeeting = parsed && parsed.meetingId === id && (m.attendanceMethod === 'Static QR' ? parsed.kind === 'STATIC' : parsed.kind !== 'STATIC');
                    return sameMeeting && m.attendanceMethod === 'Dynamic QR' ? result('expired', 'Expired QR') : result('invalid', 'Invalid QR');
                }

                if (db.scans.some((s) => s.meetingId === id && s.participantId === user.id && s.sessionType === type)) {
                    return result('already-scanned', 'Already Scanned');
                }

                // Location.
                let validation: ValidationStatus = 'Valid';
                let distance: number | null = null;
                let coords: { latitude: number; longitude: number; accuracy: number | null } | null = null;
                const cfg = m.attendanceConfig;
                if (cfg?.requireLocation) {
                    const building = buildingById(cfg.buildingId);
                    if (!location || ('error' in location && location.error === 'denied')) return result('location-denied', 'Permission Denied');
                    if ('error' in location) validation = 'Location Unavailable';
                    else if (building) {
                        coords = location;
                        distance = Math.round(distanceMeters(location.latitude, location.longitude, building.latitude, building.longitude));
                        // Be forgiving about GPS error: only flag people who are clearly outside the radius.
                        if (distance - (location.accuracy ?? 0) > cfg.buildingRadius) validation = 'Different Location';
                    }
                } else if (location && !('error' in location)) {
                    coords = location;
                }

                const scan: AttendanceScan = {
                    id: db.seq.scan++,
                    meetingId: id,
                    participantId: user.id,
                    sessionType: type,
                    scannedAt: at,
                    qrCode: short ?? code,
                    latitude: coords?.latitude ?? null,
                    longitude: coords?.longitude ?? null,
                    locationAccuracy: coords?.accuracy ?? null,
                    validationStatus: validation,
                };
                db.scans.push(scan);
                ensureRecords(db, m);
                recompute(db, m);

                if (validation !== 'Valid') return result('needs-review', validation, distance);
                if (m.attendanceMethod === 'Static QR') return result('present', 'Valid', distance);
                return result(type === 'Entry' ? 'entry-recorded' : 'exit-recorded', 'Valid', distance);
            });
        }),

    getAttendance: (id: number) =>
        call(({ user }) => {
            const db = getDb();
            const meeting = hostMeeting(db, id, user);
            const records = db.records.filter((r) => r.meetingId === id);
            return { meeting, records, people: db.people.filter((p) => meeting.participantIds.includes(p.id)) };
        }),

    overrideAttendance: (id: number, participantId: number, status: Extract<AttendanceStatus, 'Present' | 'Absent'>, reason: string) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.phase === 'Attendance Finalized') throw invalid('Attendance has been finalized and can no longer be changed.');
                if (!reason.trim()) throw new ApiError('VALIDATION', 'A reason is required for a manual change.', { reason: 'Reason is required for manual override' });
                if (!m.participantIds.includes(participantId)) throw notFound('Participant');
                const r = recordOf(db, id, participantId);
                r.attendanceStatus = status;
                r.validationStatus = 'Manual Override';
                r.manualOverride = true;
                r.overrideReason = reason.trim();
                logHistory(db, id, 'ATTENDANCE_OVERRIDDEN', user.id, now, `${personName(db, participantId)}: ${status}. ${reason.trim()}`);
                return r;
            }),
        ),

    finalizeAttendance: (id: number) =>
        call(({ user, now }) =>
            transact((db) => {
                const m = hostMeeting(db, id, user);
                if (m.phase === 'Attendance Finalized') throw invalid('Attendance is already finalized.');
                if (m.phase !== 'Ended') throw invalid('End the meeting before finalizing attendance.');
                ensureRecords(db, m);
                recompute(db, m);
                const records = db.records.filter((r) => r.meetingId === id);
                const pending = records.filter((r) => r.attendanceStatus === 'Needs Review').length;
                if (pending) throw new ApiError('INVALID_STATE', `${pending} participant${pending > 1 ? 's' : ''} still need${pending > 1 ? '' : 's'} review.`, { pending });
                const stamp = now.toISOString();
                records.forEach((r) => {
                    if (r.attendanceStatus === 'Not Marked') r.attendanceStatus = 'Absent';
                    r.finalizedAt = stamp;
                });
                m.phase = 'Attendance Finalized';
                m.updatedAt = stamp;
                // Ephemeral session data is dropped once the outcome is persisted (the Redis TTL in production).
                db.qrSessions = db.qrSessions.filter((s) => s.meetingId !== id);
                logHistory(db, id, 'ATTENDANCE_FINALIZED', user.id, now, `${summarize(records).present} of ${records.length} present`);
                return m;
            }),
        ),

    // People directory ---------------------------------------------------------------------------------------
    invitePeople: (emails: string[], role: UserRole) =>
        call(({ user, now }): Promise<InviteResult[]> => {
            if (!canManagePeople(user)) throw forbidden('Only administrators can invite people.');
            return transact((db) =>
                emails.map((raw): InviteResult => {
                    const email = raw.trim().toLowerCase();
                    if (!EMAIL_RE.test(email)) return { email, ok: false, reason: 'Not a valid email address' };
                    if (db.people.some((p) => p.email.toLowerCase() === email)) return { email, ok: false, reason: 'Already a participant' };
                    const local = email.split('@')[0];
                    const name = local.split(/[._-]+/).filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1)).join(' ') || email;
                    const person: Person = { id: db.seq.person++, name, email, department: 'Unassigned', title: 'New joiner', role, status: 'Invited', invitedAt: now.toISOString() };
                    db.people.push(person);
                    return { email, ok: true, person };
                }),
            );
        }),

    setPersonRole: (ids: number[], role: UserRole) =>
        call(({ user }) => {
            if (!canManagePeople(user)) throw forbidden('Only administrators can change roles.');
            return transact((db) => {
                const targets = db.people.filter((p) => ids.includes(p.id));
                if (role !== 'Admin' && targets.some((p) => p.id === user.id)) throw invalid('You cannot remove your own administrator role.');
                const remainingAdmins = db.people.filter((p) => p.role === 'Admin' && !ids.includes(p.id)).length + (role === 'Admin' ? targets.length : 0);
                if (remainingAdmins < 1) throw invalid('There must be at least one administrator.');
                targets.forEach((p) => { p.role = role; });
                return targets;
            });
        }),

    resendInvitation: (ids: number[]) =>
        call(({ user, now }) => {
            if (!canManagePeople(user)) throw forbidden('Only administrators can resend invitations.');
            return transact((db) => {
                const targets = db.people.filter((p) => ids.includes(p.id) && p.status === 'Invited');
                targets.forEach((p) => { p.invitedAt = now.toISOString(); });
                return targets.length;
            });
        }),

    removePeople: (ids: number[]) =>
        call(({ user, now }) => {
            if (!canManagePeople(user)) throw forbidden('Only administrators can remove people.');
            return transact((db) => {
                if (ids.includes(user.id)) throw invalid('You cannot remove yourself.');
                const hosting = db.meetings.filter((m) => ids.includes(m.host) && (m.status === 'Draft' || ((m.status === 'Scheduled' || m.status === 'In progress') && endOf(m) > now)));
                if (hosting.length) {
                    const who = Array.from(new Set(hosting.map((m) => personName(db, m.host)))).join(', ');
                    throw new ApiError<MeetingSummary[]>('CONFLICT', `${who} ${hosting.length > 1 ? 'host' : 'hosts'} upcoming meetings. Cancel or hand them over first.`, hosting.map((m) => summarizeFor(m, user)));
                }
                if (db.people.filter((p) => p.role === 'Admin' && !ids.includes(p.id)).length < 1) throw invalid('There must be at least one administrator.');
                db.people = db.people.filter((p) => !ids.includes(p.id));
                // Take them off meetings that have not happened yet; past attendance keeps its records.
                db.meetings
                    .filter((m) => m.status === 'Draft' || (m.status === 'Scheduled' && m.phase === 'Not Started'))
                    .forEach((m) => {
                        m.participantIds = m.participantIds.filter((p) => !ids.includes(p));
                        ids.forEach((id) => delete m.responses[id]);
                    });
                db.records = db.records.filter((r) => !ids.includes(r.participantId) || !!r.finalizedAt);
                return ids.length;
            });
        }),

    // Maintenance --------------------------------------------------------------------------------------------
    resetDemoData: () => call(() => resetDb()),
};

export type Api = typeof api;
