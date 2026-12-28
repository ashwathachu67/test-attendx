import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { clearSession } from '../api/session';
import type { Person } from '../domain/types';
import { useLiveQuery } from './useLiveQuery';
import { ErrorState, SectionSpinner } from '../ui/States';
import { ErrorIcon } from '../icons';

interface CurrentUserValue {
    user: Person;
    people: Person[];
    /** Ends this tab's session and goes to the sign-in page. */
    signOut: () => void;
}

const Ctx = createContext<CurrentUserValue | null>(null);

/**
 * Everything inside needs a signed-in user. Without a valid session (never signed in, signed out, or the account was
 * removed or suspended while the tab was open) it sends you to the sign-in page and brings you back to where you were.
 */
export function CurrentUserProvider({ children }: { children: React.ReactNode }) {
    const location = useLocation();
    const navigate = useNavigate();
    const me = useLiveQuery(() => api.me(), []);
    const people = useLiveQuery(() => api.listPeople(), []);
    const leaving = useRef(false);

    const signOut = useCallback(() => {
        leaving.current = true; // signing out on purpose: the next person should not be sent back to this page
        api.signOut();
        navigate('/auth/sign-in', { replace: true });
    }, [navigate]);

    const signedOut = me.error?.code === 'UNAUTHENTICATED' || people.error?.code === 'UNAUTHENTICATED';
    useEffect(() => { if (signedOut) clearSession(); }, [signedOut]);

    const value = useMemo(() => (me.data && people.data ? { user: me.data, people: people.data, signOut } : null), [me.data, people.data, signOut]);

    // Checked before `value`: a refresh that finds the session gone keeps the old data around, but it must not be shown.
    if (signedOut) {
        return <Navigate to="/auth/sign-in" replace state={ leaving.current ? undefined : { from: `${location.pathname}${location.search}` } } />;
    }
    if (!value) {
        if (me.error || people.error) {
            const err = me.error ?? people.error!;
            return <ErrorState icon={ ErrorIcon } title="The app could not start" description={ err.message } reference={ err.reference } onRetry={ () => { me.reload(); people.reload(); } } />;
        }
        return <SectionSpinner label="Loading..." />;
    }
    return <Ctx.Provider value={ value }>{children}</Ctx.Provider>;
}

export function useCurrentUser(): CurrentUserValue {
    const v = useContext(Ctx);
    if (!v) throw new Error('useCurrentUser must be used inside CurrentUserProvider');
    return v;
}
