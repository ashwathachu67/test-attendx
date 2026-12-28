// Who is signed in. The session lives in sessionStorage, so it belongs to one browser tab: open two tabs and sign in as
// a host in one and a participant in the other, against the same shared data. Closing the tab signs you out.
// This is the only place that knows the current user; api/client.ts reads it on every call.
const KEY = 'attendx.session.userId';

// undefined = not read from storage yet; null = signed out.
let memory: number | null | undefined;
const listeners = new Set<() => void>();

export function getSessionUserId(): number | null {
    if (memory !== undefined) return memory;
    try {
        const raw = sessionStorage.getItem(KEY);
        memory = raw ? Number(raw) || null : null;
    } catch {
        memory = null;
    }
    return memory;
}

export function setSessionUserId(id: number): void {
    memory = id;
    try {
        sessionStorage.setItem(KEY, String(id));
    } catch { /* storage blocked: the session still lasts as long as this page */ }
    listeners.forEach((l) => l());
}

export function clearSession(): void {
    memory = null;
    try {
        sessionStorage.removeItem(KEY);
    } catch { /* ignore */ }
    listeners.forEach((l) => l());
}

export const subscribeSession = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};
