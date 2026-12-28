import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from './client';
import type { MeetingSummary, ScanLocation } from './client';
import { getDb, resetDb } from './db';
import { DEMO_PASSWORD } from './demoCredentials';
import { setDevSettings } from './devSettings';
import { isApiError } from './errors';
import { clearSession, getSessionUserId, setSessionUserId } from './session';
import type { MeetingInput } from '../domain/types';

// Seed, relative to the faked clock (Mon 28 Dec 2026, 10:00):
//   101 Sprint planning  09:30-11:00 In progress, Dynamic QR, host 1 (Anna), participants 1-5, room Aurora (HQ North)
//   102 Design review    10:00-11:00 Scheduled, Static QR, host 3 (Priya), participants 3,6,7,1, room Borealis
//   109 Hiring panel     draft, host 4
const NOW = new Date(2026, 11, 28, 10, 0, 0);
const AT_NORTH: ScanLocation = { latitude: 40.758, longitude: -73.9855, accuracy: 10 };
const FAR: ScanLocation = { latitude: 40.8, longitude: -73.9, accuracy: 10 };
const ANNA = 1, MARCUS = 2, PRIYA = 3, TOMASZ = 4, SOFIA = 5, ADMIN = 13;

const as = (id: number) => setSessionUserId(id);
const fail = async (p: Promise<unknown>) => p.then(() => { throw new Error('expected rejection'); }, (e) => { if (!isApiError(e)) throw e; return e; });
const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    setDevSettings({ latency: 0, failRequests: false });
    await resetDb();
    as(ANNA);
});
afterEach(() => vi.useRealTimers());

const input = (patch: Partial<MeetingInput> = {}): MeetingInput => ({
    title: 'Planning', date: '2026-12-29', start: '14:00', end: '15:00', roomId: null, link: 'https://teams.test/j', participantIds: [MARCUS], agenda: '',
    reminder: true, attendanceMethod: 'None', windowMinutes: 15, requireLocation: false, buildingRadius: 100, ...patch,
});

describe('signing in', () => {
    beforeEach(() => clearSession()); // runs after the top-level setup, which had signed Anna in

    it('accepts a username or work email in any letter case and starts the session', async () => {
        expect(await api.signIn('  Anna.Kowalski ', DEMO_PASSWORD)).toMatchObject({ id: ANNA, name: 'Anna Kowalski' });
        expect(getSessionUserId()).toBe(ANNA);
        expect((await api.me()).id).toBe(ANNA);
        expect((await api.signIn('MARCUS.LEE@epam.com', DEMO_PASSWORD)).id).toBe(MARCUS);
        expect(getSessionUserId()).toBe(MARCUS); // signing in again simply switches this tab to the other person
    });

    it('says the same thing for a wrong password and an unknown user, and starts no session', async () => {
        const wrong = await fail(api.signIn('anna.kowalski', 'not the password'));
        const unknown = await fail(api.signIn('nobody.here', DEMO_PASSWORD));
        expect([wrong.code, unknown.code]).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED']);
        expect(wrong.message).toBe(unknown.message);
        expect(getSessionUserId()).toBeNull();
    });

    it('asks for both fields before looking anything up', async () => {
        const e = await fail(api.signIn('  ', ''));
        expect(e.code).toBe('VALIDATION');
        expect(Object.keys(e.details as object).sort()).toEqual(['password', 'username']);
    });

    it('refuses suspended people only once the password is right, and people who have no password yet', async () => {
        expect((await fail(api.signIn('omar.haddad', DEMO_PASSWORD))).code).toBe('FORBIDDEN');
        expect((await fail(api.signIn('omar.haddad', 'wrong'))).code).toBe('UNAUTHENTICATED'); // a stranger learns nothing about the account
        expect((await fail(api.signIn('hana.sato', DEMO_PASSWORD))).code).toBe('UNAUTHENTICATED'); // invited, never set a password
        expect(getSessionUserId()).toBeNull();
    });

    it('refuses every call while nobody is signed in, and again after signing out', async () => {
        expect((await fail(api.listMeetings())).code).toBe('UNAUTHENTICATED');
        expect((await fail(api.me())).code).toBe('UNAUTHENTICATED');
        await api.signIn('anna.kowalski', DEMO_PASSWORD);
        expect((await api.listMeetings()).length).toBeGreaterThan(0);
        api.signOut();
        expect(getSessionUserId()).toBeNull();
        expect((await fail(api.listMeetings())).code).toBe('UNAUTHENTICATED');
    });

    it('ends a session whose account was removed in the meantime', async () => {
        as(ADMIN);
        await api.removePeople([SOFIA]);
        as(SOFIA);
        expect((await fail(api.me())).code).toBe('UNAUTHENTICATED');
    });

    it('stores only salted hashes, and never hands password material to the UI', async () => {
        const creds = getDb().credentials;
        expect(creds.length).toBeGreaterThan(5);
        expect(creds.every((c) => c.hash.length === 64 && c.salt.length === 32 && c.iterations >= 600_000)).toBe(true);
        expect(new Set(creds.map((c) => c.hash)).size).toBe(creds.length); // one shared demo password, still a different hash for each person
        expect(JSON.stringify(creds)).not.toContain(DEMO_PASSWORD);
        as(ANNA);
        expect(JSON.stringify([await api.listPeople(), await api.me()])).not.toMatch(/hash|salt|password/i);
    });
});

