import { describe, expect, it, vi } from 'vitest';
import { reconcile } from './attendance';
import { extractCode, formatShortCode, makeQrCode, makeShortCode, parseQrCode, parseShortCode } from './qr';
import { meetingFlags, scanAvailability, staticQrState } from './meetingFlow';
import { roomConflicts, validateMeeting, validateRoom } from './validation';
import { distanceMeters } from './geo';
import type { AttendanceScan, Meeting, MeetingInput, Room } from './types';

const scan = (validationStatus: AttendanceScan['validationStatus'], sessionType: 'Entry' | 'Exit' = 'Entry'): AttendanceScan => ({
    id: 1, meetingId: 1, participantId: 2, sessionType, scannedAt: '2026-12-28T10:00:00.000Z', qrCode: 'x', latitude: null, longitude: null, locationAccuracy: null, validationStatus,
});

const meeting = (patch: Partial<Meeting> = {}): Meeting => ({
    id: 1, title: 'Sync', date: '2026-12-28', start: '10:00', end: '11:00', roomId: 1, link: '', type: 'In person', host: 1, participantIds: [1, 2],
    responses: { 1: 'Accepted', 2: 'Pending' }, status: 'Scheduled', agenda: '', reminder: true, attendanceMethod: 'Static QR',
    attendanceConfig: { windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true }, phase: 'Not Started',
    staticQRCode: 'MTG-1-STATIC-1', staticShortCode: '123456', cancelNote: null, createdAt: '', updatedAt: '', ...patch,
});

const at = (h: number, m = 0) => new Date(2026, 11, 28, h, m);
const employee = (id: number) => ({ id, role: 'Employee' as const });

describe('reconcile', () => {
    it('static: valid scan is present, other scans need review, none stays not marked', () => {
        const m = meeting();
        expect(reconcile(m, scan('Valid'), null, false).attendanceStatus).toBe('Present');
        expect(reconcile(m, scan('Different Location'), null, false)).toEqual({ attendanceStatus: 'Needs Review', validationStatus: 'Different Location' });
        expect(reconcile(m, null, null, true).attendanceStatus).toBe('Not Marked');
    });

    it('dynamic: entry counts while running, entry+exit needed once ended', () => {
        const m = meeting({ attendanceMethod: 'Dynamic QR' });
        expect(reconcile(m, scan('Valid'), null, false).attendanceStatus).toBe('Present');
        expect(reconcile(m, scan('Valid'), null, true).attendanceStatus).toBe('Needs Review');
        expect(reconcile(m, scan('Valid'), scan('Valid', 'Exit'), true).attendanceStatus).toBe('Present');
        expect(reconcile(m, null, scan('Valid', 'Exit'), true).attendanceStatus).toBe('Needs Review');
        expect(reconcile(m, scan('Different Location'), scan('Valid', 'Exit'), true).attendanceStatus).toBe('Needs Review');
    });
});

describe('qr codes', () => {
    it('round-trips and extracts codes from scan links', () => {
        const code = makeQrCode(42, 'ENTRY');
        expect(parseQrCode(code)).toEqual({ meetingId: 42, kind: 'ENTRY' });
        expect(extractCode(`https://host/app#/meetings/42/scan?code=${encodeURIComponent(code)}`)).toBe(code);
        expect(extractCode(`  ${code} `)).toBe(code);
        expect(parseQrCode('hello')).toBeNull();
    });

    it('generates unguessable-ish distinct codes', () => {
        expect(makeQrCode(1, 'ENTRY', 5)).not.toBe(makeQrCode(1, 'ENTRY', 5));
    });
});

