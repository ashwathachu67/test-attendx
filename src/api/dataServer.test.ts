import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDataServer } from '../../server/dataServer';
import type { Req, Res, SnapshotStore } from '../../server/dataServer';
import { sqliteStore } from '../../server/sqliteStore';
import { createServerBackend } from './backends';
import { DEMO_PASSWORD } from './demoCredentials';
import { addDays, todayStr } from '../domain/time';
import type { DbState } from '../domain/types';

// Runs the real data-server handler behind a fake `fetch`, so the client code talks to it exactly as it does in the browser.
function startServer(store?: SnapshotStore) {
    const handler = createDataServer(store);
    const fetchShim = (input: string, init: RequestInit = {}): Promise<Response> =>
        new Promise((resolve) => {
            const body = typeof init.body === 'string' ? init.body : undefined;
            const callbacks: Record<string, (arg?: string) => void> = {};
            const req = {
                url: input,
                method: init.method ?? 'GET',
                setEncoding: () => undefined,
                on(event: string, cb: (arg?: string) => void) {
                    callbacks[event] = cb;
                    if (event === 'end') queueMicrotask(() => { if (body !== undefined) callbacks.data?.(body); callbacks.end?.(); });
                },
            } as unknown as Req;
            const headers: Record<string, string> = {};
            const res: Res = {
                statusCode: 200,
                setHeader: (name, value) => { headers[name] = value; },
                end: (text) => resolve(new Response(text ?? '', { status: res.statusCode, headers })),
            };
            // Not one of the data routes: a real dev server would answer with the app's index.html.
            void handler(req, res, () => resolve(new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
        });
    return fetchShim;
}

const json = async (fetchShim: ReturnType<typeof startServer>, path: string) => (await fetchShim(path)).json();

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('setInterval', () => 0); // no background polling in tests
    vi.stubGlobal('BroadcastChannel', undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('data server protocol', () => {
    it('stores snapshots with a revision and rejects stale writes unless forced', async () => {
        vi.stubGlobal('fetch', startServer());
        const backend = createServerBackend();
        const state = { version: 1, meetings: [] } as unknown as DbState;

        expect(await backend.load()).toEqual({ rev: 0, state: null });
        expect(await backend.save(0, state)).toEqual({ ok: true, rev: 1 });
        expect(await backend.save(0, state)).toMatchObject({ ok: false, latest: { rev: 1 } });
        expect(await backend.save(0, state, true)).toEqual({ ok: true, rev: 2 });
    });

    it('treats a host that answers with HTML instead of JSON as having no data server', async () => {
        // What a static host does for /api/db: it serves the app's index.html.
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } })));
        await expect(createServerBackend().load()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
        const { initDb } = await import('./db');
        expect(await initDb()).toBe('browser');
    });

    it('exposes the stored data for inspection', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const { initDb } = await import('./db');
        expect(await initDb()).toBe('server');

        const overview = await json(server, '/debug/db');
        expect(overview.counts.people).toBe(10);
        expect(overview.counts.rooms).toBe(16);
        expect(overview.storage).toMatch(/memory/);
        expect(overview.state.meetings.some((m: { id: number }) => m.id === 101)).toBe(true);
        expect((await json(server, '/debug/db/rooms')).length).toBe(16);

        const unknown = await server('/debug/db/nope');
        expect(unknown.status).toBe(404);
        expect((await unknown.json()).tables).toContain('meetings');
    });
});