describe('visibility and permissions', () => {
    it('hides drafts from everyone but the host, and meetings from people who are not invited', async () => {
        as(MARCUS);
        expect((await api.listMeetings()).some((m) => m.id === 109)).toBe(false);
        expect((await fail(api.getMeeting(109))).code).toBe('NOT_FOUND');
        as(SOFIA);
        expect((await fail(api.getMeeting(102))).code).toBe('NOT_FOUND');
        as(TOMASZ);
        expect((await api.getMeeting(109)).meeting.status).toBe('Draft');
    });

    it('lets admins read every published meeting but not create or run them', async () => {
        as(ADMIN);
        const list = await api.listMeetings();
        expect(list.some((m) => m.id === 102)).toBe(true);
        expect(list.some((m) => m.status === 'Draft')).toBe(false);
        expect((await fail(api.saveMeeting(input(), { draft: false }))).code).toBe('FORBIDDEN');
        expect((await fail(api.startMeeting(102))).code).toBe('FORBIDDEN');
        expect((await fail(api.getQrState(101))).code).toBe('FORBIDDEN');
    });

    it('only hosts can run their meetings', async () => {
        as(MARCUS);
        expect((await fail(api.endMeeting(101))).code).toBe('FORBIDDEN');
        expect((await fail(api.startQrSession(101, 'Entry'))).code).toBe('FORBIDDEN');
        expect((await fail(api.cancelMeeting(101, ''))).code).toBe('FORBIDDEN');
    });

    it('never gives the static QR secret to anyone but the host', async () => {
        as(ANNA); // invited to 102, not host
        expect((await api.getMeeting(102)).meeting.staticQRCode).toBeNull();
        expect((await api.listMeetings()).find((m) => m.id === 102)!.staticQRCode).toBeNull();
        as(PRIYA);
        expect((await api.getMeeting(102)).meeting.staticQRCode).toMatch(/^MTG-102-STATIC-/);
    });

    it('only admins manage rooms and people', async () => {
        const room = { name: 'Zed', building: 'HQ North', floor: 1, capacity: 4, equipment: [], description: '', active: true };
        expect((await fail(api.createRoom(room))).code).toBe('FORBIDDEN');
        expect((await fail(api.invitePeople(['a@b.co'], 'Employee'))).code).toBe('FORBIDDEN');
        as(ADMIN);
        expect((await api.createRoom(room)).name).toBe('Zed');
    });
});

