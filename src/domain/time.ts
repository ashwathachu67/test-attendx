// Local-time helpers. Dates are 'YYYY-MM-DD', times 'HH:mm'; nothing here depends on the UTC offset of the viewer.

export interface TimeOfDay { hours: number; minutes: number }

const pad = (n: number) => String(n).padStart(2, '0');

export const toDateStr = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toTimeStr = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function parseDate(date: string): Date {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d);
}

export const minutesOf = (time: string): number => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
};

export const timeFromMinutes = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export function atTime(date: string, time: string): Date {
    const d = parseDate(date);
    d.setHours(Math.floor(minutesOf(time) / 60), minutesOf(time) % 60, 0, 0);
    return d;
}

export const timeToPicker = (time: string | null): TimeOfDay | null => (time ? { hours: Math.floor(minutesOf(time) / 60), minutes: minutesOf(time) % 60 } : null);
export const pickerToTime = (t: TimeOfDay | null): string | null => (t ? `${pad(t.hours)}:${pad(t.minutes)}` : null);

export const addDays = (date: string, days: number): string => {
    const d = parseDate(date);
    d.setDate(d.getDate() + days);
    return toDateStr(d);
};

export const todayStr = (now: Date = new Date()): string => toDateStr(now);

export function formatDate(date: string, opts: { year?: boolean } = {}): string {
    return parseDate(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(opts.year ? { year: 'numeric' } : {}) });
}

export function formatDateLong(date: string): string {
    return parseDate(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

export const formatClock = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const formatDateTime = (iso: string): string => `${formatDate(toDateStr(new Date(iso)))}, ${formatClock(iso)}`;

export function formatDuration(minutes: number): string {
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
}

export function relativeLabel(target: Date, now: Date): string {
    const diff = Math.round((target.getTime() - now.getTime()) / 60000);
    const abs = Math.abs(diff);
    const span = abs < 60 ? `${abs} min` : abs < 1440 ? formatDuration(abs) : `${Math.round(abs / 1440)} d`;
    return diff >= 0 ? `in ${span}` : `${span} ago`;
}

export function greeting(now: Date): string {
    const h = now.getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** True when [aStart, aEnd) overlaps [bStart, bEnd) (minutes since midnight). */
export const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number): boolean => aStart < bEnd && aEnd > bStart;
