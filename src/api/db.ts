// The database behind the API. Reads are synchronous against a local copy; writes go to the backend (the in-memory data
// server, or this browser's localStorage as a fallback) with an optimistic revision check, so two tabs, browsers or
// devices working on the same meeting never overwrite each other. See backends.ts for where the data physically lives.
import type { DbState } from '../domain/types';
import { buildSeed, DB_VERSION } from './seed';
import { ApiError } from './errors';
import { createBrowserBackend, createServerBackend } from './backends';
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
    const stopBackend = backend!.watch(() => { void refresh(); });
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

/**
 * Connects to the data server if there is one (the dev and preview servers host it), otherwise falls back to this
 * browser's storage. Call once before rendering; it never rejects.
 */
export function initDb(): Promise<Backend['kind']> {
    initializing ??= (async () => {
        try {
            const server = createServerBackend();
            const snap = await server.load();
            backend = server;
            cache = await seeded(snap);
            watch();
        } catch {
            backend = null;
            cache = null;
            bootBrowser();
        }
        return backend!.kind;
    })();
    return initializing;
}

/** Where the data lives right now: "server" (shared in-memory data server) or "browser" (this browser's localStorage). */
export const getDbMode = (): Backend['kind'] => backend?.kind ?? 'browser';

export const getDb = (): DbState => current().state;

/** Picks up changes made elsewhere. Also recovers if the data server was restarted and lost its data. */
function refresh(): Promise<void> {
    return serial(async () => {
        if (!backend) return;
        try {
            const snap = await backend.load();
            if (cache && snap.rev === cache.rev && isValid(snap.state)) return;
            cache = await seeded(snap);
            notify();
        } catch { /* backend unreachable: keep what we have, the next change check tries again */ }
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
