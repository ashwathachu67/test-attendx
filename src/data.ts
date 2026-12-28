// Static mock data. The prototype has no backend; every screen reads from here.

export type MeetingStatus = 'Scheduled' | 'In progress' | 'Completed' | 'Cancelled' | 'Draft';
export type MeetingType = 'In person' | 'Online' | 'Hybrid';
export type RoomStatus = 'Available' | 'Occupied' | 'Maintenance';
export type Response = 'Accepted' | 'Pending' | 'Declined';
export type AttendanceMethod = 'Static QR' | 'Dynamic QR' | 'None';
export type AttendanceStatus = 'Present' | 'Absent' | 'Needs Review' | 'Not Marked';
export type ValidationStatus = 'Valid' | 'Different Location' | 'Permission Denied' | 'Location Unavailable' | 'Invalid QR' | 'Expired QR' | 'Already Scanned' | 'Window Closed';
export type QRSessionType = 'Entry' | 'Exit';
export type MeetingPhase = 'Not Started' | 'Started' | 'Entry QR Active' | 'In Progress' | 'Exit QR Active' | 'Ended' | 'Attendance Finalized';
export type UserRole = 'Admin' | 'Employee';

export interface User {
    id: number;
    name: string;
    email: string;
    role: UserRole;
}

// Current logged-in user (can be changed for demo purposes)
// Switch role between 'Admin' and 'Employee' to test different permission levels
export const CURRENT_USER: User = {
    id: 1,
    name: 'Anna Kowalski',
    email: 'anna.kowalski@epam.com',
    role: 'Employee', 
};

export interface Person {
    id: number;
    name: string;
    email: string;
    department: string;
    title: string;
    role: 'Organizer' | 'Required' | 'Optional';
    status: 'Active' | 'Invited' | 'Suspended';
}

export interface Room {
    id: number;
    name: string;
    building: string;
    floor: number;
    capacity: number;
    equipment: string[];
    status: RoomStatus;
    utilization: number; // % of working hours booked today
}

export interface Meeting {
    id: number;
    title: string;
    date: string; // display string, e.g. "Tue, 22 Dec"
    start: string;
    end: string;
    roomId: number | null;
    type: MeetingType;
    host: number;
    participantIds: number[];
    status: MeetingStatus;
    agenda?: string;
    attendanceMethod: AttendanceMethod;
    attendanceConfig?: AttendanceConfig;
    phase?: MeetingPhase;
    staticQRCode?: string;
}

export interface AttendanceConfig {
    method: AttendanceMethod;
    windowMinutes: number;
    buildingId: string;
    buildingRadius: number;
    requireLocation: boolean;
}

export interface Building {
    id: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
}

export interface QRSession {
    id: number;
    meetingId: number;
    type: QRSessionType;
    startedAt: string;
    endedAt: string | null;
    currentQRCode: string;
    lastRotatedAt: string;
    scannedParticipants: number[];
}

export interface AttendanceScan {
    id: number;
    meetingId: number;
    participantId: number;
    sessionType: QRSessionType;
    scannedAt: string;
    qrCode: string;
    latitude: number | null;
    longitude: number | null;
    locationAccuracy: number | null;
    validationStatus: ValidationStatus;
}

export interface AttendanceRecord {
    meetingId: number;
    participantId: number;
    attendanceStatus: AttendanceStatus;
    validationStatus: ValidationStatus | null;
    entryScan: AttendanceScan | null;
    exitScan: AttendanceScan | null;
    manualOverride: boolean;
    overrideReason: string | null;
    finalizedAt: string | null;
}

