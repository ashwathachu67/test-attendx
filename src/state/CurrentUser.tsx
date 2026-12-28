import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { api } from '../api/client';
import { setSessionUserId } from '../api/session';
import type { Person } from '../domain/types';
import { useLiveQuery } from './useLiveQuery';
import { ErrorState, SectionSpinner } from '../ui/States';
import { ErrorIcon } from '../icons';

interface CurrentUserValue {
    user: Person;
    people: Person[];
    /** Switch who the app acts as. Replaced by sign-in once authentication exists. */
    switchUser: (id: number) => void;
}

const Ctx = createContext<CurrentUserValue | null>(null);

export function CurrentUserProvider({ children }: { children: React.ReactNode }) {
    const me = useLiveQuery(() => api.me(), []);
    const people = useLiveQuery(() => api.listPeople(), []);
    const switchUser = useCallback((id: number) => setSessionUserId(id), []);
    const value = useMemo(() => (me.data && people.data ? { user: me.data, people: people.data, switchUser } : null), [me.data, people.data, switchUser]);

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
