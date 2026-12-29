import React, { useCallback, useEffect, useRef, useState } from 'react';
import { initDb } from '../api/db';
import { errorMessage } from '../api/errors';
import { ErrorIcon } from '../icons';
import { ErrorState, SectionSpinner } from './States';

const AUTO_RETRY_MS = 5000;

/**
 * Connects to the data store before showing the app, so every screen can read the data synchronously. If the data server
 * exists but cannot be reached it says so and keeps trying, instead of quietly starting with a private copy of the data
 * that no other device would share.
 */
export function Boot({ children }: { children: React.ReactNode }) {
    const [state, setState] = useState<{ status: 'connecting' } | { status: 'ready' } | { status: 'failed'; message: string }>({ status: 'connecting' });
    const alive = useRef(true);

    const connect = useCallback(() => {
        setState({ status: 'connecting' });
        initDb().then(
            () => { if (alive.current) setState({ status: 'ready' }); },
            (e) => { if (alive.current) setState({ status: 'failed', message: errorMessage(e) }); },
        );
    }, []);

    useEffect(() => {
        alive.current = true;
        connect();
        return () => { alive.current = false; };
    }, [connect]);

    // While it is failing, try again by itself so a server that was just starting up is picked up without a click.
    useEffect(() => {
        if (state.status !== 'failed') return undefined;
        const timer = setTimeout(connect, AUTO_RETRY_MS);
        return () => clearTimeout(timer);
    }, [state, connect]);

    if (state.status === 'ready') return <>{children}</>;
    if (state.status === 'failed') {
        return (
            <div className="boot">
                <ErrorState icon={ ErrorIcon } title="Can't reach the data server" description={ `${state.message.replace(/[.\s]*$/, '')}. Trying again every few seconds.` } onRetry={ connect } />
            </div>
        );
    }
    return <div className="boot"><SectionSpinner label="Connecting..." /></div>;
}