describe('database on top of the data server', () => {
    it('seeds an empty server once and lets a second client join the same data', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const a = await import('./db');
        await a.initDb();
        const revAfterSeed = (await json(server, '/api/db')).rev;

        vi.resetModules();
        const b = await import('./db');
        expect(await b.initDb()).toBe('server');
        expect((await json(server, '/api/db')).rev).toBe(revAfterSeed); // joining did not reseed
        expect(b.getDb().people.length).toBe(10);
    });

    it('keeps both changes when two clients write at the same time', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const a = await import('./db');
        await a.initDb();
        vi.resetModules();
        const b = await import('./db');
        await b.initDb();

        await a.transact((db) => { db.people[0].name = 'Written by A'; });

        // b has not seen a's write, so its first save is refused and its change is applied again on top of a's.
        let runs = 0;
        await b.transact((db) => { runs += 1; db.people[1].name = 'Written by B'; });
        expect(runs).toBe(2);

        const people = await json(server, '/debug/db/people');
        expect(people[0].name).toBe('Written by A');
        expect(people[1].name).toBe('Written by B');
        expect(b.getDb().people[0].name).toBe('Written by A');
    });

    it('saves nothing when the change throws', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const { initDb, transact } = await import('./db');
        await initDb();
        const before = (await json(server, '/api/db')).rev;

        await expect(transact((db) => { db.people[0].name = 'Never saved'; throw new Error('rejected'); })).rejects.toThrow('rejected');
        expect((await json(server, '/api/db')).rev).toBe(before);
        expect((await json(server, '/debug/db/people'))[0].name).not.toBe('Never saved');
    });

    it('recreates the demo data when a non-persistent server was restarted and lost everything', async () => {
        vi.stubGlobal('fetch', startServer());
        const { initDb, transact, getDb } = await import('./db');
        await initDb();

        const restarted = startServer(); // empty again
        vi.stubGlobal('fetch', restarted);
        await transact((db) => { db.people[0].name = 'After restart'; });

        expect((await json(restarted, '/debug/db/people'))[0].name).toBe('After restart');
        expect(getDb().people.length).toBe(10);
    });

    it('falls back to this browser only when the host has no data server at all', async () => {
        // A static host: /api/db is a 404 page.
        vi.stubGlobal('fetch', () => Promise.resolve(new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/html' } })));
        const { initDb, getDb, getDbMode } = await import('./db');
        expect(await initDb()).toBe('browser');
        expect(getDbMode()).toBe('browser');
        expect(getDb().people.length).toBe(10);
    });

    it('does not quietly switch to private browser data when the data server cannot be reached', async () => {
        vi.useFakeTimers();
        try {
            vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network down')));
            const { initDb, getDbMode } = await import('./db');
            const attempt = expect(initDb()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
            await vi.advanceTimersByTimeAsync(10_000); // through the retries
            await attempt;
            expect(getDbMode()).toBe('browser'); // nothing connected: the app must not carry on with a private copy

            // Once the server is back, asking again connects to it.
            vi.stubGlobal('fetch', startServer());
            expect(await initDb()).toBe('server');
        } finally {
            vi.useRealTimers();
        }
    });

    it('treats a data server that answers with an error as unreachable, and says what it said', async () => {
        vi.useFakeTimers();
        try {
            vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ error: 'The data store could not be opened: boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } })));
            const { initDb } = await import('./db');
            const attempt = expect(initDb()).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('boom') });
            await vi.advanceTimersByTimeAsync(10_000);
            await attempt;
        } finally {
            vi.useRealTimers();
        }
    });

    it('notices when the data server goes away and comes back', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const { initDb, syncDb, isServerReachable, subscribeConnection, getDb } = await import('./db');
        await initDb();
        expect(isServerReachable()).toBe(true);
        const seen: boolean[] = [];
        subscribeConnection(() => seen.push(isServerReachable()));

        vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network down')));
        await syncDb();
        expect(isServerReachable()).toBe(false);
        expect(getDb().people.length).toBe(10); // still showing the last data it had

        vi.stubGlobal('fetch', server);
        await syncDb();
        expect(isServerReachable()).toBe(true);
        expect(seen).toEqual([false, true]);
    });

    it('does not print password hashes in the debug viewer, while the app still reads them from the real endpoint', async () => {
        const server = startServer();
        vi.stubGlobal('fetch', server);
        const { initDb } = await import('./db');
        await initDb();

        const overview = await json(server, '/debug/db');
        expect(overview.counts.credentials).toBeGreaterThan(5);
        expect(JSON.stringify(overview)).not.toMatch(/[0-9a-f]{64}/);
        expect((await json(server, '/debug/db/credentials'))[0]).toMatchObject({ username: expect.any(String), salt: '(hidden)', hash: '(hidden)' });
        expect((await json(server, '/api/db')).state.credentials[0].hash).toMatch(/^[0-9a-f]{64}$/);
    });
});

