import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState } from '../../ui/States';
import { QueryView } from '../../ui/QueryView';
import type { Query } from '../../state/useLiveQuery';
import { CalendarIcon, ErrorIcon } from '../../icons';

interface HostPageProps<T> {
    query: Query<T>;
    meetingId: number;
    /** Shown when the signed-in user is not allowed to use this screen. */
    deniedText: string;
    skeleton: React.ReactNode;
    children: (data: T) => React.ReactNode;
}

/** Page frame for host-only screens: handles loading, retry, not-found and access-denied in one place. */
export function HostPage<T>({ query, meetingId, deniedText, skeleton, children }: HostPageProps<T>) {
    const navigate = useNavigate();
    if (query.error && !query.data && query.error.code === 'FORBIDDEN') {
        return (
            <AppShell>
                <PageHeader title="Access denied" backTo={ { label: 'Meeting details', path: `/meetings/${meetingId}` } } />
                <EmptyState icon={ ErrorIcon } title="Access denied" description={ deniedText } actionLabel="Back to meeting" onAction={ () => navigate(`/meetings/${meetingId}`) } />
            </AppShell>
        );
    }
    return (
        <AppShell>
            <QueryView
                query={ query }
                skeleton={ skeleton }
                errorTitle="We couldn't load this meeting"
                missing={ { title: 'Meeting not found', description: 'This meeting may have been deleted, or you may not have access to it.', actionLabel: 'Back to meetings', onAction: () => navigate('/meetings') } }
            >
                {children}
            </QueryView>
        </AppShell>
    );
}

export function NotApplicable({ meetingId, title, description }: { meetingId: number; title: string; description: string }) {
    const navigate = useNavigate();
    return <EmptyState icon={ CalendarIcon } title={ title } description={ description } actionLabel="Back to meeting" onAction={ () => navigate(`/meetings/${meetingId}`) } />;
}

/** Copies text to the clipboard; falls back to a hidden textarea where the Clipboard API is unavailable (plain http). */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch { /* ignore */ }
        area.remove();
        return ok;
    }
}

export const fileSlug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'meeting';
