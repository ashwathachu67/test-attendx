// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqliteStore } from './sqliteStore';
import type { SqliteStore } from './sqliteStore';

const dirs: string[] = [];
const open: SqliteStore[] = [];
const tempFile = () => {
    const dir = mkdtempSync(join(tmpdir(), 'attendx-store-'));
    dirs.push(dir);
    return join(dir, 'nested', 'attendx.db');
};
const store = (file: string) => {
    const s = sqliteStore(file);
    open.push(s);
    return s;
};
afterEach(() => {
    open.splice(0).forEach((s) => { try { s.close(); } catch { /* already closed */ } });
    dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

describe('sqlite store', () => {
    it('starts empty and creates the database file (and its folder) on first use', () => {
        const file = tempFile();
        const s = store(file);
        expect(existsSync(file)).toBe(true);
        expect(s.persistent).toBe(true);
        expect(s.read()).toEqual({ rev: 0, state: null });
        expect(s.readRev()).toBe(0);
    });

    it('keeps the data after the server is stopped and started again', () => {
        const file = tempFile();
        const first = store(file);
        expect(first.write(0, { meetings: [{ id: 1, title: 'Sprint planning' }] }, false)).toBe(1);
        expect(first.write(1, { meetings: [{ id: 1, title: 'Sprint planning' }, { id: 2, title: 'Retro' }] }, false)).toBe(2);
        first.close();

        const second = store(file); // a restart: a brand new connection to the same file
        expect(second.read()).toEqual({ rev: 2, state: { meetings: [{ id: 1, title: 'Sprint planning' }, { id: 2, title: 'Retro' }] } });
        expect(second.write(2, { meetings: [] }, false)).toBe(3); // and the revision keeps counting
    });

    it('refuses a write that was based on an old revision, and leaves the data alone', () => {
        const s = store(tempFile());
        s.write(0, { v: 'one' }, false);
        s.write(1, { v: 'two' }, false);
        expect(s.write(1, { v: 'stale' }, false)).toBeNull();
        expect(s.write(0, { v: 'stale first write' }, false)).toBeNull(); // somebody already seeded
        expect(s.read()).toEqual({ rev: 2, state: { v: 'two' } });
    });

    it('applies the revision check in the database, so two server processes on one file cannot overwrite each other', () => {
        const file = tempFile();
        const a = store(file);
        const b = store(file);
        a.write(0, { v: 'seed' }, false);
        expect(a.write(1, { v: 'from a' }, false)).toBe(2);
        expect(b.write(1, { v: 'from b' }, false)).toBeNull(); // b still thinks the revision is 1
        expect(b.read()).toEqual({ rev: 2, state: { v: 'from a' } }); // and it sees a's write rather than a cached copy
    });

    it('forced writes replace the data and keep what they replaced as a backup', () => {
        const file = tempFile();
        const s = store(file);
        s.write(0, { v: 'first' }, false);
        expect(s.write(0, { v: 'reset' }, true)).toBe(2);
        expect(s.read()).toEqual({ rev: 2, state: { v: 'reset' } });

        expect(s.backups().map((b) => [b.rev, b.state])).toEqual([[1, { v: 'first' }]]);
    });

    it('keeps only the most recent backups', () => {
        const file = tempFile();
        const s = store(file);
        s.write(0, { n: 0 }, false);
        for (let i = 1; i <= 8; i++) s.write(0, { n: i }, true);
        expect(s.backups().map((b) => b.rev)).toEqual([4, 5, 6, 7, 8]);
    });

    it('works without a file for tests and throwaway runs', () => {
        const s = store(':memory:');
        expect(s.persistent).toBe(false);
        expect(s.write(0, { v: 1 }, false)).toBe(1);
        expect(s.read().state).toEqual({ v: 1 });
    });
});
