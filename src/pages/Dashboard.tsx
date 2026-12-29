import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, LinkButton, Panel, Text } from '@epam/uui';
import { AppShell } from '../ui/AppShell';
import { PageHeader } from '../ui/PageHeader';
import { EmptyState, SkeletonCard } from '../ui/States';
import { QueryView } from '../ui/QueryView';
import { MeetingRow } from '../ui/MeetingRow';
import { useCurrentUser } from '../state/CurrentUser';
import { useNow } from '../state/useNow';
import { useMeetingsData } from './meetings/useMeetingsData';
import type { MeetingsData } from './meetings/useMeetingsData';
import { bucketOf, compareByStart, meetingFlags } from '../domain/meetingFlow';
import { canCreateMeeting, isAdmin } from '../domain/permissions';
import { formatDateLong, greeting, todayStr } from '../domain/time';
import type { Meeting, Person } from '../domain/types';
import { AddIcon, CalendarIcon } from '../icons';
import './meetings/meetings.css';

function Metric({ label, value, hint, hintTone }: { label: string; value: number; hint: string; hintTone?: 'info' | 'secondary' }) {
    return (
        <Panel background="surface-main" shadow cx="card">
            <div className="card__body metric-tile">
                <Text size="none" fontSize="14" lineHeight="18" color="secondary">{label}</Text>
                <Text size="none" fontSize="30" lineHeight="36" fontWeight="600">{value}</Text>
                <Text size="none" fontSize="12" lineHeight="18" color={ hintTone ?? 'secondary' }>{hint}</Text>
            </div>
        </Panel>
    );
}

interface SectionProps {
    title: string;
    meetings: Meeting[];
    data: MeetingsData;
    user: Person;
    now: Date;
    showHost?: boolean;
    viewAll?: boolean;
}

function Section({ title, meetings, data, user, now, showHost, viewAll }: SectionProps) {
    const navigate = useNavigate();
    if (!meetings.length) return null;
    return (
        <section className="mt-18" aria-label={ title }>
            <Panel background="surface-main" shadow cx="card">
                <div className="card__head">
                    <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>{title}</Text>
                    {viewAll && <LinkButton caption="View all" onClick={ () => navigate('/meetings') } />}
                </div>
                <ul className="rows">
                    {meetings.map((m) => (
                        <MeetingRow
                            key={ m.id }
                            meeting={ m }
                            room={ data.roomOf(m) }
                            host={ data.personOf(m.host) }
                            participants={ data.participantsOf(m) }
                            flags={ meetingFlags(m, user, now) }
                            now={ now }
                            userId={ user.id }
                            showHost={ showHost }
                        />
                    ))}
                </ul>
            </Panel>
        </section>
    );
}

function DashboardSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label="Loading dashboard">
            <div className="grid grid--3">
                <SkeletonCard lines={ 1 } />
                <SkeletonCard lines={ 1 } />
                <SkeletonCard lines={ 1 } />
            </div>
            <div className="mt-18"><SkeletonCard lines={ 8 } /></div>
        </div>
    );
}

function DashboardContent({ data, user, now }: { data: MeetingsData; user: Person; now: Date }) {
    const navigate = useNavigate();
    const admin = isAdmin(user);
    const canCreate = canCreateMeeting(user);

    const view = useMemo(() => {
        const today = todayStr(now);
        const sorted = [...data.meetings].sort(compareByStart);
        const todays = sorted.filter((m) => m.date === today && m.status !== 'Cancelled' && m.status !== 'Draft');
        const happening = sorted.filter((m) => m.status === 'In progress');
        const upcoming = sorted.filter((m) => bucketOf(m, now) === 'upcoming' && m.status !== 'In progress');
        const hosted = upcoming.filter((m) => m.host === user.id);
        const invited = upcoming.filter((m) => m.host !== user.id && m.participantIds.includes(user.id));
        const toReview = sorted.filter((m) => meetingFlags(m, user, now).needsReview);
        const organized = sorted.filter((m) => m.host === user.id && bucketOf(m, now) === 'upcoming');
        return { todays, happening, hosted, invited, toReview, organized, upcomingCount: upcoming.length, all: upcoming.slice(0, 8) };
    }, [data.meetings, user, now]);

    const nothing = !view.happening.length && !view.hosted.length && !view.invited.length && !view.toReview.length && (!admin || !view.all.length);
    const inProgress = view.todays.filter((m) => m.status === 'In progress').length;

    return (
        <>
            <div className="grid grid--3 grid--metrics">
                <Metric label="Today's meetings" value={ view.todays.length } hint={ inProgress > 0 ? `${inProgress} in progress` : view.todays.length > 0 ? 'None started yet' : 'Nothing today' } hintTone={ inProgress > 0 ? 'info' : 'secondary' } />
                <Metric label={ admin ? 'Upcoming meetings' : 'Organized by me' } value={ admin ? view.upcomingCount : view.organized.length } hint={ admin ? 'Across the company' : 'Upcoming' } />
                <Metric label="Attendance reviews" value={ view.toReview.length } hint={ view.toReview.length > 0 ? 'Action needed' : 'All complete' } hintTone={ view.toReview.length > 0 ? 'info' : 'secondary' } />
            </div>

            {nothing ? (
                <div className="mt-18">
                    <Panel background="surface-main" shadow cx="card">
                        <EmptyState
                            icon={ CalendarIcon }
                            title="No meetings scheduled"
                            description={ canCreate ? 'You have no upcoming meetings. Create one to get started, or check the full list for past meetings.' : 'There are no upcoming meetings right now.' }
                            actionLabel={ canCreate ? 'Create meeting' : undefined }
                            onAction={ canCreate ? () => navigate('/meetings/new') : undefined }
                            secondaryLabel="View all meetings"
                            onSecondary={ () => navigate('/meetings') }
                        />
                    </Panel>
                </div>
            ) : (
                <>
                    <Section title="Happening now" meetings={ view.happening } data={ data } user={ user } now={ now } showHost />
                    <Section title="Attendance to review" meetings={ view.toReview } data={ data } user={ user } now={ now } />
                    {canCreate && <Section title="My meetings" meetings={ view.hosted } data={ data } user={ user } now={ now } viewAll />}
                    {canCreate && <Section title="Meetings scheduled for me" meetings={ view.invited } data={ data } user={ user } now={ now } viewAll />}
                    {admin && <Section title="All meetings" meetings={ view.all } data={ data } user={ user } now={ now } showHost viewAll />}
                </>
            )}
        </>
    );
}

export function Dashboard() {
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const now = useNow(30_000);
    const query = useMeetingsData();

    return (
        <AppShell>
            <PageHeader
                title={ `${greeting(now)}, ${user.name.split(' ')[0]}` }
                subtitle={ formatDateLong(todayStr(now)) }
                actions={ canCreateMeeting(user) ? <Button caption="New meeting" color="primary" icon={ AddIcon } onClick={ () => navigate('/meetings/new') } /> : undefined }
            />
            <QueryView query={ query } skeleton={ <DashboardSkeleton /> } errorTitle="Unable to load dashboard" errorDescription="We couldn't retrieve your meetings. Your data is unchanged.">
                {(data) => <DashboardContent data={ data } user={ user } now={ now } />}
            </QueryView>
        </AppShell>
    );
}
