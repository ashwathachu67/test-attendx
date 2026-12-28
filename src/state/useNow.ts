import { useEffect, useState } from 'react';

/** Current time, refreshed on an interval so time-dependent UI (starts in 5 min, window closes) stays correct. */
export function useNow(intervalMs = 15_000): Date {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setNow(new Date()), intervalMs);
        return () => clearInterval(id);
    }, [intervalMs]);
    return now;
}