describe('signing in as someone else sees the latest changes', () => {
    // Two tabs of the app: separate copies of the code, each holding its own copy of the data. Background polling is
    // switched off for every test in this file, so only signing in (or coming back to the tab) can bring a tab up to date.
    const openTab = async () => {
        vi.resetModules();
        const db = await import('./db');
        await db.initDb();
        const { api } = await import('./client');
        const { setDevSettings } = await import('./devSettings');
        setDevSettings({ latency: 0, failRequests: false });
        return { db, api };
    };
    const newMeeting = (title: string) => ({
        title, date: addDays(todayStr(), 2), start: '14:00', end: '15:00', roomId: null, link: 'https://teams.test/j', participantIds: [3],
        agenda: '', reminder: true, attendanceMethod: 'None' as const, windowMinutes: 15, requireLocation: false, buildingRadius: 100,
    });

    it('shows a tab everything that changed while it sat idle, the moment someone signs in', async () => {
        vi.stubGlobal('fetch', startServer());
        const anna = await openTab();
        const marcus = await openTab(); // opened before the meeting exists

        await anna.api.signIn('amirta.varshini', DEMO_PASSWORD);
        const made = await anna.api.saveMeeting(newMeeting('Brand new'), { draft: false });
        expect(marcus.db.getDb().meetings.some((m) => m.id === made.id)).toBe(false); // that tab has not heard about it

        await marcus.api.signIn('elzin', DEMO_PASSWORD);
        expect((await marcus.api.listMeetings()).some((m) => m.id === made.id && m.title === 'Brand new')).toBe(true);
    });

    it('does not let a stale tab sign in someone whose account was removed meanwhile', async () => {
        vi.stubGlobal('fetch', startServer());
        const admin = await openTab();
        const stale = await openTab(); // still believes Lohieth exists
        await admin.api.signIn('ashwath', DEMO_PASSWORD);
        await admin.api.removePeople([6]); // Lohieth hosts nothing, so they can be removed

        expect((await stale.api.signIn('lohieth', DEMO_PASSWORD).catch((e) => e)).code).toBe('UNAUTHENTICATED');
    });

    it('catches up by itself when a tab that sat in the background is looked at again', async () => {
        vi.stubGlobal('fetch', startServer());
        const anna = await openTab();
        const marcus = await openTab();
        await anna.api.signIn('amirta.varshini', DEMO_PASSWORD);
        await marcus.api.signIn('elzin', DEMO_PASSWORD);
        const made = await anna.api.saveMeeting(newMeeting('While you were away'), { draft: false });
        expect(marcus.db.getDb().meetings.some((m) => m.id === made.id)).toBe(false);

        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(marcus.db.getDb().meetings.some((m) => m.id === made.id)).toBe(true));
    });
});

describe('a data server that keeps its data in a file', () => {
    let dir = '';
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'attendx-server-')); });
    afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

    it('still has the meeting after the server is restarted, and a second device sees it', async () => {
        const file = join(dir, 'attendx.db');

        // Laptop: the server starts empty, the first client seeds it, the host signs in and publishes a meeting.
        const before = sqliteStore(file);
        vi.stubGlobal('fetch', startServer(before));
        const laptop = await import('./db');
        await laptop.initDb();
        const { api } = await import('./client');
        const { setDevSettings } = await import('./devSettings');
        setDevSettings({ latency: 0, failRequests: false });
        await api.signIn('amirta.varshini', DEMO_PASSWORD);
        const made = await api.saveMeeting({
            title: 'Survives a restart', date: addDays(todayStr(), 3), start: '11:00', end: '12:00', roomId: null, link: 'https://teams.test/j', participantIds: [3],
            agenda: '', reminder: true, attendanceMethod: 'None' as const, windowMinutes: 15, requireLocation: false, buildingRadius: 100,
        }, { draft: false });
        const revBefore = before.readRev();
        before.close();

        // The server process is restarted: a new store on the same file, a new handler, nothing in memory.
        vi.resetModules();
        const after = sqliteStore(file);
        const restarted = startServer(after);
        vi.stubGlobal('fetch', restarted);
        expect(after.readRev()).toBe(revBefore);

        // Phone: a different client that has never seen this data signs in as the invited person.
        const phone = await import('./db');
        expect(await phone.initDb()).toBe('server');
        expect(after.readRev()).toBe(revBefore); // joining did not reseed over the saved data
        const phoneApi = (await import('./client')).api;
        (await import('./devSettings')).setDevSettings({ latency: 0, failRequests: false });
        await phoneApi.signIn('elzin', DEMO_PASSWORD);
        const list = await phoneApi.listMeetings();
        expect(list.some((m) => m.id === made.id && m.title === 'Survives a restart')).toBe(true);
        after.close();
    });
});