describe('creating meetings', () => {
    it('creates a meeting with the host included and a host record', async () => {
        const m = await api.saveMeeting(input({ roomId: 3, link: '' }), { draft: false });
        expect(m).toMatchObject({ status: 'Scheduled', host: ANNA, type: 'In person', phase: 'Not Started' });
        expect(m.participantIds.sort()).toEqual([ANNA, MARCUS]);
        expect((await api.getMeeting(m.id)).records).toHaveLength(2);
    });

    it('rejects a room that is already booked and masks other people\'s meeting titles', async () => {
        const e = await fail(api.saveMeeting(input({ date: '2026-12-28', start: '10:00', end: '10:30', roomId: 2 }), { draft: false })); // Borealis: Priya's review, Anna is invited
        expect(e.code).toBe('CONFLICT');
        expect((e.details as MeetingSummary[])[0]).toMatchObject({ id: 102, visible: true, title: 'Design review: booking flow' });
        as(TOMASZ); // not invited to 102
        const e2 = await fail(api.saveMeeting(input({ date: '2026-12-28', start: '10:00', end: '10:30', roomId: 2 }), { draft: false }));
        expect((e2.details as MeetingSummary[])[0]).toMatchObject({ visible: false, title: 'Another booking' });
    });

    it('allows back-to-back bookings', async () => {
        const m = await api.saveMeeting(input({ date: '2026-12-28', start: '11:00', end: '12:00', roomId: 1 }), { draft: false });
        expect(m.roomId).toBe(1);
    });

    it('returns field errors for invalid input, but lets drafts through with just a title', async () => {
        const e = await fail(api.saveMeeting(input({ title: '', end: '13:00' }), { draft: false }));
        expect(e.code).toBe('VALIDATION');
        expect(Object.keys(e.details as object)).toEqual(expect.arrayContaining(['title', 'end']));
        const d = await api.saveMeeting(input({ date: null, start: null, end: null, link: '' }), { draft: true });
        expect(d.status).toBe('Draft');
        const p = await api.saveMeeting(input(), { id: d.id, draft: false });
        expect(p).toMatchObject({ id: d.id, status: 'Scheduled' });
    });

    it('does not let started meetings be edited and does not let published meetings go back to draft', async () => {
        expect((await fail(api.saveMeeting(input(), { id: 101, draft: false }))).code).toBe('INVALID_STATE');
        const m = await api.saveMeeting(input(), { draft: false });
        expect((await fail(api.saveMeeting(input(), { id: m.id, draft: true }))).code).toBe('INVALID_STATE');
    });

    it('cancelling releases the room; discarding a draft deletes it', async () => {
        const m = await api.saveMeeting(input({ date: '2026-12-28', start: '11:00', end: '12:00', roomId: 1 }), { draft: false });
        await api.cancelMeeting(m.id, 'Moved');
        const again = await api.saveMeeting(input({ date: '2026-12-28', start: '11:00', end: '12:00', roomId: 1 }), { draft: false });
        expect(again.id).not.toBe(m.id);
        as(TOMASZ);
        await api.cancelMeeting(109, '');
        expect((await fail(api.getMeeting(109))).code).toBe('NOT_FOUND');
    });
});

describe('lifecycle', () => {
    it('only starts a meeting inside the 30 minute lead time', async () => {
        const m = await api.saveMeeting(input({ date: '2026-12-28', start: '14:00', end: '15:00' }), { draft: false });
        expect((await fail(api.startMeeting(m.id))).code).toBe('INVALID_STATE');
        advance(3.5 * 3600_000 + 60_000); // 13:31
        expect((await api.startMeeting(m.id)).status).toBe('In progress');
        expect((await api.endMeeting(m.id)).status).toBe('Completed');
    });

    it('lets participants reply, but not the host or outsiders', async () => {
        as(MARCUS); // invited to tomorrow's QBR (104)
        expect((await api.respond(104, 'Declined')).responses[MARCUS]).toBe('Declined');
        expect((await fail(api.respond(101, 'Declined'))).code).toBe('INVALID_STATE'); // already started
        as(11); // Grace hosts 104
        expect((await fail(api.respond(104, 'Declined'))).code).toBe('FORBIDDEN');
        as(SOFIA);
        expect((await fail(api.respond(104, 'Accepted'))).code).toBe('NOT_FOUND');
    });
});

