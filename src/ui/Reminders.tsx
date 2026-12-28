import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { startOf } from '../domain/meetingFlow';
import { formatDuration } from '../domain/time';
import { useCurrentUser } from '../state/CurrentUser';
import { useLiveQuery } from '../state/useLiveQuery';
import { useNotify } from '../state/useNotify';
import { useNow } from '../state/useNow';

const KEY = 'attendx.reminded';
const LEAD_MINUTES = 15;

const readSeen = (): string[] => {
    try {
        return JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    } catch {
        return [];
    }
};
const writeSeen = (seen: string[]) => {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(seen));
    } catch { /* ignore */ }
};

/** In-app reminder shown once per meeting when it is about to start (for meetings with "remind everyone" on). */
export function Reminders() {
    const { user } = useCurrentUser();
    const meetings = useLiveQuery(() => api.listMeetings(), [user.id]);
    const now = useNow(30_000);
    const notify = useNotify();
    const navigate = useNavigate();

    useEffect(() => {
        if (!meetings.data) return;
        const seen = readSeen();
        let changed = false;
        meetings.data.forEach((m) => {
            if (!m.reminder || m.status !== 'Scheduled' || m.responses[user.id] === 'Declined') return;
            const minutes = Math.round((startOf(m).getTime() - now.getTime()) / 60000);
            const key = `${user.id}:${m.id}`;
            if (minutes > 0 && minutes <= LEAD_MINUTES && !seen.includes(key)) {
                seen.push(key);
                changed = true;
                notify.info(`"${m.title}" starts in ${formatDuration(minutes)}.`);
            }
        });
        if (changed) writeSeen(seen);
    }, [meetings.data, now, notify, user.id, navigate]);

    return null;
}
