// Permission model from er-diagram.md.
//   Admin:    edit rooms, manage the people directory, view every meeting (read-only).
//   Employee: create meetings, run their own meetings (QR, attendance), scan as a participant.
// The API enforces the same rules, so the UI never has to be the only gate.
import type { Meeting, Person } from './types';

type User = Pick<Person, 'id' | 'role'>;

export const isAdmin = (u: User): boolean => u.role === 'Admin';
export const isEmployee = (u: User): boolean => u.role === 'Employee';
export const isHost = (m: Pick<Meeting, 'host'>, u: User): boolean => m.host === u.id;
export const isParticipant = (m: Pick<Meeting, 'participantIds'>, u: User): boolean => m.participantIds.includes(u.id);

export const canCreateMeeting = (u: User): boolean => isEmployee(u);

export function canViewMeeting(m: Meeting, u: User): boolean {
    if (isAdmin(u)) return m.status !== 'Draft';
    if (m.status === 'Draft') return isHost(m, u);
    return isHost(m, u) || isParticipant(m, u);
}

/** Host-only controls: edit, cancel, start/end, QR sessions, attendance review. */
export const canManageMeeting = (m: Meeting, u: User): boolean => isEmployee(u) && isHost(m, u);

export const canScanAsParticipant = (m: Meeting, u: User): boolean => isEmployee(u) && isParticipant(m, u) && !isHost(m, u) && m.attendanceMethod !== 'None';

export const canManageRooms = (u: User): boolean => isAdmin(u);
export const canManagePeople = (u: User): boolean => isAdmin(u);