describe('dynamic QR attendance, end to end', () => {
    const codeOf = async () => (await api.getQrState(101)).session!.currentQRCode;

    it('runs entry -> exit -> review -> finalize with the reconciliation rules', async () => {
        await api.startQrSession(101, 'Entry');
        const entry = await codeOf();

        as(MARCUS);
        expect(await api.submitScan(101, entry, AT_NORTH)).toMatchObject({ outcome: 'entry-recorded', validationStatus: 'Valid' });
        expect(await api.submitScan(101, entry, AT_NORTH)).toMatchObject({ outcome: 'already-scanned' });
        as(PRIYA);
        expect(await api.submitScan(101, entry, FAR)).toMatchObject({ outcome: 'needs-review', validationStatus: 'Different Location' });
        as(TOMASZ);
        expect(await api.submitScan(101, entry, AT_NORTH)).toMatchObject({ outcome: 'entry-recorded' });

        as(ANNA);
        let state = await api.getQrState(101);
        expect(state.scanned.map((s) => s.participant.id).sort()).toEqual([MARCUS, PRIYA, TOMASZ]);
        await api.stopQrSession(101);
        expect((await api.getMeeting(101)).meeting.phase).toBe('In Progress');

        await api.startQrSession(101, 'Exit');
        const exit = await codeOf();
        as(MARCUS);
        expect(await api.submitScan(101, exit, AT_NORTH)).toMatchObject({ outcome: 'exit-recorded' });
        as(ANNA);
        await api.stopQrSession(101); // closing the exit session ends the meeting
        const detail = await api.getMeeting(101);
        expect(detail.meeting).toMatchObject({ status: 'Completed', phase: 'Ended' });

        const status = (id: number) => detail.records!.find((r) => r.participantId === id)!.attendanceStatus;
        expect(status(ANNA)).toBe('Present'); // host
        expect(status(MARCUS)).toBe('Present'); // entry + exit
        expect(status(PRIYA)).toBe('Needs Review'); // wrong place
        expect(status(TOMASZ)).toBe('Needs Review'); // never scanned out
        expect(status(SOFIA)).toBe('Not Marked');

        // Cannot finalize while people need review.
        expect((await fail(api.finalizeAttendance(101))).code).toBe('INVALID_STATE');
        expect((await fail(api.overrideAttendance(101, PRIYA, 'Present', '  '))).code).toBe('VALIDATION');
        await api.overrideAttendance(101, PRIYA, 'Present', 'Confirmed she was in the room');
        await api.overrideAttendance(101, TOMASZ, 'Absent', 'Left before the end');
        await api.finalizeAttendance(101);

        const done = await api.getMeeting(101);
        expect(done.meeting.phase).toBe('Attendance Finalized');
        const final = (id: number) => done.records!.find((r) => r.participantId === id)!;
        expect(final(SOFIA).attendanceStatus).toBe('Absent'); // not marked -> absent
        expect(final(PRIYA)).toMatchObject({ attendanceStatus: 'Present', manualOverride: true, validationStatus: 'Manual Override' });
        expect(final(MARCUS).finalizedAt).toBeTruthy();
        expect(done.history.map((h) => h.action)).toEqual(expect.arrayContaining(['QR_SESSION_STARTED', 'ATTENDANCE_OVERRIDDEN', 'ATTENDANCE_FINALIZED']));
        expect((await fail(api.overrideAttendance(101, PRIYA, 'Absent', 'x'))).code).toBe('INVALID_STATE');
    });

    it('rejects scans without a session, with a rotated-out code, and with a code from elsewhere', async () => {
        as(MARCUS);
        expect(await api.submitScan(101, 'MTG-101-ENTRY-1-aaaa', AT_NORTH)).toMatchObject({ outcome: 'window-closed' });
        as(ANNA);
        await api.startQrSession(101, 'Entry');
        const first = await codeOf();
        await api.rotateQr(101);
        const second = await codeOf();
        expect(second).not.toBe(first);

        as(MARCUS);
        expect(await api.submitScan(101, 'MTG-999-ENTRY-1-aaaa', AT_NORTH)).toMatchObject({ outcome: 'invalid' });
        expect(await api.submitScan(101, 'nonsense', AT_NORTH)).toMatchObject({ outcome: 'invalid' });
        // Codes die 10 s after they were issued, even if nobody rotated them (a closed presenter tab).
        advance(11_000);
        expect(await api.submitScan(101, first, AT_NORTH)).toMatchObject({ outcome: 'expired', validationStatus: 'Expired QR' });
        expect(await api.submitScan(101, second, AT_NORTH)).toMatchObject({ outcome: 'expired' });
        as(ANNA);
        await api.rotateQr(101);
        as(MARCUS);
        expect(await api.submitScan(101, await (async () => { as(ANNA); const c = await codeOf(); as(MARCUS); return c; })(), AT_NORTH)).toMatchObject({ outcome: 'entry-recorded' });
    });

    it('accepts the previous code within the grace period', async () => {
        await api.startQrSession(101, 'Entry');
        const first = await codeOf();
        advance(3000);
        await api.rotateQr(101);
        advance(2000);
        as(MARCUS);
        expect(await api.submitScan(101, first, AT_NORTH)).toMatchObject({ outcome: 'entry-recorded' });
    });

    it('applies the location rules: denied blocks, unavailable needs review, no location needed when not required', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await codeOf();
        as(MARCUS);
        expect(await api.submitScan(101, code, { error: 'denied' })).toMatchObject({ outcome: 'location-denied' });
        expect(await api.submitScan(101, code, null)).toMatchObject({ outcome: 'location-denied' });
        // A rejected scan leaves no trace, so they can retry.
        expect(await api.submitScan(101, code, { error: 'unavailable' })).toMatchObject({ outcome: 'needs-review', validationStatus: 'Location Unavailable' });
    });

    it('does not let the host or non-participants scan', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await codeOf();
        expect((await fail(api.submitScan(101, code, AT_NORTH))).code).toBe('FORBIDDEN');
        as(TOMASZ);
        await api.submitScan(101, code, AT_NORTH); // invited
        as(ADMIN);
        expect((await fail(api.submitScan(101, code, AT_NORTH))).code).toBe('FORBIDDEN');
    });

    it('runs sessions in order', async () => {
        expect((await fail(api.startQrSession(101, 'Exit'))).code).toBe('INVALID_STATE');
        expect((await fail(api.startQrSession(102, 'Entry'))).code).toBe('FORBIDDEN'); // not the host
    });
});

