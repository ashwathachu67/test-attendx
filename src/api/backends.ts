// Where the database actually lives. db.ts talks to a Backend and does not care which one it got.
//   server  - the data server (server/dataServer.ts, backed by a SQLite file): shared by every browser and device, and kept
//             across restarts of the server.
//   browser - this browser's localStorage: only for a host that has no data server at all (a plain static host). It is
//             private to one browser, so db.ts never uses it just because the server was slow or unreachable.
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
    /**
     * Calls `onChange` when someone else (another tab, browser or device) changed the data, and `onStatus` whenever the
     * connection to the store goes down (false) or comes back (true). Returns a stop function.
     */
    watch(onChange: () => void, onStatus?: (reachable: boolean) => void): () => void;
}

export interface BrowserBackend extends Backend {
    loadSync(): Snapshot;
    saveSync(baseRev: number, state: DbState, force?: boolean): SaveResult;
}

// ---- data server -----------------------------------------------------------------------------------------------

const ENDPOINT = '/api/db';
// A phone on a slow Wi-Fi or a tunnel needs far longer than a laptop on localhost to fetch the whole snapshot.
const LOAD_TIMEOUT_MS = 10_000;
const SAVE_TIMEOUT_MS = 10_000;
const POLL_TIMEOUT_MS = 3_000;
const POLL_MS = 1000;

const unavailable = (why = 'The data server is not responding. Check your connection and try again.') => new ApiError('UNAVAILABLE', why);

/** This host has no data server (it answered, but not with our JSON): the case where the browser's own storage is the right fallback. */
const noDataServer = () => new ApiError('UNAVAILABLE', 'This host has no data server.', { noDataServer: true });
export const isNoDataServer = (e: unknown): boolean => e instanceof ApiError && (e.details as { noDataServer?: boolean } | undefined)?.noDataServer === true;

export function createServerBackend(): Backend {
    // Last revision this client knows about, so polling can tell "someone else wrote" from "that was me".
    let known = -1;
    let channel: BroadcastChannel | null = null;
    const tabs = () => (channel ??= typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('attendx.db') : null);

    /**
     * Throws UNAVAILABLE when the server cannot be reached or does not answer in time. A host that answers with something
     * that is not JSON (a static host serving index.html for /api/db) comes back as `body: null` instead, so callers can
     * tell "no data server here" from "the data server is down".
     */
    async function request<T>(path: string, timeoutMs: number, init?: RequestInit): Promise<{ status: number; body: T | null }> {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), timeoutMs);
        try {
            const res = await fetch(path, { ...init, signal: abort.signal, cache: 'no-store' });
            let body: T | null = null;
            try { body = (await res.json()) as T; } catch { /* not JSON */ }
            return { status: res.status, body };
        } catch {
            throw unavailable();
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        kind: 'server',

        async load() {
            const { status, body } = await request<Snapshot & { error?: string }>(ENDPOINT, LOAD_TIMEOUT_MS);
            if (status === 200 && typeof body?.rev === 'number') {
                known = body.rev;
                return body;
            }
            // 404 / 405 / not JSON: nothing here answers the data protocol at all.
            if (status === 404 || status === 405 || body === null) throw noDataServer();
            throw unavailable(body.error ?? 'The data server returned an error. Try again in a moment.');
        },

        async save(baseRev, state, force = false) {
            const { status, body } = await request<Snapshot & { rev: number; error?: string }>(ENDPOINT, SAVE_TIMEOUT_MS, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseRev, state, force }),
            });
            if (status === 409 && typeof body?.rev === 'number') {
                known = body.rev;
                return { ok: false, latest: body };
            }
            if (status !== 200 || typeof body?.rev !== 'number') throw unavailable(body?.error);
            known = body.rev;
            tabs()?.postMessage(body.rev);
            return { ok: true, rev: body.rev };
        },

        watch(onChange, onStatus) {
            let busy = false;
            const poll = async () => {
                if (busy) return;
                busy = true;
                try {
                    const { status, body } = await request<{ rev: number }>(`${ENDPOINT}/rev`, POLL_TIMEOUT_MS);
                    if (status === 200 && typeof body?.rev === 'number') {
                        onStatus?.(true);
                        if (body.rev !== known) {
                            known = body.rev;
                            onChange();
                        }
                    } else {
                        onStatus?.(false);
                    }
                } catch {
                    onStatus?.(false); // unreachable right now: the next tick tries again
                } finally {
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
