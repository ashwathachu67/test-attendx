// Durable storage for the data server: one SQLite file, so the data survives restarts of the dev, preview or any other
// server process. Uses Node's built-in `node:sqlite` (Node 22.13+), so there is nothing native to install.
//
// The app stores its whole database as one JSON snapshot with a revision number (see dataServer.ts). That maps onto one
// row. A write is a single SQL statement, so a crash can never leave a half-written snapshot, and the revision check is
// done by the database (`WHERE rev = ?`), so it holds even if two server processes share the file.
//
//   snapshot         the current { rev, state }                      (always one row)
//   snapshot_backup  the last few snapshots that were overwritten on purpose (reset demo data, a newer data format)
import process from 'node:process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Snapshot, SnapshotStore, State } from './dataServer';

const BACKUPS_KEPT = 5;

export interface SqliteStore extends SnapshotStore {
    readonly file: string;
    /** The snapshots that were replaced on purpose, oldest first. */
    backups(): { rev: number; savedAt: string; state: State }[];
    close(): void;
}

/**
 * Loaded at run time rather than imported: `node:sqlite` only exists with the `node:` prefix, which the bundlers that run
 * this file (Vite's config loader, Vitest) strip, and then cannot find it. On a Node without it this throws a clear error.
 */
function loadSqlite(): typeof import('node:sqlite') {
    const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite') | undefined;
    if (!sqlite) throw new Error('This Node.js has no built-in SQLite. Use Node 22.13 or newer, or set ATTENDX_DB=:memory: to run without saving to disk.');
    return sqlite;
}

export function sqliteStore(file: string): SqliteStore {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    const { DatabaseSync } = loadSqlite();
    const db = new DatabaseSync(file);
    // WAL lets a reader (the debug viewer, sqlite3) look while the server writes; busy_timeout waits instead of failing
    // if another process holds the write lock for a moment.
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 3000');
    db.exec(`
        CREATE TABLE IF NOT EXISTS snapshot (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            rev INTEGER NOT NULL,
            state TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS snapshot_backup (
            rev INTEGER PRIMARY KEY,
            saved_at TEXT NOT NULL,
            state TEXT NOT NULL
        );
    `);

    const selectAll = db.prepare('SELECT rev, state FROM snapshot WHERE id = 1');
    const selectRev = db.prepare('SELECT rev FROM snapshot WHERE id = 1');
    const insertFirst = db.prepare('INSERT OR IGNORE INTO snapshot (id, rev, state, updated_at) VALUES (1, 1, ?, ?)');
    const updateIfCurrent = db.prepare('UPDATE snapshot SET rev = rev + 1, state = ?, updated_at = ? WHERE id = 1 AND rev = ?');
    const upsert = db.prepare('INSERT INTO snapshot (id, rev, state, updated_at) VALUES (1, 1, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = rev + 1, state = excluded.state, updated_at = excluded.updated_at RETURNING rev');
    const backUp = db.prepare('INSERT OR REPLACE INTO snapshot_backup (rev, saved_at, state) SELECT rev, updated_at, state FROM snapshot WHERE id = 1');
    const selectBackups = db.prepare('SELECT rev, saved_at, state FROM snapshot_backup ORDER BY rev');
    const pruneBackups = db.prepare(`DELETE FROM snapshot_backup WHERE rev NOT IN (SELECT rev FROM snapshot_backup ORDER BY rev DESC LIMIT ${BACKUPS_KEPT})`);

    const revision = (): number => Number(selectRev.get()?.rev ?? 0);

    // Parsing the snapshot is the expensive part of a read, so keep the last one while its revision is unchanged.
    let cached: Snapshot | null = null;

    const transaction = <T>(work: () => T): T => {
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = work();
            db.exec('COMMIT');
            return result;
        } catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
    };

    return {
        description: file === ':memory:' ? 'SQLite in memory (lost when the server stops)' : `SQLite file ${file}`,
        persistent: file !== ':memory:',
        file,

        read() {
            const rev = revision();
            if (cached && cached.rev === rev) return cached;
            const row = selectAll.get();
            cached = row ? { rev: Number(row.rev), state: JSON.parse(String(row.state)) as State } : { rev: 0, state: null };
            return cached;
        },

        readRev: revision,

        backups: () => (selectBackups.all() as { rev: number; saved_at: string; state: string }[]).map((b) => ({ rev: Number(b.rev), savedAt: b.saved_at, state: JSON.parse(b.state) as State })),

        write(baseRev, state, force) {
            const json = JSON.stringify(state);
            const now = new Date().toISOString();
            const rev = transaction((): number | null => {
                if (force) {
                    backUp.run(); // keeps what is about to be replaced, if there is anything
                    pruneBackups.run();
                    return Number(upsert.get(json, now)?.rev);
                }
                if (baseRev === 0) return Number(insertFirst.run(json, now).changes) === 1 ? 1 : null;
                return Number(updateIfCurrent.run(json, now, baseRev).changes) === 1 ? baseRev + 1 : null;
            });
            cached = rev === null ? cached : null;
            return rev;
        },

        close() {
            db.close();
        },
    };
}
