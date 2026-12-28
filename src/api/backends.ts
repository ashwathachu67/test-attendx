// Where the database actually lives. db.ts talks to a Backend and does not care which one it got.
//   server  - the in-memory data server (server/memoryDb.ts): shared by every browser, cleared when the server stops.
//   browser - this browser's localStorage: the fallback when no data server answers (static hosting, offline).
import type { DbState } from '../domain/types';
import { ApiError } from './errors';

/** The data plus a revision that goes up on every write. `state` is null until somebody seeds it. */
export interface Snapshot { rev: number; state: DbState | null }
export type SaveResult = { ok: true; rev: number } | { ok: false; latest: Snapshot };

export interface Backend {
    readonly kind: 'server' | 'browser';
    load(): Promise<Snapshot>;
    /** Writes only if `baseRev` is still the current revision (otherwise returns the latest snapshot). `force` overwrites. */
    save(baseRev: number, state: DbState, force?: boolean): Promise<SaveResult>;
    /** Calls `onChange` when someone else (another tab, browser or device) changed the data. Returns a stop function. */
    watch(onChange: () => void): () => void;
}

export interface BrowserBackend extends Backend {
    loadSync(): Snapshot;
    saveSync(baseRev: number, state: DbState, force?: boolean): SaveResult;
}

// ---- data server -----------------------------------------------------------------------------------------------

const ENDPOINT = '/api/db';
const REQUEST_TIMEOUT_MS = 2000;
const POLL_MS = 1000;

const unavailable = () => new ApiError('UNAVAILABLE', 'The data server is not responding. Check your connection and try again.');

export function createServerBackend(): Backend {
    // Last revision this client knows about, so polling can tell "someone else wrote" from "that was me".
    let known = -1;
    let channel: BroadcastChannel | null = null;
    const tabs = () => (channel ??= typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('attendx.db') : null);

    async function request<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
        try {
            const res = await fetch(path, { ...init, signal: abort.signal, cache: 'no-store' });
            // A host without the data server answers /api/db with 404 or an HTML page; parsing it as JSON fails, which means "no server".
            return { status: res.status, body: (await res.json()) as T };
        } catch {
            throw unavailable();
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        kind: 'server',

        async load() {
            const { status, body } = await request<Snapshot>(ENDPOINT);
            if (status !== 200 || typeof body?.rev !== 'number') throw unavailable();
            known = body.rev;
            return body;
        },

        async save(baseRev, state, force = false) {
            const { status, body } = await request<Snapshot & { rev: number }>(ENDPOINT, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseRev, state, force }),
            });
            if (status === 409 && typeof body?.rev === 'number') {
                known = body.rev;
                return { ok: false, latest: body };
            }
            if (status !== 200 || typeof body?.rev !== 'number') throw unavailable();
            known = body.rev;
            tabs()?.postMessage(body.rev);
            return { ok: true, rev: body.rev };
        },

        watch(onChange) {
            let busy = false;
            const poll = async () => {
                if (busy) return;
                busy = true;
                try {
                    const { status, body } = await request<{ rev: number }>(`${ENDPOINT}/rev`);
                    if (status === 200 && body.rev !== known) {
                        known = body.rev;
                        onChange();
                    }
                } catch { /* server unreachable right now: the next tick tries again */ } finally {
                    busy = false;
                }
            };
            const timer = setInterval(poll, POLL_MS);
            // Tabs of the same browser hear about writes immediately; the poll covers other browsers and devices.
            const bus = tabs();
            if (bus) bus.onmessage = () => onChange();
            return () => {
                clearInterval(timer);
                if (bus) bus.onmessage = null;
            };
        },
    };
}

// ---- this browser -----------------------------------------------------------------------------------------------

const KEY = 'attendx.db';
const REV_KEY = 'attendx.db.rev';

export function createBrowserBackend(): BrowserBackend {
    // The copy used when storage is blocked or full, and the one that remembers the latest write.
    let mem: Snapshot = { rev: 0, state: null };

    const loadSync = (): Snapshot => {
        try {
            const raw = localStorage.getItem(KEY);
            if (raw) mem = { rev: Number(localStorage.getItem(REV_KEY)) || 1, state: JSON.parse(raw) as DbState };
        } catch { /* unreadable or blocked: keep the in-memory copy */ }
        return mem;
    };

    const saveSync = (baseRev: number, state: DbState, force = false): SaveResult => {
        // Read first so a write from another tab is noticed instead of overwritten.
        const current = loadSync();
        if (!force && current.rev !== baseRev) return { ok: false, latest: current };
        mem = { rev: current.rev + 1, state };
        try {
            localStorage.setItem(KEY, JSON.stringify(state));
            localStorage.setItem(REV_KEY, String(mem.rev));
        } catch { /* storage full or blocked: the in-memory copy still works for this tab */ }
        return { ok: true, rev: mem.rev };
    };

    return {
        kind: 'browser',
        loadSync,
        saveSync,
        load: async () => loadSync(),
        save: async (baseRev, state, force) => saveSync(baseRev, state, force),
        watch(onChange) {
            if (typeof window === 'undefined') return () => undefined;
            const listener = (e: StorageEvent) => { if (e.key === KEY || e.key === REV_KEY) onChange(); };
            window.addEventListener('storage', listener);
            return () => window.removeEventListener('storage', listener);
        },
    };
}
