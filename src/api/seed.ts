// First-run demo data. Dates are generated relative to "now" so the app always has something happening today.
import type { AttendanceMethod, AttendanceRecord, AttendanceScan, DbState, HistoryEntry, Meeting, Person, Response, Room } from '../domain/types';
import { addDays, atTime, timeFromMinutes, todayStr } from '../domain/time';
import { meetingTypeFor } from '../domain/validation';
import { emptyRecord } from '../domain/attendance';
import { buildingByName } from '../domain/reference';
import { makeQrCode } from '../domain/qr';

export const DB_VERSION = 1;

const people: Person[] = [
    { id: 1, name: 'Anna Kowalski', email: 'anna.kowalski@epam.com', department: 'Delivery', title: 'Engagement Manager', role: 'Employee', status: 'Active' },
    { id: 2, name: 'Marcus Lee', email: 'marcus.lee@epam.com', department: 'Engineering', title: 'Senior Developer', role: 'Employee', status: 'Active' },
    { id: 3, name: 'Priya Natarajan', email: 'priya.natarajan@epam.com', department: 'Design', title: 'UX Lead', role: 'Employee', status: 'Active' },
    { id: 4, name: 'Tomasz Nowak', email: 'tomasz.nowak@epam.com', department: 'Engineering', title: 'Tech Lead', role: 'Employee', status: 'Active' },
    { id: 5, name: 'Sofia Ricci', email: 'sofia.ricci@epam.com', department: 'QA', title: 'QA Engineer', role: 'Employee', status: 'Active' },
    { id: 6, name: 'Daniel Okafor', email: 'daniel.okafor@epam.com', department: 'Product', title: 'Product Owner', role: 'Employee', status: 'Active' },
    { id: 7, name: 'Hana Sato', email: 'hana.sato@epam.com', department: 'Design', title: 'Visual Designer', role: 'Employee', status: 'Invited' },
    { id: 8, name: 'Liam Murphy', email: 'liam.murphy@epam.com', department: 'Engineering', title: 'DevOps Engineer', role: 'Employee', status: 'Active' },
    { id: 9, name: 'Elena Petrova', email: 'elena.petrova@epam.com', department: 'HR', title: 'People Partner', role: 'Employee', status: 'Active' },
    { id: 10, name: 'Omar Haddad', email: 'omar.haddad@epam.com', department: 'Finance', title: 'Business Analyst', role: 'Employee', status: 'Suspended' },
    { id: 11, name: 'Grace Chen', email: 'grace.chen@epam.com', department: 'Delivery', title: 'Project Manager', role: 'Employee', status: 'Active' },
    { id: 12, name: 'Viktor Horvat', email: 'viktor.horvat@epam.com', department: 'Engineering', title: 'Developer', role: 'Employee', status: 'Invited' },
    { id: 13, name: 'Rahul Verma', email: 'rahul.verma@epam.com', department: 'IT', title: 'Platform Administrator', role: 'Admin', status: 'Active' },
];

