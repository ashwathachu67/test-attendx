// First-run demo data. Dates are generated relative to "now" so the app always has something happening today.
import type { AttendanceMethod, AttendanceRecord, AttendanceScan, DbState, HistoryEntry, LoginCredential, Meeting, Person, Response, Room, UserRole } from '../domain/types';
import { addDays, atTime, timeFromMinutes, todayStr } from '../domain/time';
import { meetingTypeFor } from '../domain/validation';
import { emptyRecord } from '../domain/attendance';
import { buildingById, buildingByName } from '../domain/reference';
import { makeQrCode, makeShortCode } from '../domain/qr';
import { DEMO_HASHES, DEMO_ITERATIONS } from './demoCredentials';

/** Bump to discard stored data and reseed. 2: sign-in credentials and short check-in codes were added. 3: new buildings, rooms and people. */
export const DB_VERSION = 3;

// Department and job title are not known for these people, so they use the same placeholders as a freshly invited person.
const person = (id: number, name: string, role: UserRole = 'Employee'): Person => ({
    id,
    name,
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@epam.com`,
    department: 'Unassigned',
    title: 'Team member',
    role,
    status: 'Active',
});

const people: Person[] = [
    person(1, 'Ashwath', 'Admin'),
    person(2, 'Amirta Varshini'),
    person(3, 'Elzin'),
    person(4, 'Kaviyashree'),
    person(5, 'Kesika'),
    person(6, 'Lohieth'),
    person(7, 'Selva'),
    person(8, 'Srijeeta'),
    person(9, 'Swetha'),
    person(10, 'Varshini'),
];

/** The username is the part of the work email before the @. */
export const usernameOf = (p: Pick<Person, 'email'>): string => p.email.split('@')[0].toLowerCase();

const buildCredentials = (): LoginCredential[] =>
    people
        .filter((p) => DEMO_HASHES[p.id])
        .map((p) => ({ personId: p.id, username: usernameOf(p), iterations: DEMO_ITERATIONS, ...DEMO_HASHES[p.id] }));

export interface DemoAccount { username: string; name: string; role: UserRole; title: string }

/** Accounts offered on the sign-in page of this demo. Invited people have no password yet; suspended people cannot sign in. */
export const demoAccounts = (): DemoAccount[] =>
    people.filter((p) => DEMO_HASHES[p.id] && p.status === 'Active').map((p) => ({ username: usernameOf(p), name: p.name, role: p.role, title: p.title }));

// Only the names and buildings are real. Floor and description are left empty, and capacity and equipment are placeholders.
const SATTVA = 'Salarpuria Sattva Knowledge City';
const GOWRA = 'Gowra Palladium';
const makeRoom = (id: number, name: string, building: string, capacity: number, equipment: string[]): Room => ({ id, name, building, floor: null, capacity, equipment, description: '', active: true });

const rooms: Room[] = [
    makeRoom(1, 'Prague', SATTVA, 12, ['Display', 'Video conferencing', 'Whiteboard']),
    makeRoom(2, 'Santa Monica', SATTVA, 6, ['Display', 'Whiteboard']),
    makeRoom(3, 'Washington', SATTVA, 20, ['Projector', 'Video conferencing', 'Microphones']),
    makeRoom(4, 'Toronto', SATTVA, 8, ['Display', 'Video conferencing']),
    makeRoom(5, 'Frankfurt', SATTVA, 10, ['Display', 'Whiteboard']),
    makeRoom(6, 'Ottawa', SATTVA, 6, ['Display']),
    makeRoom(7, 'Kharkiv', SATTVA, 8, ['Display', 'Whiteboard']),
    makeRoom(8, 'Malaga', SATTVA, 4, ['Display']),
    makeRoom(9, 'Turing', GOWRA, 30, ['Projector', 'Video conferencing', 'Microphones', 'Whiteboard']),
    makeRoom(10, 'Tesla', GOWRA, 8, ['Display', 'Video conferencing']),
    makeRoom(11, 'Aryabata', GOWRA, 8, ['Display', 'Whiteboard']),
    makeRoom(12, 'Varamahira', GOWRA, 16, ['Projector', 'Video conferencing']),
    makeRoom(13, 'Backlog', GOWRA, 6, ['Display', 'Whiteboard']),
    makeRoom(14, 'Hoppers', GOWRA, 4, ['Display']),
    makeRoom(15, 'Velocity', GOWRA, 10, ['Display', 'Video conferencing']),
    makeRoom(16, 'Vision', GOWRA, 12, ['Projector', 'Whiteboard']),
];

export function buildSeed(now: Date = new Date()): DbState {
    const today = todayStr(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const floor15 = Math.floor(nowMin / 15) * 15;
    const ceil15 = Math.ceil(nowMin / 15) * 15;
    const clampStart = (m: number) => Math.max(0, Math.min(m, 22 * 60));
    const hm = timeFromMinutes;

    const meetings: Meeting[] = [];
    const scans: AttendanceScan[] = [];
    const records: AttendanceRecord[] = [];
    const history: HistoryEntry[] = [];
    let scanSeq = 0;
    let historySeq = 0;

    const log = (meetingId: number, action: HistoryEntry['action'], actorId: number, at: Date, detail: string | null = null) =>
        history.push({ id: ++historySeq, meetingId, action, actorId, at: at.toISOString(), detail });

    const add = (m: Partial<Meeting> & Pick<Meeting, 'id' | 'title' | 'date' | 'start' | 'end' | 'host' | 'participantIds'>, declined: number[] = [], accepted: number[] = []): Meeting => {
        const method: AttendanceMethod = m.attendanceMethod ?? 'None';
        const roomId = m.roomId ?? null;
        const link = m.link ?? '';
        const room = rooms.find((r) => r.id === roomId);
        const building = buildingByName(room?.building);
        const responses: Record<number, Response> = {};
        m.participantIds.forEach((id) => {
            responses[id] = id === m.host || accepted.includes(id) ? 'Accepted' : declined.includes(id) ? 'Declined' : id % 2 === 0 ? 'Accepted' : 'Pending';
        });
        const created = addDays(m.date, -3);
        const meeting: Meeting = {
            roomId,
            link,
            type: meetingTypeFor(roomId, link),
            responses,
            status: 'Scheduled',
            agenda: '',
            reminder: true,
            attendanceMethod: method,
            attendanceConfig: method === 'None' ? null : { windowMinutes: 15, buildingId: building?.id ?? null, buildingRadius: 100, requireLocation: !!building },
            phase: 'Not Started',
            staticQRCode: method === 'Static QR' ? makeQrCode(m.id, 'STATIC', atTime(created, '09:00').getTime()) : null,
            staticShortCode: method === 'Static QR' ? makeShortCode() : null,
            cancelNote: null,
            createdAt: atTime(created, '09:00').toISOString(),
            updatedAt: atTime(created, '09:00').toISOString(),
            ...m,
        };
        meetings.push(meeting);
        log(meeting.id, 'MEETING_CREATED', meeting.host, new Date(meeting.createdAt));
        return meeting;
    };

    const scan = (meetingId: number, participantId: number, sessionType: 'Entry' | 'Exit', at: Date, validation: AttendanceScan['validationStatus'], near: { latitude: number; longitude: number }, drift = 0.0001): AttendanceScan => {
        const s: AttendanceScan = {
            id: ++scanSeq,
            meetingId,
            participantId,
            sessionType,
            scannedAt: at.toISOString(),
            qrCode: makeQrCode(meetingId, sessionType === 'Entry' ? 'ENTRY' : 'EXIT', at.getTime()),
            latitude: near.latitude + drift,
            longitude: near.longitude - drift,
            locationAccuracy: 12,
            validationStatus: validation,
        };
        scans.push(s);
        return s;
    };

    const rec = (meetingId: number, participantId: number, patch: Partial<AttendanceRecord>) => records.push({ ...emptyRecord(meetingId, participantId), ...patch });

    // --- Today ---------------------------------------------------------------------------------------------
    const sprintStart = clampStart(floor15 - 30);
    // Person 1 (Ashwath) is the Admin: admins can see every published meeting but are never hosts or invitees.
    add({ id: 101, title: 'Sprint planning', date: today, start: hm(sprintStart), end: hm(Math.min(sprintStart + 90, 23 * 60 + 45)), roomId: 1, host: 2, participantIds: [2, 3, 4, 5, 6], status: 'In progress', phase: 'Started', attendanceMethod: 'Dynamic QR', agenda: 'Review the backlog, confirm the sprint goal and check capacity.', link: 'https://teams.epam.com/l/meetup-join/sprint-planning' }, [], [3, 4, 5]);
    [2, 3, 4, 5, 6].forEach((p) => rec(101, p, p === 2 ? { attendanceStatus: 'Present', validationStatus: 'Valid' } : {}));
    log(101, 'MEETING_STARTED', 2, atTime(today, hm(sprintStart)));

    const reviewStart = clampStart(ceil15);
    add({ id: 102, title: 'Design review: booking flow', date: today, start: hm(reviewStart), end: hm(reviewStart + 60), roomId: 2, host: 4, participantIds: [4, 7, 8, 2], attendanceMethod: 'Static QR', agenda: 'Walk through the room-booking flow, collect feedback and agree the next steps.' }, [8], [2, 7]);
    [4, 7, 8, 2].forEach((p) => rec(102, p, {}));

    const syncStart = clampStart(floor15 + 120);
    add({ id: 103, title: 'Client sync - Northwind', date: today, start: hm(syncStart), end: hm(syncStart + 60), host: 2, participantIds: [2, 7, 9], link: 'https://teams.epam.com/l/meetup-join/northwind-sync', agenda: 'Status update and open questions from the client.' });

    const asOfToday = (_start: string, end: string): Pick<Meeting, 'status' | 'phase'> =>
        atTime(today, end) <= now ? { status: 'Completed', phase: 'Ended' } : { status: 'Scheduled', phase: 'Not Started' };
    add({ id: 120, title: 'Training: secure coding', date: today, start: '09:00', end: '11:00', roomId: 3, host: 7, participantIds: [7, 9, 8], ...asOfToday('09:00', '11:00') });
    add({ id: 121, title: 'Workshop: service blueprint', date: today, start: '15:00', end: '17:00', roomId: 3, host: 4, participantIds: [4, 6, 8], ...asOfToday('15:00', '17:00') });
    add({ id: 122, title: 'Town hall prep', date: today, start: '08:30', end: '12:00', roomId: 9, host: 9, participantIds: [9, 10], ...asOfToday('08:30', '12:00') });
    add({ id: 123, title: 'Client visit', date: today, start: '13:00', end: '17:30', roomId: 9, host: 9, participantIds: [9, 7], ...asOfToday('13:00', '17:30') });
    add({ id: 124, title: '1:1s', date: today, start: '14:00', end: '15:30', roomId: 10, host: 10, participantIds: [10, 8], ...asOfToday('14:00', '15:30') });
    add({ id: 125, title: 'Planning', date: today, start: '10:00', end: '12:30', roomId: 12, host: 5, participantIds: [5, 3, 9], ...asOfToday('10:00', '12:30') });

    // --- Upcoming ------------------------------------------------------------------------------------------
    const tomorrow = addDays(today, 1);
    add({ id: 104, title: 'Quarterly business review', date: tomorrow, start: '10:00', end: '12:00', roomId: 9, host: 9, participantIds: [9, 2, 3, 4, 5, 7, 10], attendanceMethod: 'Dynamic QR', agenda: 'Results, forecast and priorities for the next quarter.', link: 'https://teams.epam.com/l/meetup-join/qbr' }, [], [2]);
    add({ id: 105, title: 'Onboarding: new joiners', date: tomorrow, start: '15:00', end: '16:00', roomId: 10, host: 10, participantIds: [10, 8, 6, 2], attendanceMethod: 'Static QR' }, [], [2]);
    add({ id: 126, title: 'Team lunch', date: tomorrow, start: '12:30', end: '13:30', roomId: 1, host: 2, participantIds: [2, 3, 4, 5, 6, 7] });
    add({ id: 106, title: 'Architecture deep-dive', date: addDays(today, 2), start: '13:00', end: '14:30', roomId: 3, host: 5, participantIds: [5, 3, 9, 2], link: 'https://teams.epam.com/l/meetup-join/architecture' });
    add({ id: 109, title: 'Hiring panel - Backend', date: addDays(today, 3), start: '10:00', end: '11:00', roomId: 2, host: 5, participantIds: [5, 10], attendanceMethod: 'Static QR', status: 'Draft' });

    // --- Past ----------------------------------------------------------------------------------------------
    const yesterday = addDays(today, -1);
    const siteOf = (buildingId: string) => {
        const b = buildingById(buildingId);
        if (!b) throw new Error(`Unknown building: ${buildingId}`);
        return { latitude: b.latitude, longitude: b.longitude };
    };
    const gowra = siteOf('gowra-palladium'); // Aryabata (room 11), where the retrospective was held
    const sattva = siteOf('sattva-knowledge-city'); // Santa Monica (room 2), where the weekly sync was held

    // Finished and finalized.
    add({ id: 107, title: 'Retrospective', date: yesterday, start: '16:00', end: '17:00', roomId: 11, host: 2, participantIds: [2, 3, 4, 6], status: 'Completed', phase: 'Attendance Finalized', attendanceMethod: 'Dynamic QR' }, [], [3, 4, 6]);
    const fin = atTime(yesterday, '17:30').toISOString();
    rec(107, 2, { attendanceStatus: 'Present', validationStatus: 'Valid', finalizedAt: fin });
    rec(107, 3, { attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: scan(107, 3, 'Entry', atTime(yesterday, '15:59'), 'Valid', gowra), exitScan: scan(107, 3, 'Exit', atTime(yesterday, '17:00'), 'Valid', gowra), finalizedAt: fin });
    rec(107, 4, { attendanceStatus: 'Present', validationStatus: 'Manual Override', entryScan: scan(107, 4, 'Entry', atTime(yesterday, '16:02'), 'Valid', gowra), manualOverride: true, overrideReason: 'Left early due to an emergency', finalizedAt: fin });
    rec(107, 6, { attendanceStatus: 'Absent', validationStatus: null, finalizedAt: fin });
    log(107, 'MEETING_STARTED', 2, atTime(yesterday, '16:00'));
    log(107, 'MEETING_ENDED', 2, atTime(yesterday, '17:00'));
    log(107, 'ATTENDANCE_OVERRIDDEN', 2, atTime(yesterday, '17:20'), 'Kaviyashree: Present. Left early due to an emergency');
    log(107, 'ATTENDANCE_FINALIZED', 2, atTime(yesterday, '17:30'));

    // Finished, waiting for the host to review.
    add({ id: 110, title: 'Weekly sync', date: yesterday, start: '10:00', end: '11:00', roomId: 2, host: 2, participantIds: [2, 3, 4, 5, 6], status: 'Completed', phase: 'Ended', attendanceMethod: 'Dynamic QR' }, [], [3, 4, 5, 6]);
    rec(110, 2, { attendanceStatus: 'Present', validationStatus: 'Valid' });
    rec(110, 3, { attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: scan(110, 3, 'Entry', atTime(yesterday, '09:58'), 'Valid', sattva), exitScan: scan(110, 3, 'Exit', atTime(yesterday, '11:00'), 'Valid', sattva) });
    rec(110, 4, { attendanceStatus: 'Needs Review', validationStatus: 'Different Location', entryScan: scan(110, 4, 'Entry', atTime(yesterday, '10:03'), 'Different Location', sattva, 0.004) });
    rec(110, 5, { attendanceStatus: 'Needs Review', validationStatus: 'Valid', entryScan: scan(110, 5, 'Entry', atTime(yesterday, '10:01'), 'Valid', sattva) });
    rec(110, 6, {});
    log(110, 'MEETING_STARTED', 2, atTime(yesterday, '10:00'));
    log(110, 'MEETING_ENDED', 2, atTime(yesterday, '11:00'));

    add({ id: 108, title: 'Vendor call', date: yesterday, start: '11:30', end: '12:00', host: 9, participantIds: [9, 8], status: 'Cancelled', link: 'https://teams.epam.com/l/meetup-join/vendor', cancelNote: 'The vendor asked to reschedule.' });
    log(108, 'MEETING_CANCELLED', 9, atTime(addDays(today, -2), '15:00'), 'The vendor asked to reschedule.');

    return {
        version: DB_VERSION,
        people,
        credentials: buildCredentials(),
        rooms,
        meetings,
        qrSessions: [],
        scans,
        records,
        history,
        seq: { person: 11, room: 17, meeting: 300, session: 1, scan: scanSeq + 1, history: historySeq + 1 },
    };
}

