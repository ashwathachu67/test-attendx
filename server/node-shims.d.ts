// The few Node APIs the data server uses, declared by hand so type-checking does not need @types/node (which would also
// change the types of timers and other globals the browser code relies on).
declare module 'node:sqlite' {
    export interface RunResult { changes: number | bigint; lastInsertRowid: number | bigint }
    export class StatementSync {
        run(...params: unknown[]): RunResult;
        get(...params: unknown[]): Record<string, unknown> | undefined;
        all(...params: unknown[]): Record<string, unknown>[];
    }
    export class DatabaseSync {
        constructor(path: string);
        exec(sql: string): void;
        prepare(sql: string): StatementSync;
        close(): void;
    }
}

declare module 'node:fs' {
    export function mkdirSync(path: string, options?: { recursive?: boolean }): string | undefined;
    export function mkdtempSync(prefix: string): string;
    export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
    export function existsSync(path: string): boolean;
}

declare module 'node:os' {
    export function tmpdir(): string;
}

declare module 'node:path' {
    export function dirname(path: string): string;
    export function resolve(...parts: string[]): string;
    export function join(...parts: string[]): string;
}

declare module 'node:process' {
    const process: { env: Record<string, string | undefined>; cwd(): string; getBuiltinModule(id: string): unknown };
    export default process;
}
