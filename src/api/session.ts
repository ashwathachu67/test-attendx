// Stand-in for authentication. Until sign-in exists, "who am I" is a per-tab choice so you can run a host
// in one tab and a participant in another against the same shared data.
const KEY = 'attendx.session.userId';
export const DEFAULT_USER_ID = 1;

let memory: number | null = null;
const listeners = new Set<() => void>();

export function getSessionUserId(): number {
    if (memory !== null) return memory;
    try {
        const raw = sessionStorage.getItem(KEY);
        if (raw) return (memory = Number(raw));
    } catch { /* ignore */ }
    return DEFAULT_USER_ID;
}

export function setSessionUserId(id: number): void {
    memory = id;
    try {
        sessionStorage.setItem(KEY, String(id));
    } catch { /* ignore */ }
    listeners.forEach((l) => l());
}

export const subscribeSession = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};
