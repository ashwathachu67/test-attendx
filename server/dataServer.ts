// The data server. It keeps the whole app database as one JSON snapshot with a revision number and answers the few
// routes below; where the snapshot physically lives is up to a SnapshotStore (memory, or a SQLite file that survives
// restarts: see sqliteStore.ts). The application rules still run in the browser; this only stores and serves the data,
// so every browser and device that opens the app sees the same data.
//
//   GET  /api/db         -> { rev, state }            the current snapshot (state is null until a client seeds it)
//   GET  /api/db/rev     -> { rev }                   cheap change check used for polling
//   PUT  /api/db         -> { rev }                   body { baseRev, state, force? }; 409 + latest snapshot when baseRev is stale
//   GET  /debug/db       -> { rev, storage, counts, state }   everything, pretty-printed, for inspecting the data
//   GET  /debug/db/:name -> one table (people, rooms, meetings, qrSessions, scans, records, history, ...)
import type { Plugin } from 'vite';
import process from 'node:process';
import { resolve } from 'node:path';

// Only the parts of the Node request/response this file uses, so type-checking does not depend on @types/node.
export interface Req {
    url?: string;
    method?: string;
    setEncoding(encoding: string): void;
    on(event: 'data', cb: (chunk: string) => void): void;
    on(event: 'end', cb: () => void): void;
    on(event: 'error', cb: (e: unknown) => void): void;
}
export interface Res {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string): void;
}
export type Handler = (req: Req, res: Res, next: () => void) => Promise<void>;

export type State = Record<string, unknown>;
export interface Snapshot { rev: number; state: State | null }

/** Where the snapshot is kept. Every method is synchronous: the stores are in-process (a variable or a SQLite file). */
export interface SnapshotStore {
    /** Human-readable, for the startup message and the debug viewer. */
    readonly description: string;
    /** True when the data survives a restart of the server. */
    readonly persistent: boolean;
    read(): Snapshot;
    readRev(): number;
    /**
     * Stores `state` as revision `baseRev + 1`, but only if `baseRev` is still the current revision (the new revision is
     * returned; `null` means someone else wrote first). `force` replaces whatever is there, keeping it as a backup when the
     * store can.
     */
    write(baseRev: number, state: State, force: boolean): number | null;
}

export function memoryStore(): SnapshotStore {
    let snapshot: Snapshot = { rev: 0, state: null };
    return {
        description: 'memory (lost when the server stops)',
        persistent: false,
        read: () => snapshot,
        readRev: () => snapshot.rev,
        write(baseRev, state, force) {
            if (!force && baseRev !== snapshot.rev) return null;
            snapshot = { rev: snapshot.rev + 1, state };
            return snapshot.rev;
        },
    };
}

const MAX_BODY_CHARS = 10 * 1024 * 1024;

function readBody(req: Req): Promise<string> {
    return new Promise((resolve, reject) => {
        let body = '';
        let tooLarge = false;
        req.setEncoding('utf8');
        req.on('data', (chunk) => {
            if (tooLarge) return;
            body += chunk;
            if (body.length > MAX_BODY_CHARS) {
                tooLarge = true;
                reject(new Error('Request body is too large.'));
            }
        });
        req.on('end', () => resolve(body));
        req.on('error', reject);
    });
}

const isObject = (v: unknown): v is State => typeof v === 'object' && v !== null && !Array.isArray(v);

const pathOf = (url: string | undefined): string => (url ?? '/').split('?')[0].replace(/\/+$/, '') || '/';
const isApiPath = (path: string) => path === '/api/db' || path === '/api/db/rev';
const isDebugPath = (path: string) => path === '/debug/db' || path.startsWith('/debug/db/');
/** True for the routes this server answers; everything else belongs to the app. */
export const isDataRoute = (url: string | undefined): boolean => isApiPath(pathOf(url)) || isDebugPath(pathOf(url));