export const people: Person[] = [
    { id: 1, name: 'Anna Kowalski', email: 'anna.kowalski@epam.com', department: 'Delivery', title: 'Engagement Manager', role: 'Organizer', status: 'Active' },
    { id: 2, name: 'Marcus Lee', email: 'marcus.lee@epam.com', department: 'Engineering', title: 'Senior Developer', role: 'Required', status: 'Active' },
    { id: 3, name: 'Priya Natarajan', email: 'priya.natarajan@epam.com', department: 'Design', title: 'UX Lead', role: 'Required', status: 'Active' },
    { id: 4, name: 'Tomasz Nowak', email: 'tomasz.nowak@epam.com', department: 'Engineering', title: 'Tech Lead', role: 'Required', status: 'Active' },
    { id: 5, name: 'Sofia Ricci', email: 'sofia.ricci@epam.com', department: 'QA', title: 'QA Engineer', role: 'Optional', status: 'Active' },
    { id: 6, name: 'Daniel Okafor', email: 'daniel.okafor@epam.com', department: 'Product', title: 'Product Owner', role: 'Required', status: 'Active' },
    { id: 7, name: 'Hana Sato', email: 'hana.sato@epam.com', department: 'Design', title: 'Visual Designer', role: 'Optional', status: 'Invited' },
    { id: 8, name: 'Liam Murphy', email: 'liam.murphy@epam.com', department: 'Engineering', title: 'DevOps Engineer', role: 'Optional', status: 'Active' },
    { id: 9, name: 'Elena Petrova', email: 'elena.petrova@epam.com', department: 'HR', title: 'People Partner', role: 'Required', status: 'Active' },
    { id: 10, name: 'Omar Haddad', email: 'omar.haddad@epam.com', department: 'Finance', title: 'Business Analyst', role: 'Optional', status: 'Suspended' },
    { id: 11, name: 'Grace Chen', email: 'grace.chen@epam.com', department: 'Delivery', title: 'Project Manager', role: 'Required', status: 'Active' },
    { id: 12, name: 'Viktor Horvat', email: 'viktor.horvat@epam.com', department: 'Engineering', title: 'Developer', role: 'Optional', status: 'Invited' },
];

export const rooms: Room[] = [
    { id: 1, name: 'Aurora', building: 'HQ North', floor: 3, capacity: 12, equipment: ['Display', 'Video conferencing', 'Whiteboard'], status: 'Occupied', utilization: 82 },
    { id: 2, name: 'Borealis', building: 'HQ North', floor: 3, capacity: 6, equipment: ['Display', 'Whiteboard'], status: 'Available', utilization: 45 },
    { id: 3, name: 'Cascade', building: 'HQ North', floor: 4, capacity: 20, equipment: ['Projector', 'Video conferencing', 'Microphones'], status: 'Available', utilization: 64 },
    { id: 4, name: 'Delta', building: 'HQ North', floor: 4, capacity: 4, equipment: ['Display'], status: 'Maintenance', utilization: 0 },
    { id: 5, name: 'Everest', building: 'HQ South', floor: 1, capacity: 30, equipment: ['Projector', 'Video conferencing', 'Microphones', 'Whiteboard'], status: 'Occupied', utilization: 91 },
    { id: 6, name: 'Fjord', building: 'HQ South', floor: 2, capacity: 8, equipment: ['Display', 'Video conferencing'], status: 'Available', utilization: 38 },
    { id: 7, name: 'Glacier', building: 'HQ South', floor: 2, capacity: 8, equipment: ['Display', 'Whiteboard'], status: 'Available', utilization: 27 },
    { id: 8, name: 'Horizon', building: 'HQ South', floor: 5, capacity: 16, equipment: ['Projector', 'Video conferencing'], status: 'Available', utilization: 55 },
];

export const buildings: Building[] = [
    { id: 'hq-north', name: 'HQ North', address: '123 Main St', latitude: 40.7580, longitude: -73.9855 },
    { id: 'hq-south', name: 'HQ South', address: '456 Elm St', latitude: 40.7489, longitude: -73.9680 },
    { id: 'annex', name: 'Annex', address: '789 Oak Ave', latitude: 40.7614, longitude: -73.9776 },
];