describe('static QR attendance', () => {
    const staticCode = async () => { as(PRIYA); const c = (await api.getMeeting(102)).meeting.staticQRCode!; as(ANNA); return c; };

    it('records presence once inside the window', async () => {
        const code = await staticCode();
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'present' });
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'already-scanned' });
        as(PRIYA);
        const rec = (await api.getAttendance(102)).records.find((r) => r.participantId === ANNA)!;
        expect(rec).toMatchObject({ attendanceStatus: 'Present', validationStatus: 'Valid' });
    });

    it('flags people outside the radius for review and closes the window afterwards', async () => {
        const code = await staticCode();
        as(6);
        expect(await api.submitScan(102, code, FAR)).toMatchObject({ outcome: 'needs-review', validationStatus: 'Different Location' });
        as(ANNA);
        advance(16 * 60_000); // 10:16, window is 10:00 +/- 15
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'window-closed' });
    });

    it('rejects the wrong meeting\'s code', async () => {
        expect(await api.submitScan(102, 'MTG-105-STATIC-1-aaaa', AT_NORTH)).toMatchObject({ outcome: 'invalid' });
    });
});

describe('check-in codes: typing 6 digits instead of scanning', () => {
    const staticShort = async () => { as(PRIYA); const c = (await api.getMeeting(102)).meeting.staticShortCode!; as(ANNA); return c; };
    const liveShorts = async () => (await api.getQrState(101)).session!.shortCodes.map((c) => c.code);
    const latest = async () => (await liveShorts()).at(-1)!;
    const spaced = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

    it('static: only the host ever receives the code', async () => {
        expect((await api.getMeeting(102)).meeting.staticShortCode).toBeNull(); // Anna is invited, not the host
        expect((await api.listMeetings()).find((m) => m.id === 102)!.staticShortCode).toBeNull();
        expect((await api.getScanContext(102)).meeting.staticShortCode).toBeNull();
        as(PRIYA);
        expect((await api.getMeeting(102)).meeting.staticShortCode).toMatch(/^\d{6}$/);
    });

    it('static: records presence when the code is typed, in any common format, with the usual location rules', async () => {
        const code = await staticShort();
        expect(await api.submitScan(102, spaced(code), AT_NORTH)).toMatchObject({ outcome: 'present', validationStatus: 'Valid' });
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'already-scanned' });
        as(6);
        expect(await api.submitScan(102, `${code.slice(0, 3)}-${code.slice(3)}`, FAR)).toMatchObject({ outcome: 'needs-review', validationStatus: 'Different Location' });
    });

    it('static: a wrong code is rejected and does not use up the real one, and the window still applies', async () => {
        const code = await staticShort();
        const wrong = code === '000000' ? '000001' : '000000';
        expect(await api.submitScan(102, wrong, AT_NORTH)).toMatchObject({ outcome: 'invalid', validationStatus: 'Invalid QR' });
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'present' });
        as(6);
        advance(16 * 60_000);
        expect(await api.submitScan(102, code, AT_NORTH)).toMatchObject({ outcome: 'window-closed' });
    });

    it('dynamic: the host sees the live code; participants cannot read it', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await latest();
        expect(code).toMatch(/^\d{6}$/);
        as(MARCUS);
        expect((await fail(api.getQrState(101))).code).toBe('FORBIDDEN');
        expect(JSON.stringify(await api.getScanContext(101))).not.toContain(code);
    });

    it('dynamic: a typed code records entry once per person and counts with the QR scans', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await latest();
        as(MARCUS);
        expect(await api.submitScan(101, spaced(code), AT_NORTH)).toMatchObject({ outcome: 'entry-recorded', validationStatus: 'Valid' });
        expect(await api.submitScan(101, code, AT_NORTH)).toMatchObject({ outcome: 'already-scanned' });
        as(PRIYA);
        expect(await api.submitScan(101, code, FAR)).toMatchObject({ outcome: 'needs-review', validationStatus: 'Different Location' });
        as(ANNA);
        expect((await api.getQrState(101)).scanned.map((s) => s.participant.id).sort()).toEqual([MARCUS, PRIYA]);
    });

    it('dynamic: the code changes every 30 s, not every 3 s, and the previous one keeps working', async () => {
        await api.startQrSession(101, 'Entry');
        const first = await latest();
        advance(3_000);
        await api.rotateQr(101); // the QR rotates now, the typeable code is not due yet
        expect(await liveShorts()).toEqual([first]);
        advance(27_000);
        await api.rotateQr(101);
        const codes = await liveShorts();
        expect(codes).toHaveLength(2);
        expect(codes[0]).toBe(first);
        expect(codes[1]).not.toBe(first);
        as(MARCUS);
        expect(await api.submitScan(101, first, AT_NORTH)).toMatchObject({ outcome: 'entry-recorded' }); // still within a minute of being issued
    });

    it('dynamic: a code dies a minute after it was issued even if rotation stopped, and old ones are dropped', async () => {
        await api.startQrSession(101, 'Entry');
        const first = await latest();
        advance(61_000); // the presenter tab was closed: nothing rotated
        as(MARCUS);
        expect(await api.submitScan(101, first, AT_NORTH)).toMatchObject({ outcome: 'expired', validationStatus: 'Expired QR' });

        as(ANNA);
        advance(30_000);
        await api.rotateQr(101);
        advance(30_000);
        await api.rotateQr(101);
        const kept = await liveShorts();
        expect(kept).toHaveLength(2);
        expect(kept).not.toContain(first);
        as(MARCUS);
        expect(await api.submitScan(101, first, AT_NORTH)).toMatchObject({ outcome: 'invalid' });
    });

    it('dynamic: the code stops working when the host closes the session', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await latest();
        await api.stopQrSession(101);
        as(MARCUS);
        expect(await api.submitScan(101, code, AT_NORTH)).toMatchObject({ outcome: 'window-closed' });
    });

    it('is not an extra way in: the host and uninvited people still cannot check in', async () => {
        await api.startQrSession(101, 'Entry');
        const code = await latest();
        expect((await fail(api.submitScan(101, code, AT_NORTH))).code).toBe('FORBIDDEN');
        as(ADMIN);
        expect((await fail(api.submitScan(101, code, AT_NORTH))).code).toBe('FORBIDDEN');
    });

    it('a meeting edited into a static one gets a code, and keeps it across later edits', async () => {
        const m = await api.saveMeeting(input({ attendanceMethod: 'Static QR', roomId: 3, link: '' }), { draft: false });
        expect(m.staticShortCode).toMatch(/^\d{6}$/);
        const again = await api.saveMeeting(input({ attendanceMethod: 'Static QR', roomId: 3, link: '', title: 'Renamed' }), { id: m.id, draft: false });
        expect(again.staticShortCode).toBe(m.staticShortCode);
        const none = await api.saveMeeting(input({ attendanceMethod: 'None', roomId: 3, link: '' }), { id: m.id, draft: false });
        expect(none.staticShortCode).toBeNull();
    });
});