describe('short check-in codes', () => {
    it('are six digits and avoid codes already in use', () => {
        for (let i = 0; i < 200; i++) expect(makeShortCode()).toMatch(/^\d{6}$/);
        const draws = [123_456, 654_321];
        const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint32Array) => { a[0] = draws.shift()!; return a; }) as never);
        try {
            expect(makeShortCode(['123456'])).toBe('654321');
        } finally {
            spy.mockRestore();
        }
    });

    it('are drawn without modulo bias: a draw from the uneven tail is thrown away', () => {
        // 2^32 is not a multiple of 10^6, so the last 967,296 values would make small codes slightly likelier.
        const draws = [4_294_967_295, 4_294_000_000, 4_293_999_999];
        const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint32Array) => { a[0] = draws.shift()!; return a; }) as never);
        try {
            expect(makeShortCode()).toBe('999999'); // 4,293,999,999 % 1,000,000
            expect(draws).toEqual([]); // the two values from the tail were consumed and rejected
        } finally {
            spy.mockRestore();
        }
    });

    it('keep their leading zeros', () => {
        const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint32Array) => { a[0] = 42; return a; }) as never);
        try {
            expect(makeShortCode()).toBe('000042');
        } finally {
            spy.mockRestore();
        }
    });

    it('are read from what people type: digits with an optional space or dash, nothing else', () => {
        ['482913', '482 913', '482-913', '  482913  '].forEach((t) => expect(parseShortCode(t)).toBe('482913'));
        ['48291', '4829134', '482 91', '48a913', '', 'MTG-101-ENTRY-1-aa', '482--913', '4 829 13'].forEach((t) => expect(parseShortCode(t)).toBeNull());
        expect(parseShortCode(extractCode('https://x.test/#/meetings/1/scan?code=482913'))).toBe('482913');
    });

    it('are shown in two groups of three', () => {
        expect(formatShortCode('048291')).toBe('048 291');
    });
});

describe('meeting validation', () => {
    const input: MeetingInput = { title: 'Plan', date: '2026-12-29', start: '10:00', end: '11:00', roomId: null, link: 'https://x.test/j', participantIds: [], agenda: '', reminder: true, attendanceMethod: 'None', windowMinutes: 15, requireLocation: false, buildingRadius: 100 };
    const ctx = { now: at(9), room: null, draft: false };

    it('accepts a complete meeting', () => expect(validateMeeting(input, ctx)).toEqual({}));
    it('requires title, date, ordered times and a room or link', () => {
        const e = validateMeeting({ ...input, title: ' ', date: '2026-12-01', end: '09:00', link: '' }, ctx);
        expect(Object.keys(e).sort()).toEqual(['date', 'end', 'room', 'title']);
    });
    it('rejects non-https links and meetings that already ended today', () => {
        expect(validateMeeting({ ...input, link: 'http://x.test' }, ctx).link).toBeTruthy();
        expect(validateMeeting({ ...input, date: '2026-12-28', start: '07:00', end: '08:00' }, ctx).end).toBeTruthy();
    });
    it('drafts only need a title', () => {
        expect(validateMeeting({ ...input, title: '', date: null, start: null, end: null }, { ...ctx, draft: true })).toEqual({ title: expect.any(String) });
    });
    it('checks room capacity including the host and inactive rooms', () => {
        const room: Room = { id: 1, name: 'Tiny', building: 'HQ North', floor: 1, capacity: 3, equipment: [], description: '', active: true };
        expect(validateMeeting({ ...input, roomId: 1, participantIds: [2, 3] }, { ...ctx, room }).room).toBeUndefined();
        expect(validateMeeting({ ...input, roomId: 1, participantIds: [2, 3, 4] }, { ...ctx, room }).room).toContain('seats 3');
        expect(validateMeeting({ ...input, roomId: 1 }, { ...ctx, room: { ...room, active: false } }).room).toContain('not available');
    });
});

describe('room rules', () => {
    it('detects overlaps but ignores touching slots, cancelled meetings, drafts and the meeting itself', () => {
        const list = [meeting({ id: 1 }), meeting({ id: 2, start: '11:00', end: '12:00' }), meeting({ id: 3, status: 'Cancelled' }), meeting({ id: 4, status: 'Draft' })];
        expect(roomConflicts(list, 1, '2026-12-28', '10:30', '11:30').map((m) => m.id)).toEqual([1, 2]);
        expect(roomConflicts(list, 1, '2026-12-28', '12:00', '13:00')).toEqual([]);
        expect(roomConflicts(list, 1, '2026-12-28', '10:00', '11:00', 1)).toEqual([]);
        expect(roomConflicts(list, 2, '2026-12-28', '10:00', '11:00')).toEqual([]);
    });
    it('validates room names, capacity and duplicates per building', () => {
        const existing: Room[] = [{ id: 1, name: 'Aurora', building: 'HQ North', floor: 3, capacity: 12, equipment: [], description: '', active: true }];
        const ok = { name: 'Zed', building: 'HQ North', floor: 1, capacity: 8, equipment: [], description: '', active: true };
        expect(validateRoom(ok, existing)).toEqual({});
        expect(validateRoom({ ...ok, name: 'aurora' }, existing).name).toContain('already exists');
        expect(validateRoom({ ...ok, name: 'aurora', building: 'HQ South' }, existing)).toEqual({});
        expect(validateRoom({ ...ok, name: 'aurora' }, existing, 1)).toEqual({});
        expect(validateRoom({ ...ok, capacity: 0 }, existing).capacity).toBeTruthy();
        expect(validateRoom({ ...ok, name: '', building: null }, existing)).toMatchObject({ name: expect.any(String), building: expect.any(String) });
    });
});