export const meetings: Meeting[] = [
    { id: 101, title: 'Sprint planning', date: 'Mon, 28 Dec', start: '11:30', end: '12:30', roomId: 1, type: 'Hybrid', host: 1, participantIds: [1, 2, 3, 4, 5], status: 'In progress', agenda: 'Review backlog, confirm sprint goal, capacity check.', attendanceMethod: 'Dynamic QR', phase: 'Entry QR Active', attendanceConfig: { method: 'Dynamic QR', windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },
    { id: 102, title: 'Design review: booking flow', date: 'Tue, 22 Dec', start: '11:00', end: '12:00', roomId: 2, type: 'In person', host: 3, participantIds: [3, 6, 7, 1], status: 'Scheduled', attendanceMethod: 'Static QR', phase: 'Not Started', staticQRCode: 'MTG-102-STATIC-1735036800000', attendanceConfig: { method: 'Static QR', windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },
    { id: 103, title: 'Client sync - Northwind', date: 'Tue, 22 Dec', start: '14:00', end: '15:00', roomId: null, type: 'Online', host: 1, participantIds: [1, 6, 11], status: 'Scheduled', attendanceMethod: 'None' },
    { id: 104, title: 'Quarterly business review', date: 'Wed, 23 Dec', start: '10:00', end: '12:00', roomId: 5, type: 'Hybrid', host: 11, participantIds: [1, 2, 3, 4, 6, 9, 11], status: 'Scheduled', attendanceMethod: 'Dynamic QR', phase: 'Not Started', attendanceConfig: { method: 'Dynamic QR', windowMinutes: 20, buildingId: 'hq-south', buildingRadius: 150, requireLocation: true } },
    { id: 105, title: 'Onboarding: new joiners', date: 'Wed, 23 Dec', start: '15:00', end: '16:00', roomId: 6, type: 'In person', host: 9, participantIds: [9, 7, 12], status: 'Scheduled', attendanceMethod: 'Static QR', phase: 'Not Started', staticQRCode: 'MTG-105-STATIC-1735053600000', attendanceConfig: { method: 'Static QR', windowMinutes: 10, buildingId: 'hq-south', buildingRadius: 100, requireLocation: false } },
    { id: 106, title: 'Architecture deep-dive', date: 'Thu, 24 Dec', start: '13:00', end: '14:30', roomId: 3, type: 'Hybrid', host: 4, participantIds: [4, 2, 8, 1], status: 'Scheduled', attendanceMethod: 'None' },
    { id: 107, title: 'Retrospective', date: 'Mon, 21 Dec', start: '16:00', end: '17:00', roomId: 7, type: 'In person', host: 1, participantIds: [1, 2, 3, 5], status: 'Completed', attendanceMethod: 'Dynamic QR', phase: 'Attendance Finalized', attendanceConfig: { method: 'Dynamic QR', windowMinutes: 15, buildingId: 'hq-south', buildingRadius: 100, requireLocation: true } },
    { id: 108, title: 'Vendor call', date: 'Mon, 21 Dec', start: '11:30', end: '12:00', roomId: null, type: 'Online', host: 11, participantIds: [11, 10], status: 'Cancelled', attendanceMethod: 'None' },
    { id: 109, title: 'Hiring panel - Backend', date: 'Fri, 25 Dec', start: '10:00', end: '11:00', roomId: 2, type: 'In person', host: 4, participantIds: [4, 9], status: 'Draft', attendanceMethod: 'Static QR', attendanceConfig: { method: 'Static QR', windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },

    // January 1st meetings
    { id: 201, title: 'New Year Kickoff', date: 'Thu, 1 Jan', start: '09:00', end: '10:00', roomId: 1, type: 'In person', host: 1, participantIds: [1, 2, 3], status: 'Scheduled', attendanceMethod: 'Static QR', phase: 'Not Started', staticQRCode: 'MTG-201-STATIC-1735718400000', attendanceConfig: { method: 'Static QR', windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },
    { id: 202, title: 'Q1 Planning Session', date: 'Thu, 1 Jan', start: '10:30', end: '12:00', roomId: 2, type: 'Hybrid', host: 3, participantIds: [3, 4, 5, 6], status: 'Scheduled', attendanceMethod: 'Dynamic QR', phase: 'Not Started', attendanceConfig: { method: 'Dynamic QR', windowMinutes: 20, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },
    { id: 203, title: 'Team Lunch', date: 'Thu, 1 Jan', start: '12:00', end: '13:00', roomId: 4, type: 'In person', host: 1, participantIds: [1, 2, 3, 4, 5, 6], status: 'Scheduled', attendanceMethod: 'None' },
    { id: 204, title: 'Strategy Review', date: 'Thu, 1 Jan', start: '14:00', end: '15:30', roomId: 1, type: 'Hybrid', host: 11, participantIds: [11, 1, 2, 3], status: 'Scheduled', attendanceMethod: 'Static QR', phase: 'Not Started', staticQRCode: 'MTG-204-STATIC-1735736400000', attendanceConfig: { method: 'Static QR', windowMinutes: 15, buildingId: 'hq-north', buildingRadius: 100, requireLocation: true } },
    { id: 205, title: 'Tech Talk: AI Trends', date: 'Thu, 1 Jan', start: '16:00', end: '17:00', roomId: 3, type: 'Hybrid', host: 4, participantIds: [4, 7, 8, 9], status: 'Scheduled', attendanceMethod: 'None' },

];

export const qrSessions: QRSession[] = [
    { id: 1, meetingId: 101, type: 'Entry', startedAt: '2026-12-22T09:25:00Z', endedAt: null, currentQRCode: 'MTG-101-ENTRY-1735036500789', lastRotatedAt: '2026-12-22T09:32:45Z', scannedParticipants: [1, 2, 3] },
];

export const attendanceScans: AttendanceScan[] = [
    { id: 1, meetingId: 101, participantId: 1, sessionType: 'Entry', scannedAt: '2026-12-22T09:28:15Z', qrCode: 'MTG-101-ENTRY-1735036500123', latitude: 40.7581, longitude: -73.9856, locationAccuracy: 10, validationStatus: 'Valid' },
    { id: 2, meetingId: 101, participantId: 2, sessionType: 'Entry', scannedAt: '2026-12-22T09:30:42Z', qrCode: 'MTG-101-ENTRY-1735036500456', latitude: 40.7579, longitude: -73.9854, locationAccuracy: 15, validationStatus: 'Valid' },
    { id: 3, meetingId: 101, participantId: 3, sessionType: 'Entry', scannedAt: '2026-12-22T09:32:18Z', qrCode: 'MTG-101-ENTRY-1735036500789', latitude: 40.7620, longitude: -73.9900, locationAccuracy: 20, validationStatus: 'Different Location' },
    { id: 4, meetingId: 107, participantId: 1, sessionType: 'Entry', scannedAt: '2026-12-21T15:58:00Z', qrCode: 'MTG-107-ENTRY-1734969480000', latitude: 40.7490, longitude: -73.9681, locationAccuracy: 12, validationStatus: 'Valid' },
    { id: 5, meetingId: 107, participantId: 1, sessionType: 'Exit', scannedAt: '2026-12-21T16:59:30Z', qrCode: 'MTG-107-EXIT-1734973170000', latitude: 40.7488, longitude: -73.9679, locationAccuracy: 10, validationStatus: 'Valid' },
    { id: 6, meetingId: 107, participantId: 2, sessionType: 'Entry', scannedAt: '2026-12-21T15:59:15Z', qrCode: 'MTG-107-ENTRY-1734969555000', latitude: 40.7491, longitude: -73.9682, locationAccuracy: 8, validationStatus: 'Valid' },
    { id: 7, meetingId: 107, participantId: 2, sessionType: 'Exit', scannedAt: '2026-12-21T17:00:05Z', qrCode: 'MTG-107-EXIT-1734973205000', latitude: 40.7489, longitude: -73.9680, locationAccuracy: 11, validationStatus: 'Valid' },
    { id: 8, meetingId: 107, participantId: 3, sessionType: 'Entry', scannedAt: '2026-12-21T16:02:30Z', qrCode: 'MTG-107-ENTRY-1734969750000', latitude: 40.7492, longitude: -73.9683, locationAccuracy: 14, validationStatus: 'Valid' },
];

export const attendanceRecords: AttendanceRecord[] = [
    { meetingId: 101, participantId: 1, attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: attendanceScans[0], exitScan: null, manualOverride: false, overrideReason: null, finalizedAt: null },
    { meetingId: 101, participantId: 2, attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: attendanceScans[1], exitScan: null, manualOverride: false, overrideReason: null, finalizedAt: null },
    { meetingId: 101, participantId: 3, attendanceStatus: 'Needs Review', validationStatus: 'Different Location', entryScan: attendanceScans[2], exitScan: null, manualOverride: false, overrideReason: null, finalizedAt: null },
    { meetingId: 101, participantId: 4, attendanceStatus: 'Not Marked', validationStatus: null, entryScan: null, exitScan: null, manualOverride: false, overrideReason: null, finalizedAt: null },
    { meetingId: 101, participantId: 5, attendanceStatus: 'Not Marked', validationStatus: null, entryScan: null, exitScan: null, manualOverride: false, overrideReason: null, finalizedAt: null },
    { meetingId: 107, participantId: 1, attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: attendanceScans[3], exitScan: attendanceScans[4], manualOverride: false, overrideReason: null, finalizedAt: '2026-12-21T17:30:00Z' },
    { meetingId: 107, participantId: 2, attendanceStatus: 'Present', validationStatus: 'Valid', entryScan: attendanceScans[5], exitScan: attendanceScans[6], manualOverride: false, overrideReason: null, finalizedAt: '2026-12-21T17:30:00Z' },
    { meetingId: 107, participantId: 3, attendanceStatus: 'Needs Review', validationStatus: 'Valid', entryScan: attendanceScans[7], exitScan: null, manualOverride: true, overrideReason: 'Left early due to emergency', finalizedAt: '2026-12-21T17:30:00Z' },
    { meetingId: 107, participantId: 5, attendanceStatus: 'Absent', validationStatus: null, entryScan: null, exitScan: null, manualOverride: true, overrideReason: 'Did not attend', finalizedAt: '2026-12-21T17:30:00Z' },
];

export const equipmentOptions = ['Display', 'Projector', 'Video conferencing', 'Microphones', 'Whiteboard', 'Accessibility loop'];
export const buildingOptions = [{ id: 'HQ North', name: 'HQ North' }, { id: 'HQ South', name: 'HQ South' }, { id: 'Annex', name: 'Annex' }];

export const personById = (id: number) => people.find((p) => p.id === id)!;
export const roomById = (id: number | null) => rooms.find((r) => r.id === id);
export const buildingById = (id: string | undefined) => buildings.find((b) => b.id === id);
export const meetingById = (id: number) => meetings.find((m) => m.id === id);
export const attendanceRecordsByMeeting = (meetingId: number) => attendanceRecords.filter((r) => r.meetingId === meetingId);
export const qrSessionByMeeting = (meetingId: number, type?: QRSessionType) => qrSessions.find((s) => s.meetingId === meetingId && (!type || s.type === type));

// Initials avatar as an inline SVG data URI, so the prototype needs no image assets.
const avatarColors = ['#007BBD', '#528500', '#860F9E', '#C03316', '#9F6B04', '#0954A5', '#0B6F6F', '#AE1955'];
export function avatarUrl(name: string): string {
    const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
    const color = avatarColors[name.length % avatarColors.length];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="${color}"/><text x="30" y="38" font-family="Arial" font-size="24" font-weight="600" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
