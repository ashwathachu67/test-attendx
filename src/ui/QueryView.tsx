import React from 'react';
import { EmptyState, ErrorState } from './States';
import { ErrorIcon, LocationIcon } from '../icons';
import type { Query } from '../state/useLiveQuery';

interface QueryViewProps<T> {
    query: Query<T>;
    /** Shown while the first load is in flight. */
    skeleton: React.ReactNode;
    /** Shown for NOT_FOUND / FORBIDDEN errors instead of the generic retry state. */
    missing?: { title: string; description: string; actionLabel?: string; onAction?: () => void };
    errorTitle?: string;
    errorDescription?: string;
    children: (data: T) => React.ReactNode;
}

/** Standard loading / error / not-found handling for a query, so pages only describe the happy path. */
export function QueryView<T>({ query, skeleton, missing, errorTitle, errorDescription, children }: QueryViewProps<T>) {
    if (query.error && !query.data) {
        const code = query.error.code;
        if (missing && (code === 'NOT_FOUND' || code === 'FORBIDDEN')) {
            return <EmptyState icon={ LocationIcon } title={ missing.title } description={ missing.description } actionLabel={ missing.actionLabel } onAction={ missing.onAction } />;
        }
        return <ErrorState icon={ ErrorIcon } title={ errorTitle } description={ errorDescription ?? query.error.message } reference={ query.error.reference } onRetry={ query.reload } />;
    }
    if (query.loading || !query.data) return <>{skeleton}</>;
    return <>{children(query.data)}</>;
}
