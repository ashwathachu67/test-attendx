import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '../api/errors';
import type { ApiError } from '../api/errors';
import { subscribeDb } from '../api/db';
import { subscribeSession } from '../api/session';

export interface Query<T> {
    data: T | undefined;
    error: ApiError | undefined;
    /** First load, or reload after an error: nothing to show yet. */
    loading: boolean;
    /** Re-fetching in the background while stale data is still on screen. */
    refreshing: boolean;
    reload: () => void;
}

const asApiError = (e: unknown): ApiError => (isApiError(e) ? e : (Object.assign(new Error('Something went wrong.'), { code: 'UNAVAILABLE', reference: 'UNK-0000' }) as ApiError));

/**
 * Runs an API read and keeps it fresh: whenever stored data changes (this tab or any other) or the acting user
 * switches, the query re-runs. Stale data stays visible while it refreshes, so live views never flash.
 */
export function useLiveQuery<T>(fetcher: () => Promise<T>, deps: unknown[], opts: { enabled?: boolean } = {}): Query<T> {
    const enabled = opts.enabled ?? true;
    const [state, setState] = useState<{ data?: T; error?: ApiError; loading: boolean; refreshing: boolean }>({ loading: enabled, refreshing: false });
    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;
    const ticket = useRef(0);
    const firstDone = useRef(false);

    const run = useCallback((initial: boolean) => {
        if (!enabled) return;
        const mine = ++ticket.current;
        setState((s) => (initial || !firstDone.current ? { data: initial ? undefined : s.data, error: undefined, loading: true, refreshing: false } : { ...s, refreshing: true }));
        fetcherRef.current().then(
            (data) => {
                if (mine !== ticket.current) return;
                firstDone.current = true;
                setState({ data, error: undefined, loading: false, refreshing: false });
            },
            (e) => {
                if (mine !== ticket.current) return;
                setState((s) => ({ data: firstDone.current ? s.data : undefined, error: asApiError(e), loading: false, refreshing: false }));
            },
        );
    }, [enabled]);

    // New inputs (e.g. another meeting id) start from scratch.
    useEffect(() => {
        firstDone.current = false;
        run(true);
        return () => { ticket.current += 1; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [run, ...deps]);

    // Data changed somewhere: refresh quietly.
    useEffect(() => {
        const refresh = () => run(false);
        const offs = [subscribeDb(refresh), subscribeSession(() => run(true))];
        return () => offs.forEach((off) => off());
    }, [run]);

    const reload = useCallback(() => run(true), [run]);
    return { data: state.data, error: state.error, loading: state.loading, refreshing: state.refreshing, reload };
}