describe('meeting flow', () => {
    it('only the employee host can manage; admins cannot', () => {
        const m = meeting({ attendanceMethod: 'None', attendanceConfig: null });
        expect(meetingFlags(m, employee(1), at(9, 45)).canStart).toBe(true);
        expect(meetingFlags(m, employee(1), at(9, 0)).canStart).toBe(false); // more than 30 min early
        expect(meetingFlags(m, employee(2), at(9, 45)).canStart).toBe(false);
        expect(meetingFlags(m, { id: 13, role: 'Admin' }, at(9, 45)).canStart).toBe(false);
        expect(meetingFlags(m, employee(1), at(9, 45)).canEdit).toBe(true);
    });

    it('shows Missed for scheduled meetings that were never started', () => {
        expect(meetingFlags(meeting(), employee(1), at(12)).status).toBe('Missed');
        expect(meetingFlags(meeting({ status: 'Completed' }), employee(1), at(12)).status).toBe('Completed');
    });

    it('dynamic meetings walk entry -> exit -> review', () => {
        const base = meeting({ attendanceMethod: 'Dynamic QR', status: 'In progress', phase: 'Started' });
        const host = employee(1);
        expect(meetingFlags(base, host, at(10, 5))).toMatchObject({ canStartEntry: true, canStartExit: false, canEnd: true, canReview: false, canEdit: false });
        expect(meetingFlags({ ...base, phase: 'Entry QR Active' }, host, at(10, 5))).toMatchObject({ canStopQr: true, canOpenPresenter: true, canStartEntry: false });
        expect(meetingFlags({ ...base, phase: 'In Progress' }, host, at(10, 30))).toMatchObject({ canStartExit: true, canStopQr: false });
        expect(meetingFlags({ ...base, status: 'Completed', phase: 'Ended' }, host, at(11, 5))).toMatchObject({ canReview: true, needsReview: true, canEnd: false });
        expect(meetingFlags({ ...base, status: 'Completed', phase: 'Attendance Finalized' }, host, at(11, 5))).toMatchObject({ canReview: true, needsReview: false, isFinalized: true });
    });

    it('static scans are allowed only inside the window around the start time', () => {
        const m = meeting();
        expect(scanAvailability(m, employee(2), at(9, 40))).toEqual({ ok: false, reason: 'before-window' });
        expect(scanAvailability(m, employee(2), at(9, 45)).ok).toBe(true);
        expect(scanAvailability(m, employee(2), at(10, 15)).ok).toBe(true);
        expect(scanAvailability(m, employee(2), at(10, 16))).toEqual({ ok: false, reason: 'window-closed' });
        expect(scanAvailability(m, employee(1), at(10, 0))).toEqual({ ok: false, reason: 'not-participant' }); // host
        expect(scanAvailability(m, employee(5), at(10, 0))).toEqual({ ok: false, reason: 'not-participant' }); // not invited
    });

    it('dynamic scans need an active session', () => {
        const m = meeting({ attendanceMethod: 'Dynamic QR', status: 'In progress', phase: 'In Progress' });
        expect(scanAvailability(m, employee(2), at(10, 30))).toEqual({ ok: false, reason: 'no-session' });
        expect(scanAvailability({ ...m, phase: 'Exit QR Active' }, employee(2), at(10, 30))).toEqual({ ok: true, kind: 'exit' });
    });

    it('static QR becomes visible 30 minutes ahead and closes after the window', () => {
        const m = meeting();
        expect(staticQrState(m, at(9, 0))).toBe('not-ready');
        expect(staticQrState(m, at(9, 30))).toBe('active');
        expect(staticQrState(m, at(10, 16))).toBe('closed');
    });
});

describe('geo', () => {
    it('measures distance in metres', () => {
        expect(distanceMeters(40.758, -73.9855, 40.758, -73.9855)).toBe(0);
        const d = distanceMeters(40.758, -73.9855, 40.759, -73.9855);
        expect(d).toBeGreaterThan(105);
        expect(d).toBeLessThan(120);
    });
});
