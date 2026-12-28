// Attendance reconciliation (er-diagram.md, "Attendance Reconciliation Logic").
import type { AttendanceRecord, AttendanceScan, AttendanceStatus, Meeting, ValidationStatus } from './types';

export interface Reconciled {
    attendanceStatus: AttendanceStatus;
    validationStatus: ValidationStatus | null;
}

const ok = (s: AttendanceScan | null): boolean => !!s && s.validationStatus === 'Valid';

/**
 * Derive a participant's status from their scans.
 *  - Static:  a valid scan is Present; any other recorded scan needs review.
 *  - Dynamic: while the meeting runs a valid entry counts as Present (provisional).
 *             Once it has ended: valid entry + valid exit is Present; entry without a valid exit needs review.
 *  - No scan at all stays "Not Marked" until the host finalizes, which turns it into Absent.
 */
export function reconcile(meeting: Pick<Meeting, 'attendanceMethod'>, entry: AttendanceScan | null, exit: AttendanceScan | null, ended: boolean): Reconciled {
    if (!entry && !exit) return { attendanceStatus: 'Not Marked', validationStatus: null };

    if (meeting.attendanceMethod === 'Static QR') {
        return ok(entry)
            ? { attendanceStatus: 'Present', validationStatus: 'Valid' }
            : { attendanceStatus: 'Needs Review', validationStatus: entry?.validationStatus ?? null };
    }

    if (!entry) return { attendanceStatus: 'Needs Review', validationStatus: exit?.validationStatus ?? null };
    if (!ok(entry)) return { attendanceStatus: 'Needs Review', validationStatus: entry.validationStatus };
    if (!ended) return { attendanceStatus: 'Present', validationStatus: 'Valid' };
    if (ok(exit)) return { attendanceStatus: 'Present', validationStatus: 'Valid' };
    return { attendanceStatus: 'Needs Review', validationStatus: exit?.validationStatus ?? 'Valid' };
}

export const emptyRecord = (meetingId: number, participantId: number): AttendanceRecord => ({
    meetingId,
    participantId,
    attendanceStatus: 'Not Marked',
    validationStatus: null,
    entryScan: null,
    exitScan: null,
    manualOverride: false,
    overrideReason: null,
    finalizedAt: null,
});

export function summarize(records: AttendanceRecord[]) {
    const count = (s: AttendanceStatus) => records.filter((r) => r.attendanceStatus === s).length;
    return { total: records.length, present: count('Present'), absent: count('Absent'), needsReview: count('Needs Review'), notMarked: count('Not Marked') };
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'critical';

export const attendanceTone: Record<AttendanceStatus, Tone> = {
    Present: 'success',
    Absent: 'critical',
    'Needs Review': 'warning',
    'Not Marked': 'neutral',
};

export const validationTone: Record<ValidationStatus, Tone> = {
    Valid: 'success',
    'Different Location': 'warning',
    'Permission Denied': 'critical',
    'Location Unavailable': 'warning',
    'Invalid QR': 'critical',
    'Expired QR': 'critical',
    'Already Scanned': 'warning',
    'Window Closed': 'critical',
    'Manual Override': 'info',
};
