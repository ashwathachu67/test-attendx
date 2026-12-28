import type { Meeting, MeetingInput, MeetingType, Room, RoomInput } from './types';
import { minutesOf, overlaps, todayStr, toTimeStr } from './time';

export type FieldErrors<K extends string> = Partial<Record<K, string>>;
export type MeetingField = 'title' | 'date' | 'start' | 'end' | 'room' | 'link' | 'participants' | 'window' | 'radius';
export type RoomField = 'name' | 'building' | 'capacity' | 'floor';

const URL_RE = /^https:\/\/[^\s/$.?#][^\s]*$/i;

export interface MeetingValidationContext {
    now: Date;
    room: Room | null;
    /** Skip the "must be in the future" and conflict-adjacent rules that only apply to complete meetings. */
    draft: boolean;
}

/** Validates a meeting form. Drafts only need a title; everything else is checked when publishing. */
export function validateMeeting(input: MeetingInput, ctx: MeetingValidationContext): FieldErrors<MeetingField> {
    const e: FieldErrors<MeetingField> = {};
    if (!input.title.trim()) e.title = 'Enter a meeting title so people know what it is about.';
    if (input.link && !URL_RE.test(input.link.trim())) e.link = 'Enter a valid link that starts with https://.';
    if (ctx.draft) return e;

    if (!input.date) e.date = 'Choose a date.';
    else if (input.date < todayStr(ctx.now)) e.date = 'Choose a date that is today or later.';
    if (!input.start) e.start = 'Choose a start time.';
    if (!input.end) e.end = 'Choose an end time.';
    else if (input.start && minutesOf(input.end) <= minutesOf(input.start)) e.end = 'The end time must be after the start time.';

    if (input.date && input.end && !e.date && !e.end && input.date === todayStr(ctx.now) && minutesOf(input.end) <= minutesOf(toTimeStr(ctx.now))) {
        e.end = 'This time has already passed today.';
    }

    if (input.roomId === null && !input.link.trim()) e.room = 'Pick a room or add an online meeting link.';
    if (ctx.room) {
        if (!ctx.room.active) e.room = `${ctx.room.name} is not available for booking.`;
        else {
            // participantIds excludes the host, who also needs a seat.
            const total = new Set(input.participantIds).size + 1;
            if (total > ctx.room.capacity) e.room = `${ctx.room.name} seats ${ctx.room.capacity}, but ${total} people are invited.`;
        }
    }
    if (input.attendanceMethod === 'Static QR' && (!Number.isInteger(input.windowMinutes) || input.windowMinutes < 1 || input.windowMinutes > 120)) {
        e.window = 'Enter a whole number of minutes between 1 and 120.';
    }
    if (input.attendanceMethod !== 'None' && input.requireLocation && (!Number.isFinite(input.buildingRadius) || input.buildingRadius < 10 || input.buildingRadius > 2000)) {
        e.radius = 'Radius must be between 10 and 2000 metres.';
    }
    return e;
}

export const meetingTypeFor = (roomId: number | null, link: string): MeetingType => (roomId !== null && link.trim() ? 'Hybrid' : roomId !== null ? 'In person' : 'Online');

/** Meetings that occupy the room during the requested slot (cancelled meetings and drafts do not hold a room). */
export function roomConflicts(meetings: Meeting[], roomId: number, date: string, start: string, end: string, excludeId?: number): Meeting[] {
    const s = minutesOf(start);
    const e = minutesOf(end);
    return meetings.filter(
        (m) => m.id !== excludeId && m.roomId === roomId && m.date === date && m.status !== 'Cancelled' && m.status !== 'Draft' && overlaps(s, e, minutesOf(m.start), minutesOf(m.end)),
    );
}

export function validateRoom(input: RoomInput, existing: Room[], editingId?: number): FieldErrors<RoomField> {
    const e: FieldErrors<RoomField> = {};
    const name = input.name.trim();
    if (!name) e.name = 'Enter a room name.';
    if (!input.building) e.building = 'Select the building this room is in.';
    if (name && input.building && existing.some((r) => r.id !== editingId && r.building === input.building && r.name.toLowerCase() === name.toLowerCase())) {
        e.name = `A room named "${name}" already exists in ${input.building}. Use a different name.`;
    }
    if (input.capacity === null || !Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 200) {
        e.capacity = 'Capacity must be a whole number between 1 and 200.';
    }
    if (input.floor !== null && (!Number.isInteger(input.floor) || input.floor < -2 || input.floor > 40)) e.floor = 'Floor must be between -2 and 40.';
    return e;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
