// Domain model. Mirrors er-diagram.md; ids are numeric and dates are local ISO strings.

export type MeetingStatus = 'Scheduled' | 'In progress' | 'Completed' | 'Cancelled' | 'Draft';
/** Status shown to people: a scheduled meeting whose time has passed without being started is "Missed". */
export type DisplayStatus = MeetingStatus | 'Missed';
export type MeetingType = 'In person' | 'Online' | 'Hybrid';
export type RoomStatus = 'Available' | 'Occupied' | 'Maintenance';
export type Response = 'Accepted' | 'Pending' | 'Declined';
export type AttendanceMethod = 'Static QR' | 'Dynamic QR' | 'None';
export type AttendanceStatus = 'Present' | 'Absent' | 'Needs Review' | 'Not Marked';
export type ValidationStatus =
    | 'Valid'
    | 'Different Location'
    | 'Permission Denied'
    | 'Location Unavailable'
    | 'Invalid QR'
    | 'Expired QR'
    | 'Already Scanned'
    | 'Window Closed'
    | 'Manual Override';
export type QRSessionType = 'Entry' | 'Exit';
export type MeetingPhase = 'Not Started' | 'Started' | 'Entry QR Active' | 'In Progress' | 'Exit QR Active' | 'Ended' | 'Attendance Finalized';
export type UserRole = 'Admin' | 'Employee';
export type PersonStatus = 'Active' | 'Invited' | 'Suspended';

/** A directory entry. Also the signed-in user once auth exists (`role` is the system role). */
export interface Person {
    id: number;
    name: string;
    email: string;
    department: string;
    title: string;
    role: UserRole;
    status: PersonStatus;
    invitedAt?: string;
}

/**
 * How a person signs in. Kept apart from `Person` so the directory the UI receives never carries password material.
 * The password itself is never stored, only a salted PBKDF2 hash (see api/password.ts).
 */
export interface LoginCredential {
    personId: number;
    /** Lower-case; people may also sign in with their work email. */
    username: string;
    /** Hex. */
    salt: string;
    /** Hex PBKDF2-HMAC-SHA256 of the password. */
    hash: string;
    iterations: number;
}

export interface Building {
    id: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
}

export interface Room {
    id: number;
    name: string;
    building: string; // Building.name
    floor: number | null;
    capacity: number;
    equipment: string[];
    description: string;
    /** false = under maintenance / not bookable. */
    active: boolean;
}

export interface AttendanceConfig {
    /** Static QR only: scans are accepted this many minutes before and after the start time. */
    windowMinutes: number;
    /** Building whose coordinates scans are validated against. */
    buildingId: string | null;
    buildingRadius: number;
    requireLocation: boolean;
}

export interface Meeting {
    id: number;
    title: string;
    date: string; // YYYY-MM-DD (local)
    start: string; // HH:mm
    end: string; // HH:mm
    roomId: number | null;
    link: string;
    type: MeetingType;
    host: number;
    /** Always includes the host. */
    participantIds: number[];
    responses: Record<number, Response>;
    status: MeetingStatus;
    agenda: string;
    reminder: boolean;
    attendanceMethod: AttendanceMethod;
    attendanceConfig: AttendanceConfig | null;
    phase: MeetingPhase;
    staticQRCode: string | null;
    /** 6 digits people can type instead of scanning `staticQRCode`. Host-only, like the QR code itself. */
    staticShortCode: string | null;
    cancelNote: string | null;
    createdAt: string;
    updatedAt: string;
}

/** A 6-digit check-in code and when it was issued. */
export interface ShortCode {
    code: string;
    issuedAt: string;
}

export interface QRSession {
    id: number;
    meetingId: number;
    type: QRSessionType;
    startedAt: string;
    endedAt: string | null;
    currentQRCode: string;
    previousQRCode: string | null;
    lastRotatedAt: string;
    /**
     * Typeable codes for this session, newest last, at most two. They change much more slowly than the QR (people need
     * time to read and type), and a code stays redeemable for a while after the next one appears.
     */
    shortCodes: ShortCode[];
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

export type HistoryAction =
    | 'MEETING_CREATED'
    | 'MEETING_UPDATED'
    | 'MEETING_PUBLISHED'
    | 'MEETING_CANCELLED'
    | 'MEETING_STARTED'
    | 'MEETING_ENDED'
    | 'QR_SESSION_STARTED'
    | 'QR_SESSION_STOPPED'
    | 'ATTENDANCE_OVERRIDDEN'
    | 'ATTENDANCE_FINALIZED';

export interface HistoryEntry {
    id: number;
    meetingId: number;
    action: HistoryAction;
    actorId: number;
    at: string;
    detail: string | null;
}

/** Everything the app persists. Redis-style data (rotating codes) lives in `qrSessions`. */
export interface DbState {
    version: number;
    people: Person[];
    credentials: LoginCredential[];
    rooms: Room[];
    meetings: Meeting[];
    qrSessions: QRSession[];
    scans: AttendanceScan[];
    records: AttendanceRecord[];
    history: HistoryEntry[];
    seq: { person: number; room: number; meeting: number; session: number; scan: number; history: number };
}

/** The writable part of a meeting, as submitted by the form. Times are HH:mm. */
export interface MeetingInput {
    title: string;
    date: string | null;
    start: string | null;
    end: string | null;
    roomId: number | null;
    link: string;
    /** Host is added automatically. */
    participantIds: number[];
    agenda: string;
    reminder: boolean;
    attendanceMethod: AttendanceMethod;
    windowMinutes: number;
    requireLocation: boolean;
    buildingRadius: number;
}

export interface RoomInput {
    name: string;
    building: string | null;
    floor: number | null;
    capacity: number | null;
    equipment: string[];
    description: string;
    active: boolean;
}
