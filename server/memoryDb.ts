// In-memory data server. It stores the whole app database as one JSON snapshot with a revision number, in the memory of
// the process that runs it (the Vite dev or preview server), so the data is shared by every browser that opens the app and
// is gone when that process stops. The application rules still run in the browser; this only stores and serves the data.
//
//   GET  /api/db         -> { rev, state }            the current snapshot (state is null until a client seeds it)
//   GET  /api/db/rev     -> { rev }                   cheap change check used for polling
//   PUT  /api/db         -> { rev }                   body { baseRev, state, force? }; 409 + latest snapshot when baseRev is stale
//   GET  /debug/db       -> { rev, counts, state }    everything, pretty-printed, for inspecting the data
//   GET  /debug/db/:name -> one table (people, rooms, meetings, qrSessions, scans, records, history, ...)
import type { Plugin } from 'vite';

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

type State = Record<string, unknown>;
interface Snapshot { rev: number; state: State | null }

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

export function createMemoryDb(): Handler {
    let snapshot: Snapshot = { rev: 0, state: null };

    const send = (res: Res, status: number, body: unknown, pretty = false) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(body, null, pretty ? 2 : undefined));
    };

    const debug = (res: Res, path: string) => {
        const { rev, state: stored } = snapshot;
        if (!stored) return send(res, 200, { rev, empty: true, note: 'Nothing stored yet. Open the app once so it can create the demo data.' }, true);
        // The viewer is for looking at data, so it does not print password hashes (the app itself still reads them from /api/db).
        const state: State = Array.isArray(stored.credentials)
            ? { ...stored, credentials: (stored.credentials as State[]).map((c) => ({ ...c, salt: '(hidden)', hash: '(hidden)' })) }
            : stored;
        const tables = Object.keys(state).filter((k) => Array.isArray(state[k]));
        if (path === '/debug/db') {
            return send(res, 200, { rev, counts: Object.fromEntries(tables.map((k) => [k, (state[k] as unknown[]).length])), state }, true);
        }
        const name = decodeURIComponent(path.slice('/debug/db/'.length));
        if (!tables.includes(name)) return send(res, 404, { error: `No table named "${name}".`, tables }, true);
        return send(res, 200, state[name], true);
    };

    return async (req, res, next) => {
        const path = (req.url ?? '/').split('?')[0].replace(/\/+$/, '') || '/';
        const method = req.method ?? 'GET';
        const isApi = path === '/api/db' || path === '/api/db/rev';
        const isDebug = path === '/debug/db' || path.startsWith('/debug/db/');
        if (!isApi && !isDebug) return next();

        try {
            if (path === '/api/db/rev' && method === 'GET') return send(res, 200, { rev: snapshot.rev });
            if (path === '/api/db' && method === 'GET') return send(res, 200, snapshot);
            if (isDebug && method === 'GET') return debug(res, path);

            if (path === '/api/db' && method === 'PUT') {
                let body: { baseRev?: unknown; state?: unknown; force?: unknown };
                try {
                    body = JSON.parse(await readBody(req));
                } catch {
                    return send(res, 400, { error: 'The body must be JSON of at most 10 MB.' });
                }
                if (!isObject(body) || !isObject(body.state)) return send(res, 400, { error: 'Expected { baseRev, state } with state an object.' });
                if (body.force !== true && body.baseRev !== snapshot.rev) return send(res, 409, snapshot);
                snapshot = { rev: snapshot.rev + 1, state: body.state };
                return send(res, 200, { rev: snapshot.rev });
            }
            return send(res, 405, { error: 'Method not allowed.' });
        } catch (e) {
            return send(res, 500, { error: e instanceof Error ? e.message : 'Unexpected error.' });
        }
    };
}

/** Serves the in-memory database from `vite` (dev) and `vite preview`, so no second process is needed. */
export function memoryDbPlugin(): Plugin {
    const handler = createMemoryDb();
    const middleware = (req: unknown, res: unknown, next: () => void) => { void handler(req as Req, res as Res, next); };
    return {
        name: 'attendx-memory-db',
        configureServer(server) { server.middlewares.use(middleware); },
        configurePreviewServer(server) { server.middlewares.use(middleware); },
    };
}
