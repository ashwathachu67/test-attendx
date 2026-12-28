import type { Booking } from '../../api/client';
import type { Query } from '../../state/useLiveQuery';
import type { Room, RoomStatus } from '../../domain/types';
import { DAY_END_HOUR, DAY_START_HOUR } from '../../domain/reference';
import { minutesOf, todayStr } from '../../domain/time';

export const AXIS_START = DAY_START_HOUR * 60;
export const AXIS_LENGTH = (DAY_END_HOUR - DAY_START_HOUR) * 60;
export const AXIS_HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR + 1 }, (_, i) => DAY_START_HOUR + i);

/** Room state is derived: deactivated rooms are in maintenance, otherwise it is occupied while a booking covers "now". */
export function roomStatus(room: Room, bookings: Booking[], now: Date): RoomStatus {
    if (!room.active) return 'Maintenance';
    const today = todayStr(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const busy = bookings.some((b) => b.roomId === room.id && b.date === today && minutesOf(b.start) <= nowMin && nowMin < minutesOf(b.end));
    return busy ? 'Occupied' : 'Available';
}

/** Share of the working day (08:00-18:00) that is booked, 0-100. */
export function utilization(roomBookings: Pick<Booking, 'start' | 'end'>[]): number {
    const booked = roomBookings.reduce((sum, b) => {
        const s = Math.max(AXIS_START, minutesOf(b.start));
        const e = Math.min(AXIS_START + AXIS_LENGTH, minutesOf(b.end));
        return sum + Math.max(0, e - s);
    }, 0);
    return Math.min(100, Math.round((booked / AXIS_LENGTH) * 100));
}

/** Position of a booking on the timeline axis as percentages, or null when it lies outside the visible hours. */
export function blockGeometry(b: Pick<Booking, 'start' | 'end'>): { left: number; width: number } | null {
    const s = Math.max(AXIS_START, minutesOf(b.start));
    const e = Math.min(AXIS_START + AXIS_LENGTH, minutesOf(b.end));
    if (e <= s) return null;
    return { left: ((s - AXIS_START) / AXIS_LENGTH) * 100, width: ((e - s) / AXIS_LENGTH) * 100 };
}

export function nowPosition(date: string, now: Date): number | null {
    if (date !== todayStr(now)) return null;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin < AXIS_START || nowMin > AXIS_START + AXIS_LENGTH) return null;
    return ((nowMin - AXIS_START) / AXIS_LENGTH) * 100;
}

/** Joins two queries so a page can show one loading / error state for both. */
export function combineQueries<A, B>(a: Query<A>, b: Query<B>): Query<{ a: A; b: B }> {
    return {
        data: a.data !== undefined && b.data !== undefined ? { a: a.data, b: b.data } : undefined,
        error: a.error ?? b.error,
        loading: a.loading || b.loading,
        refreshing: a.refreshing || b.refreshing,
        reload: () => { a.reload(); b.reload(); },
    };
}
