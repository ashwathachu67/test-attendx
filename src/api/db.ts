// The database behind the API. Reads are synchronous against a local copy; writes go to the backend (the data server,
// which keeps them in a SQLite file, or this browser's localStorage when the host has no data server) with an optimistic
// revision check, so two tabs, browsers or devices working on the same meeting never overwrite each other. See
// backends.ts for where the data physically lives.
import type { DbState } from '../domain/types';
import { buildSeed, DB_VERSION } from './seed';
import { ApiError } from './errors';
import { createBrowserBackend, createServerBackend, isNoDataServer } from './backends';
import type { Backend, Snapshot } from './backends';

interface Loaded { rev: number; state: DbState }

const MAX_ATTEMPTS = 5;

const isValid = (v: unknown): v is DbState => !!v && typeof v === 'object' && (v as DbState).version === DB_VERSION && Array.isArray((v as DbState).meetings);

let backend: Backend | null = null;
let cache: Loaded | null = null;
let stopWatching: (() => void) | null = null;
let initializing: Promise<Backend['kind']> | null = null;
let changes = 0;
const listeners = new Set<() => void>();

// Whether the data server answered the last time we asked. Only meaningful in 'server' mode.
let reachable = true;
const connectionListeners = new Set<() => void>();
function setReachable(value: boolean) {
    if (reachable === value) return;
    reachable = value;
    connectionListeners.forEach((l) => l());
}

const notify = () => {
    changes += 1;
    listeners.forEach((l) => l());
};

/** One write or refresh at a time in this tab, so a refresh can never overwrite a newer local write. */
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.then(() => undefined, () => undefined);
    return run;
}

function watch() {
    stopWatching?.();
    const stopBackend = backend!.watch(() => { void refresh(); }, setReachable);
    // Browsers slow the timers of tabs nobody is looking at, so a tab left in the background can be minutes behind.
    // Check straight away when it comes back instead of waiting for the next poll.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined';
    if (hasDom) {
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
    }
    stopWatching = () => {
        stopBackend();
        if (hasDom) {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
        }
    };
}

/** Makes sure what we hold is usable: creates the demo data when the store is empty, or replaces an old unreadable copy. */
async function seeded(snap: Snapshot): Promise<Loaded> {
    let cur = snap;
    for (let attempt = 0; attempt < 3; attempt++) {
        if (isValid(cur.state)) return { rev: cur.rev, state: cur.state };
        const state = buildSeed();
        const saved = await backend!.save(cur.rev, state, cur.state !== null);
        if (saved.ok) return { rev: saved.rev, state };
        cur = saved.latest; // somebody else seeded first
    }
    throw new ApiError('UNAVAILABLE', 'The data store could not be set up.');
}

/** Used when nothing called initDb first (tests, tools): the browser backend works synchronously. */
function bootBrowser(): Loaded {
    const local = createBrowserBackend();
    backend = local;
    const snap = local.loadSync();
    if (isValid(snap.state)) {
        cache = { rev: snap.rev, state: snap.state };
    } else {
        const state = buildSeed();
        const saved = local.saveSync(snap.rev, state, snap.state !== null);
        cache = { rev: saved.ok ? saved.rev : saved.latest.rev, state };
    }
    watch();
    return cache;
}

const current = (): Loaded => cache ?? bootBrowser();

const CONNECT_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(): Promise<Backend['kind']> {
    const server = createServerBackend();
    let snap: Snapshot | undefined;
    for (let attempt = 1; !snap; attempt++) {
        try {
            snap = await server.load();
        } catch (e) {
            // A host with no data server at all (plain static hosting) is the one case for this browser's own storage.
            if (isNoDataServer(e)) {
                backend = null;
                cache = null;
                bootBrowser();
                return 'browser';
            }
            // The server is there but did not answer (slow Wi-Fi, still starting, restarting). Never swap in private
            // browser data for that: this device would then quietly show different meetings than everyone else.
            if (attempt >= CONNECT_ATTEMPTS) throw e;
            await sleep(500 * attempt);
        }
    }
    backend = server;
    cache = await seeded(snap);
    reachable = true;
    watch();
    return 'server';
}

/**
 * Connects to the data server (the dev and preview servers host it; it keeps the data in a SQLite file), and falls back to
 * this browser's storage only when the host has no data server at all. A server that exists but cannot be reached after a
 * few tries makes this reject with UNAVAILABLE, so the caller can say so and offer a retry (call it again to retry).
 */
export function initDb(): Promise<Backend['kind']> {
    initializing ??= connect().catch((e) => {
        initializing = null;
        throw e;
    });
    return initializing;
}

/** Where the data lives right now: "server" (the shared data server) or "browser" (this browser's localStorage). */
export const getDbMode = (): Backend['kind'] => backend?.kind ?? 'browser';

/** False while the data server cannot be reached; the screen then shows the last data it sent. Always true in "browser" mode. */
export const isServerReachable = (): boolean => backend?.kind !== 'server' || reachable;

export const subscribeConnection = (l: () => void): (() => void) => {
    connectionListeners.add(l);
    return () => connectionListeners.delete(l);
};

export const getDb = (): DbState => current().state;

/** Picks up changes made elsewhere. Also recovers if the data server was restarted and lost its data. */
function refresh(): Promise<void> {
    return serial(async () => {
        if (!backend) return;
        try {
            const snap = await backend.load();
            setReachable(true);
            if (cache && snap.rev === cache.rev && isValid(snap.state)) return;
            cache = await seeded(snap);
            notify();
        } catch {
            // Backend unreachable: keep what we have, the next change check tries again.
            setReachable(false);
        }
    });
}

/**
 * Reads the latest data from the store right now and resolves once this tab has it. Use it before showing someone a
 * fresh view (signing in as another user) so nothing depends on the poll having caught up.
 */
export const syncDb = (): Promise<void> => {
    current(); // make sure there is a backend to ask, even if initDb was never called (tests)
    return refresh();
};

/**
 * Apply a change atomically. The mutator receives a deep copy and returns a value; if it throws, nothing is saved.
 * If someone else saved first, the mutator runs again on their data so nothing is lost.
 */
export function transact<T>(mutate: (draft: DbState) => T): Promise<T> {
    return serial(async () => {
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const base = current();
            const draft = structuredClone(base.state);
            const result = mutate(draft);
            const saved = await backend!.save(base.rev, draft);
            if (saved.ok) {
                cache = { rev: saved.rev, state: draft };
                notify();
                return result;
            }
            cache = await seeded(saved.latest);
            notify();
        }
        throw new ApiError('UNAVAILABLE', 'The data kept changing while saving. Try again.');
    });
}

export function resetDb(): Promise<void> {
    return serial(async () => {
        const base = current();
        const state = buildSeed();
        const saved = await backend!.save(base.rev, state, true);
        if (!saved.ok) throw new ApiError('UNAVAILABLE', 'The data store could not be reset.');
        cache = { rev: saved.rev, state };
        notify();
    });
}

export const subscribeDb = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
};

/** Number of changes seen by this tab so far. */
export const getRev = (): number => changes;
