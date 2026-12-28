// Developer switches for exercising states that are hard to hit by hand. Stored per browser.
export type LocationMode = 'real' | 'at-building' | 'far-away' | 'denied' | 'unavailable';

export interface DevSettings {
    /** Artificial network delay for API calls, in ms. */
    latency: number;
    /** Make every API call fail, to exercise error states. */
    failRequests: boolean;
    /** Where the scan page believes the device is. */
    location: LocationMode;
}

const KEY = 'attendx.dev';
const DEFAULTS: DevSettings = { latency: 150, failRequests: false, location: 'real' };

let cache: DevSettings | null = null;
const listeners = new Set<() => void>();

export function getDevSettings(): DevSettings {
    if (cache) return cache;
    try {
        const raw = localStorage.getItem(KEY);
        cache = { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
        cache = { ...DEFAULTS };
    }
    return cache!;
}

export function setDevSettings(patch: Partial<DevSettings>): void {
    cache = { ...getDevSettings(), ...patch };
    try {
        localStorage.setItem(KEY, JSON.stringify(cache));
    } catch { /* storage unavailable: keep the in-memory value */ }
    listeners.forEach((l) => l());
}

export const subscribeDevSettings = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};

// Keep tabs in sync: changing a switch in one tab applies to all of them.
if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
        if (e.key !== KEY) return;
        cache = null;
        listeners.forEach((l) => l());
    });
}