describe('rooms and people', () => {
    it('refuses to delete a room with upcoming meetings, then allows it once deactivated state is irrelevant', async () => {
        as(ADMIN);
        const e = await fail(api.deleteRoom(1)); // Aurora has the Sprint planning meeting today and a lunch tomorrow
        expect(e.code).toBe('CONFLICT');
        expect((e.details as MeetingSummary[]).length).toBeGreaterThan(0);
        const room = await api.createRoom({ name: 'Zed', building: 'HQ North', floor: null, capacity: 4, equipment: [], description: '', active: true });
        await api.deleteRoom(room.id);
        expect((await api.listRooms()).some((r) => r.id === room.id)).toBe(false);
    });

    it('rejects duplicate room names per building and bad capacity', async () => {
        as(ADMIN);
        const e = await fail(api.createRoom({ name: 'aurora', building: 'HQ North', floor: 1, capacity: 0, equipment: [], description: '', active: true }));
        expect(e.code).toBe('VALIDATION');
        expect(Object.keys(e.details as object).sort()).toEqual(['capacity', 'name']);
    });

    it('does not take inactive rooms', async () => {
        as(ANNA);
        expect((await fail(api.saveMeeting(input({ roomId: 4, link: '' }), { draft: false }))).code).toBe('VALIDATION'); // Delta is under maintenance
    });

    it('invites people, reports per-address results and protects the last admin', async () => {
        as(ADMIN);
        const res = await api.invitePeople(['new.person@epam.com', 'bad', 'marcus.lee@epam.com', 'NEW.PERSON@epam.com'], 'Employee');
        expect(res.map((r) => r.ok)).toEqual([true, false, false, false]);
        expect(res[0].person).toMatchObject({ name: 'New Person', status: 'Invited', role: 'Employee' });
        expect((await fail(api.setPersonRole([ADMIN], 'Employee'))).code).toBe('INVALID_STATE');
        expect((await fail(api.removePeople([ADMIN]))).code).toBe('INVALID_STATE');
    });

    it('will not remove someone who hosts upcoming meetings, and removes others from future invites', async () => {
        as(ADMIN);
        expect((await fail(api.removePeople([TOMASZ]))).code).toBe('CONFLICT'); // hosts a draft and a deep-dive
        await api.removePeople([12]); // Viktor: only invited
        as(ANNA);
        expect((await api.getMeeting(105)).participants.some((p) => p.id === 12)).toBe(false);
    });
});