export function createDataServer(store: SnapshotStore = memoryStore()): Handler {
    const send = (res: Res, status: number, body: unknown, pretty = false) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(body, null, pretty ? 2 : undefined));
    };

    const debug = (res: Res, path: string) => {
        const { rev, state: stored } = store.read();
        const storage = store.description;
        if (!stored) return send(res, 200, { rev, storage, empty: true, note: 'Nothing stored yet. Open the app once so it can create the demo data.' }, true);
        // The viewer is for looking at data, so it does not print password hashes (the app itself still reads them from /api/db).
        const state: State = Array.isArray(stored.credentials)
            ? { ...stored, credentials: (stored.credentials as State[]).map((c) => ({ ...c, salt: '(hidden)', hash: '(hidden)' })) }
            : stored;
        const tables = Object.keys(state).filter((k) => Array.isArray(state[k]));
        if (path === '/debug/db') {
            return send(res, 200, { rev, storage, counts: Object.fromEntries(tables.map((k) => [k, (state[k] as unknown[]).length])), state }, true);
        }
        const name = decodeURIComponent(path.slice('/debug/db/'.length));
        if (!tables.includes(name)) return send(res, 404, { error: `No table named "${name}".`, tables }, true);
        return send(res, 200, state[name], true);
    };

    return async (req, res, next) => {
        const path = pathOf(req.url);
        const method = req.method ?? 'GET';
        const isDebug = isDebugPath(path);
        if (!isApiPath(path) && !isDebug) return next();

        try {
            if (path === '/api/db/rev' && method === 'GET') return send(res, 200, { rev: store.readRev() });
            if (path === '/api/db' && method === 'GET') return send(res, 200, store.read());
            if (isDebug && method === 'GET') return debug(res, path);

            if (path === '/api/db' && method === 'PUT') {
                let body: { baseRev?: unknown; state?: unknown; force?: unknown };
                try {
                    body = JSON.parse(await readBody(req));
                } catch {
                    return send(res, 400, { error: 'The body must be JSON of at most 10 MB.' });
                }
                if (!isObject(body) || !isObject(body.state)) return send(res, 400, { error: 'Expected { baseRev, state } with state an object.' });
                const rev = store.write(typeof body.baseRev === 'number' ? body.baseRev : -1, body.state, body.force === true);
                if (rev === null) return send(res, 409, store.read());
                return send(res, 200, { rev });
            }
            return send(res, 405, { error: 'Method not allowed.' });
        } catch (e) {
            return send(res, 500, { error: e instanceof Error ? e.message : 'Unexpected error.' });
        }
    };
}

/** Where the database file goes unless `ATTENDX_DB` says otherwise. It is gitignored. */
export const DEFAULT_DB_FILE = 'data/attendx.db';

interface Logger { info(message: string): void }

/**
 * Serves the data server from `vite` (dev) and `vite preview`, so no second process is needed. The store is opened once,
 * when the server starts, and closed when it stops. Pass `store` to choose it (tests); by default the data is kept in the
 * SQLite file `data/attendx.db`, or in the file named by the `ATTENDX_DB` environment variable (`:memory:` for no file).
 */
export function dataServerPlugin(options: { store?: () => Promise<SnapshotStore> | SnapshotStore } = {}): Plugin {
    const open = options.store ?? (async () => {
        const { sqliteStore } = await import('./sqliteStore');
        const configured = process.env.ATTENDX_DB;
        return sqliteStore(configured === ':memory:' ? configured : resolve(process.cwd(), configured || DEFAULT_DB_FILE));
    });

    let ready: Promise<{ store: SnapshotStore; handler: Handler }> | null = null;
    const start = (log: Logger, onClose: (cb: () => void) => void) => {
        ready ??= Promise.resolve(open()).then((store) => {
            log.info(`  Data: ${store.description}${store.persistent ? '' : '. Nothing is saved to disk.'}`);
            onClose(() => { (store as { close?: () => void }).close?.(); });
            return { store, handler: createDataServer(store) };
        });
        return ready;
    };

    const attach = (server: { middlewares: { use(fn: (req: unknown, res: unknown, next: () => void) => void): void }; httpServer: { on(event: 'close', cb: () => void): void } | null; config: { logger: Logger } }) => {
        const opened = start(server.config.logger, (cb) => server.httpServer?.on('close', cb));
        opened.catch(() => undefined); // reported to whoever asks for data, below
        server.middlewares.use((req, res, next) => {
            if (!isDataRoute((req as Req).url)) return next(); // the app itself is served either way
            void opened.then(({ handler }) => handler(req as Req, res as Res, next), (e: unknown) => {
                // Opening the database failed (for example Node is too old for node:sqlite): say why instead of hanging.
                const r = res as Res;
                r.statusCode = 500;
                r.setHeader('Content-Type', 'application/json; charset=utf-8');
                r.end(JSON.stringify({ error: `The data store could not be opened: ${e instanceof Error ? e.message : String(e)}` }));
            });
        });
    };

    return {
        name: 'attendx-data-server',
        configureServer(server) { attach(server); },
        configurePreviewServer(server) { attach(server); },
    };
}
