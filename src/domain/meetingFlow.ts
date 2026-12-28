// Meeting lifecycle: what status to show, and which actions are available to whom right now.
//
//   Draft -> Scheduled -> In progress -> Completed            (or Cancelled before it starts)
//   phase: Not Started -> Started | In Progress -> (Entry QR Active) -> In Progress -> (Exit QR Active) -> Ended -> Attendance Finalized
import type { AttendanceMethod, DisplayStatus, Meeting, MeetingPhase, Person } from './types';
import { atTime, minutesOf } from './time';
import { canManageMeeting, canScanAsParticipant, canViewMeeting, isHost, isParticipant } from './permissions';

export const START_EARLY_MINUTES = 30;
export const startOf = (m: Pick<Meeting, 'date' | 'start'>): Date => atTime(m.date, m.start);
export const endOf = (m: Pick<Meeting, 'date' | 'end'>): Date => atTime(m.date, m.end);
export const durationMinutes = (m: Pick<Meeting, 'start' | 'end'>): number => minutesOf(m.end) - minutesOf(m.start);

export function displayStatus(m: Meeting, now: Date): DisplayStatus {
    if (m.status === 'Scheduled' && now >= endOf(m)) return 'Missed';
    return m.status;
}

/** Sorting/filtering buckets used by the list and dashboard. */
export function bucketOf(m: Meeting, now: Date): 'upcoming' | 'past' | 'cancelled' | 'drafts' {
    if (m.status === 'Draft') return 'drafts';
    if (m.status === 'Cancelled') return 'cancelled';
    if (m.status === 'Completed' || displayStatus(m, now) === 'Missed') return 'past';
    return 'upcoming';
}

export const compareByStart = (a: Meeting, b: Meeting): number => startOf(a).getTime() - startOf(b).getTime();

export const hasQr = (method: AttendanceMethod): boolean => method !== 'None';
export const isQrActive = (phase: MeetingPhase): boolean => phase === 'Entry QR Active' || phase === 'Exit QR Active';

export type StaticQrState = 'not-ready' | 'active' | 'closed';

/** Static QR becomes visible shortly before the meeting and closes when the attendance window ends. */
export function staticQrState(m: Meeting, now: Date): StaticQrState {
    const window = m.attendanceConfig?.windowMinutes ?? 15;
    const start = startOf(m).getTime();
    if (m.status === 'Cancelled' || m.status === 'Completed' || m.status === 'Draft') return 'closed';
    if (now.getTime() < start - Math.max(START_EARLY_MINUTES, window) * 60000) return 'not-ready';
    if (now.getTime() > start + window * 60000) return 'closed';
    return 'active';
}

export function staticWindow(m: Meeting): { opens: Date; closes: Date } | null {
    if (m.attendanceMethod !== 'Static QR' || !m.attendanceConfig) return null;
    const start = startOf(m).getTime();
    const w = m.attendanceConfig.windowMinutes * 60000;
    return { opens: new Date(start - w), closes: new Date(start + w) };
}

export type ScanBlock = 'not-participant' | 'no-attendance' | 'inactive' | 'before-window' | 'window-closed' | 'no-session';
export type ScanAvailability = { ok: true; kind: 'static' | 'entry' | 'exit' } | { ok: false; reason: ScanBlock };

/** Can this user scan for this meeting right now? (Does not check whether they already did.) */
export function scanAvailability(m: Meeting, user: Pick<Person, 'id' | 'role'>, now: Date): ScanAvailability {
    if (m.attendanceMethod === 'None') return { ok: false, reason: 'no-attendance' };
    if (!canScanAsParticipant(m, user)) return { ok: false, reason: 'not-participant' };
    if (m.status !== 'Scheduled' && m.status !== 'In progress') return { ok: false, reason: 'inactive' };
    if (m.attendanceMethod === 'Static QR') {
        const w = staticWindow(m);
        if (!w) return { ok: false, reason: 'inactive' };
        if (now < w.opens) return { ok: false, reason: 'before-window' };
        if (now > w.closes) return { ok: false, reason: 'window-closed' };
        return { ok: true, kind: 'static' };
    }
    if (m.phase === 'Entry QR Active') return { ok: true, kind: 'entry' };
    if (m.phase === 'Exit QR Active') return { ok: true, kind: 'exit' };
    return { ok: false, reason: 'no-session' };
}

export interface MeetingFlags {
    status: DisplayStatus;
    isHost: boolean;
    canEdit: boolean;
    canCancel: boolean;
    canStart: boolean;
    canEnd: boolean;
    canViewStaticQr: boolean;
    canStartEntry: boolean;
    canStartExit: boolean;
    canStopQr: boolean;
    /** Open the full-screen presenter for the active (or last) dynamic session. */
    canOpenPresenter: boolean;
    canReview: boolean;
    isFinalized: boolean;
    canScan: boolean;
    canRespond: boolean;
    needsReview: boolean;
}

/** Everything the UI needs to decide which buttons to show, derived in one place. */
export function meetingFlags(m: Meeting, user: Pick<Person, 'id' | 'role'>, now: Date): MeetingFlags {
    const manage = canManageMeeting(m, user);
    const status = displayStatus(m, now);
    const notStarted = m.phase === 'Not Started';
    const live = m.status === 'In progress';
    const qrMethod = hasQr(m.attendanceMethod);
    const dynamic = m.attendanceMethod === 'Dynamic QR';
    const startableWindow = now.getTime() >= startOf(m).getTime() - START_EARLY_MINUTES * 60000 && now < endOf(m);
    const betweenSessions = live && (m.phase === 'Started' || m.phase === 'In Progress');
    const ended = m.phase === 'Ended' || m.phase === 'Attendance Finalized';

    return {
        status,
        isHost: isHost(m, user),
        canEdit: manage && (m.status === 'Draft' || (m.status === 'Scheduled' && notStarted)),
        canCancel: manage && (m.status === 'Draft' || (m.status === 'Scheduled' && notStarted)),
        canStart: manage && m.status === 'Scheduled' && notStarted && startableWindow,
        canEnd: manage && live && !ended,
        canViewStaticQr: manage && m.attendanceMethod === 'Static QR' && m.status !== 'Draft' && m.status !== 'Cancelled',
        canStartEntry: manage && dynamic && betweenSessions,
        canStartExit: manage && dynamic && betweenSessions && m.phase === 'In Progress',
        canStopQr: manage && dynamic && isQrActive(m.phase),
        canOpenPresenter: manage && dynamic && isQrActive(m.phase),
        canReview: manage && qrMethod && ended,
        isFinalized: m.phase === 'Attendance Finalized',
        canScan: scanAvailability(m, user, now).ok,
        canRespond: isParticipant(m, user) && !isHost(m, user) && (m.status === 'Scheduled') && now < endOf(m) && canViewMeeting(m, user),
        needsReview: manage && qrMethod && m.phase === 'Ended',
    };
}