const rooms: Room[] = [
    { id: 1, name: 'Aurora', building: 'HQ North', floor: 3, capacity: 12, equipment: ['Display', 'Video conferencing', 'Whiteboard'], description: 'Corner room with daylight and a large display.', active: true },
    { id: 2, name: 'Borealis', building: 'HQ North', floor: 3, capacity: 6, equipment: ['Display', 'Whiteboard'], description: 'Small room next to the kitchen.', active: true },
    { id: 3, name: 'Cascade', building: 'HQ North', floor: 4, capacity: 20, equipment: ['Projector', 'Video conferencing', 'Microphones'], description: 'Large room for workshops and client sessions. Step-free access.', active: true },
    { id: 4, name: 'Delta', building: 'HQ North', floor: 4, capacity: 4, equipment: ['Display'], description: 'Huddle room. Currently being refitted.', active: false },
    { id: 5, name: 'Everest', building: 'HQ South', floor: 1, capacity: 30, equipment: ['Projector', 'Video conferencing', 'Microphones', 'Whiteboard'], description: 'Town hall and all-hands room.', active: true },
    { id: 6, name: 'Fjord', building: 'HQ South', floor: 2, capacity: 8, equipment: ['Display', 'Video conferencing'], description: '', active: true },
    { id: 7, name: 'Glacier', building: 'HQ South', floor: 2, capacity: 8, equipment: ['Display', 'Whiteboard'], description: '', active: true },
    { id: 8, name: 'Horizon', building: 'HQ South', floor: 5, capacity: 16, equipment: ['Projector', 'Video conferencing'], description: 'Top-floor room with a view.', active: true },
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
    add({ id: 101, title: 'Sprint planning', date: today, start: hm(sprintStart), end: hm(Math.min(sprintStart + 90, 23 * 60 + 45)), roomId: 1, host: 1, participantIds: [1, 2, 3, 4, 5], status: 'In progress', phase: 'Started', attendanceMethod: 'Dynamic QR', agenda: 'Review the backlog, confirm the sprint goal and check capacity.', link: 'https://teams.epam.com/l/meetup-join/sprint-planning' }, [], [2, 3, 4]);
    [1, 2, 3, 4, 5].forEach((p) => rec(101, p, p === 1 ? { attendanceStatus: 'Present', validationStatus: 'Valid' } : {}));
    log(101, 'MEETING_STARTED', 1, atTime(today, hm(sprintStart)));

    const reviewStart = clampStart(ceil15);
    add({ id: 102, title: 'Design review: booking flow', date: today, start: hm(reviewStart), end: hm(reviewStart + 60), roomId: 2, host: 3, participantIds: [3, 6, 7, 1], attendanceMethod: 'Static QR', agenda: 'Walk through the room-booking flow, collect feedback and agree the next steps.' }, [7], [1, 6]);
    [3, 6, 7, 1].forEach((p) => rec(102, p, {}));

    const syncStart = clampStart(floor15 + 120);
    add({ id: 103, title: 'Client sync - Northwind', date: today, start: hm(syncStart), end: hm(syncStart + 60), host: 1, participantIds: [1, 6, 11], link: 'https://teams.epam.com/l/meetup-join/northwind-sync', agenda: 'Status update and open questions from the client.' });

    const asOfToday = (_start: string, end: string): Pick<Meeting, 'status' | 'phase'> =>
        atTime(today, end) <= now ? { status: 'Completed', phase: 'Ended' } : { status: 'Scheduled', phase: 'Not Started' };
    add({ id: 120, title: 'Training: secure coding', date: today, start: '09:00', end: '11:00', roomId: 3, host: 6, participantIds: [6, 8, 12], ...asOfToday('09:00', '11:00') });
    add({ id: 121, title: 'Workshop: service blueprint', date: today, start: '15:00', end: '17:00', roomId: 3, host: 3, participantIds: [3, 5, 7], ...asOfToday('15:00', '17:00') });
    add({ id: 122, title: 'Town hall prep', date: today, start: '08:30', end: '12:00', roomId: 5, host: 11, participantIds: [11, 9], ...asOfToday('08:30', '12:00') });
    add({ id: 123, title: 'Client visit', date: today, start: '13:00', end: '17:30', roomId: 5, host: 11, participantIds: [11, 6], ...asOfToday('13:00', '17:30') });
    add({ id: 124, title: '1:1s', date: today, start: '14:00', end: '15:30', roomId: 6, host: 9, participantIds: [9, 12], ...asOfToday('14:00', '15:30') });
    add({ id: 125, title: 'Planning', date: today, start: '10:00', end: '12:30', roomId: 8, host: 4, participantIds: [4, 2, 8], ...asOfToday('10:00', '12:30') });

    // --- Upcoming ------------------------------------------------------------------------------------------
    const tomorrow = addDays(today, 1);
    add({ id: 104, title: 'Quarterly business review', date: tomorrow, start: '10:00', end: '12:00', roomId: 5, host: 11, participantIds: [11, 1, 2, 3, 4, 6, 9], attendanceMethod: 'Dynamic QR', agenda: 'Results, forecast and priorities for the next quarter.', link: 'https://teams.epam.com/l/meetup-join/qbr' }, [], [1]);
    add({ id: 105, title: 'Onboarding: new joiners', date: tomorrow, start: '15:00', end: '16:00', roomId: 6, host: 9, participantIds: [9, 7, 12, 1], attendanceMethod: 'Static QR' }, [], [1]);
    add({ id: 126, title: 'Team lunch', date: tomorrow, start: '12:30', end: '13:30', roomId: 1, host: 1, participantIds: [1, 2, 3, 4, 5, 6] });
    add({ id: 106, title: 'Architecture deep-dive', date: addDays(today, 2), start: '13:00', end: '14:30', roomId: 3, host: 4, participantIds: [4, 2, 8, 1], link: 'https://teams.epam.com/l/meetup-join/architecture' });
    add({ id: 109, title: 'Hiring panel - Backend', date: addDays(today, 3), start: '10:00', end: '11:00', roomId: 2, host: 4, participantIds: [4, 9], attendanceMethod: 'Static QR', status: 'Draft' });

    // --- Past ----------------------------------------------------------------------------------------------
    const yesterday = addDays(today, -1);
    const south = { latitude: 40.7489, longitude: -73.968 };
    const north = { latitude: 40.758, longitude: -73.9855 };

    // Finished and finalized.
    add({ id: 107, title: 'Retrospective', date: yesterday, start: '16:00', end: '17:00', roomId: 7, host: 1, participantIds: [1, 2, 3, 5], status: 'Completed', phase: 'Attendance Finalized', attendanceMethod: 'Dynamic QR' }, [], [2, 3, 5]);
    const fin = atTime(yesterday, '17:30').toISOString();
    rec(107, 1, { attendanceStatus: 'Present', validationStatus: 'Valid', finalizedAt: fin });
    rec(107, 2, { attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: scan(107, 2, 'Entry', atTime(yesterday, '15:59'), 'Valid', south), exitScan: scan(107, 2, 'Exit', atTime(yesterday, '17:00'), 'Valid', south), finalizedAt: fin });
    rec(107, 3, { attendanceStatus: 'Present', validationStatus: 'Manual Override', entryScan: scan(107, 3, 'Entry', atTime(yesterday, '16:02'), 'Valid', south), manualOverride: true, overrideReason: 'Left early due to an emergency', finalizedAt: fin });
    rec(107, 5, { attendanceStatus: 'Absent', validationStatus: null, finalizedAt: fin });
    log(107, 'MEETING_STARTED', 1, atTime(yesterday, '16:00'));
    log(107, 'MEETING_ENDED', 1, atTime(yesterday, '17:00'));
    log(107, 'ATTENDANCE_OVERRIDDEN', 1, atTime(yesterday, '17:20'), 'Priya Natarajan: Present. Left early due to an emergency');
    log(107, 'ATTENDANCE_FINALIZED', 1, atTime(yesterday, '17:30'));

    // Finished, waiting for the host to review.
    add({ id: 110, title: 'Weekly sync', date: yesterday, start: '10:00', end: '11:00', roomId: 2, host: 1, participantIds: [1, 2, 3, 4, 5], status: 'Completed', phase: 'Ended', attendanceMethod: 'Dynamic QR' }, [], [2, 3, 4, 5]);
    rec(110, 1, { attendanceStatus: 'Present', validationStatus: 'Valid' });
    rec(110, 2, { attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: scan(110, 2, 'Entry', atTime(yesterday, '09:58'), 'Valid', north), exitScan: scan(110, 2, 'Exit', atTime(yesterday, '11:00'), 'Valid', north) });
    rec(110, 3, { attendanceStatus: 'Needs Review', validationStatus: 'Different Location', entryScan: scan(110, 3, 'Entry', atTime(yesterday, '10:03'), 'Different Location', north, 0.004) });
    rec(110, 4, { attendanceStatus: 'Needs Review', validationStatus: 'Valid', entryScan: scan(110, 4, 'Entry', atTime(yesterday, '10:01'), 'Valid', north) });
    rec(110, 5, {});
    log(110, 'MEETING_STARTED', 1, atTime(yesterday, '10:00'));
    log(110, 'MEETING_ENDED', 1, atTime(yesterday, '11:00'));

    add({ id: 108, title: 'Vendor call', date: yesterday, start: '11:30', end: '12:00', host: 11, participantIds: [11, 10], status: 'Cancelled', link: 'https://teams.epam.com/l/meetup-join/vendor', cancelNote: 'The vendor asked to reschedule.' });
    log(108, 'MEETING_CANCELLED', 11, atTime(addDays(today, -2), '15:00'), 'The vendor asked to reschedule.');

    return {
        version: DB_VERSION,
        people,
        rooms,
        meetings,
        qrSessions: [],
        scans,
        records,
        history,
        seq: { person: 14, room: 9, meeting: 300, session: 1, scan: scanSeq + 1, history: historySeq + 1 },
    };
}

