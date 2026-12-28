import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DataColumnProps, DataSourceState, useArrayDataSource } from '@epam/uui-core';
import { Button, DataTable, DropdownMenuBody, DropdownMenuButton, DropdownMenuSplitter, IconButton, MultiSwitch, Panel, Paginator, PickerInput, SearchInput, Tabs, Tag, Text } from '@epam/uui';
import { Dropdown } from '@epam/uui-components';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, SkeletonRows } from '../../ui/States';
import { QueryView } from '../../ui/QueryView';
import { Field } from '../../ui/FormKit';
import { MeetingStatusIndicator } from '../../ui/Bits';
import { CancelMeetingDialog } from '../../ui/CancelMeetingDialog';
import { downloadCsv } from '../../ui/csv';
import { useCurrentUser } from '../../state/CurrentUser';
import { COMPACT_LIST_QUERY, useMediaQuery } from '../../state/useMediaQuery';
import { useNow } from '../../state/useNow';
import { useNotify } from '../../state/useNotify';
import { useMeetingsData } from './useMeetingsData';
import type { MeetingsData } from './useMeetingsData';
import { bucketOf, displayStatus, meetingFlags, startOf } from '../../domain/meetingFlow';
import { canCreateMeeting, isAdmin } from '../../domain/permissions';
import { formatDate, todayStr } from '../../domain/time';
import type { Meeting, MeetingType, Person, Room } from '../../domain/types';
import { AddIcon, CalendarIcon, DeleteIcon, DownloadIcon, EditIcon, FilterIcon, MoreIcon, SearchIcon } from '../../icons';
import './meetings.css';

type Tab = 'upcoming' | 'past' | 'cancelled' | 'drafts';
type RoleFilter = 'all' | 'hosting' | 'invited';
type TableState = DataSourceState<Record<string, any>, number>;

const PAGE_SIZE = 10;
const TABS: { id: Tab; caption: string }[] = [
    { id: 'upcoming', caption: 'Upcoming' },
    { id: 'past', caption: 'Past' },
    { id: 'cancelled', caption: 'Cancelled' },
    { id: 'drafts', caption: 'Drafts' },
];
const TYPES: MeetingType[] = ['In person', 'Online', 'Hybrid'];
const typeItems = TYPES.map((t) => ({ id: t, name: t }));

const emptyCopy: Record<Tab, { title: string; description: string }> = {
    upcoming: { title: 'No upcoming meetings', description: 'Plan a meeting, pick a room and add the people you need. You can save it as a draft at any time.' },
    past: { title: 'No past meetings yet', description: 'Meetings that have finished appear here, together with their attendance.' },
    cancelled: { title: 'No cancelled meetings', description: 'Meetings that were cancelled show up here for reference.' },
    drafts: { title: 'No drafts', description: 'Meetings you save as a draft while creating them appear here until you publish them.' },
};

const isTab = (v: string | null): v is Tab => !!v && TABS.some((t) => t.id === v);

/** Everything a list row needs, resolved once so sorting, searching and rendering agree. */
interface Row {
    meeting: Meeting;
    room: Room | null;
    host: Person | undefined;
    people: Person[];
    status: ReturnType<typeof displayStatus>;
    startMs: number;
}

function Toolbar(props: {
    query: string | undefined;
    onQuery: (q: string | undefined) => void;
    filtersOpen: boolean;
    onToggleFilters: () => void;
    activeCount: number;
}) {
    return (
        <div className="toolbar">
            <div className="toolbar__search">
                <SearchInput value={ props.query } onValueChange={ props.onQuery } placeholder="Search by title, room or person" debounceDelay={ 300 } rawProps={ { 'aria-label': 'Search meetings' } } />
            </div>
            <Button
                caption={ props.activeCount > 0 ? `Filters (${props.activeCount})` : 'Filters' }
                icon={ FilterIcon }
                fill="outline"
                color="secondary"
                onClick={ props.onToggleFilters }
                rawProps={ { 'aria-expanded': props.filtersOpen, 'aria-controls': 'meeting-filters' } }
            />
        </div>
    );
}

const titleOf = (m: Meeting) => m.title || 'Untitled draft';
const typeAndHost = (r: Row, userId: number) => `${r.meeting.type}${r.meeting.host !== userId && r.host ? ` · ${r.host.name}` : ''}`;
const openPath = (m: Meeting) => (m.status === 'Draft' ? `/meetings/${m.id}/edit` : `/meetings/${m.id}`);

/** The "..." menu of a meeting you may change: edit and cancel. Nothing is rendered when you can do neither. */
function RowMenu({ r, user, now, onEdit, onCancel }: { r: Row; user: Person; now: Date; onEdit: (m: Meeting) => void; onCancel: (m: Meeting) => void }) {
    const f = meetingFlags(r.meeting, user, now);
    if (!f.canEdit && !f.canCancel) return null;
    const draft = r.meeting.status === 'Draft';
    return (
        <Dropdown
            placement="bottom-end"
            renderTarget={ (p) => <IconButton icon={ MoreIcon } color="secondary" rawProps={ { 'aria-label': `Actions for ${r.meeting.title || 'draft'}` } } { ...p } /> }
            renderBody={ (p) => (
                <DropdownMenuBody { ...p }>
                    {f.canEdit && <DropdownMenuButton caption={ draft ? 'Edit draft' : 'Edit' } icon={ EditIcon } onClick={ () => onEdit(r.meeting) } />}
                    {f.canEdit && f.canCancel && <DropdownMenuSplitter />}
                    {f.canCancel && <DropdownMenuButton caption={ draft ? 'Discard draft' : 'Cancel meeting' } icon={ DeleteIcon } onClick={ () => onCancel(r.meeting) } />}
                </DropdownMenuBody>
            ) }
        />
    );
}

/** The phone version of the table: one tappable card per meeting, with everything the table columns showed. */
function MeetingCards({ rows, user, onOpen, menu }: { rows: Row[]; user: Person; onOpen: (m: Meeting) => void; menu: (r: Row) => React.ReactNode }) {
    return (
        <ul className="mcards" aria-label="Meetings">
            {rows.map((r) => (
                <li key={ r.meeting.id } className="mcard">
                    <button type="button" className="mcard__main" onClick={ () => onOpen(r.meeting) }>
                        <span className="mcard__title">{titleOf(r.meeting)}</span>
                        <span className="mcard__line">{formatDate(r.meeting.date)}, {r.meeting.start}-{r.meeting.end}</span>
                        <span className="mcard__line mcard__line--muted">{r.room?.name ?? 'No room'} · {typeAndHost(r, user.id)}</span>
                        <span className="mcard__status"><MeetingStatusIndicator status={ r.status } /></span>
                    </button>
                    <div className="mcard__menu">{menu(r)}</div>
                </li>
            ))}
        </ul>
    );
}

function ListContent({ data }: { data: MeetingsData }) {
    const navigate = useNavigate();
    const notify = useNotify();
    const now = useNow(30_000);
    const { user } = useCurrentUser();
    const compact = useMediaQuery(COMPACT_LIST_QUERY);
    const [params, setParams] = useSearchParams();
    const tab: Tab = isTab(params.get('tab')) ? (params.get('tab') as Tab) : 'upcoming';
    const setTab = (t: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n; }, { replace: true });

    const [query, setQuery] = useState<string | undefined>();
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [roomIds, setRoomIds] = useState<number[]>([]);
    const [types, setTypes] = useState<MeetingType[]>([]);
    const [role, setRole] = useState<RoleFilter>('all');
    const [page, setPage] = useState(1);
    const [tableState, setTableState] = useState<TableState>({});
    const [cancelTarget, setCancelTarget] = useState<Meeting | null>(null);

    const admin = isAdmin(user);
    const canCreate = canCreateMeeting(user);

    // Back to the first page whenever the result set changes shape.
    useEffect(() => { setPage(1); }, [tab, query, roomIds, types, role, tableState.sorting]);

    const rows = useMemo<Row[]>(() => data.meetings.map((m) => ({
        meeting: m,
        room: data.roomOf(m),
        host: data.personOf(m.host),
        people: data.participantsOf(m),
        status: displayStatus(m, now),
        startMs: startOf(m).getTime(),
    })), [data, now]);

    const filtered = useMemo(() => {
        const q = query?.trim().toLowerCase();
        return rows.filter((r) => {
            const m = r.meeting;
            if (q) {
                const hay = [m.title, r.room?.name, r.room?.building, r.host?.name, ...r.people.map((p) => p.name)].filter(Boolean).join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            if (roomIds.length && (m.roomId === null || !roomIds.includes(m.roomId))) return false;
            if (types.length && !types.includes(m.type)) return false;
            if (role === 'hosting' && m.host !== user.id) return false;
            if (role === 'invited' && (m.host === user.id || !m.participantIds.includes(user.id))) return false;
            return true;
        });
    }, [rows, query, roomIds, types, role, user.id]);

    const counts = useMemo(() => {
        const c: Record<Tab, number> = { upcoming: 0, past: 0, cancelled: 0, drafts: 0 };
        filtered.forEach((r) => { c[bucketOf(r.meeting, now)] += 1; });
        return c;
    }, [filtered, now]);

    const sorting = tableState.sorting?.[0];
    const tabRows = useMemo(() => {
        const inTab = filtered.filter((r) => bucketOf(r.meeting, now) === tab);
        const dir = sorting?.direction === 'desc' ? -1 : 1;
        const byWhen = (a: Row, b: Row) => a.startMs - b.startMs;
        const cmp: Record<string, (a: Row, b: Row) => number> = {
            title: (a, b) => a.meeting.title.localeCompare(b.meeting.title),
            when: byWhen,
            status: (a, b) => a.status.localeCompare(b.status),
        };
        const field = sorting ? String(sorting.field) : '';
        if (cmp[field]) return [...inTab].sort((a, b) => dir * cmp[field](a, b));
        // Default: soonest first for upcoming, most recent first for everything else.
        return [...inTab].sort((a, b) => (tab === 'upcoming' ? byWhen(a, b) : byWhen(b, a)));
    }, [filtered, tab, now, sorting]);

    const totalPages = Math.max(1, Math.ceil(tabRows.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageRows = useMemo(() => tabRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [tabRows, safePage]);

    const dataSource = useArrayDataSource<Row, number, Record<string, any>>({ items: pageRows, getId: (r) => r.meeting.id }, [pageRows]);
    // Sorting and paging are done above on the full result set, so the view must keep the order it is given.
    const view = dataSource.useView(tableState, setTableState, {
        getRowOptions: (r) => ({ checkbox: { isVisible: false }, onClick: () => navigate(openPath(r.meeting)) }),
        sortBy: () => 0,
    });

    const rowMenu = (r: Row) => <RowMenu r={ r } user={ user } now={ now } onEdit={ (m) => navigate(`/meetings/${m.id}/edit`) } onCancel={ setCancelTarget } />;

    const columns: DataColumnProps<Row>[] = useMemo(() => [
        {
            key: 'title', alignSelf: 'center', caption: 'Meeting', grow: 1, width: 280, isSortable: true, fix: 'left',
            render: (r) => (
                <div className="cell-stack">
                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{titleOf(r.meeting)}</Text>
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{typeAndHost(r, user.id)}</Text>
                </div>
            ),
        },
        { key: 'when', alignSelf: 'center', caption: 'Date and time', width: 210, isSortable: true, render: (r) => <Text size="none" fontSize="14" lineHeight="18">{formatDate(r.meeting.date)}, {r.meeting.start}-{r.meeting.end}</Text> },
        { key: 'room', alignSelf: 'center', caption: 'Room', width: 130, render: (r) => <Text size="none" fontSize="14" lineHeight="18" color={ r.room ? 'primary' : 'tertiary' }>{r.room?.name ?? 'No room'}</Text> },
        { key: 'status', alignSelf: 'center', caption: 'Status', width: 140, isSortable: true, render: (r) => <MeetingStatusIndicator status={ r.status } /> },
        {
            key: 'actions', width: 54, fix: 'right', alignSelf: 'center', allowResizing: false,
            render: (r) => <RowMenu r={ r } user={ user } now={ now } onEdit={ (m) => navigate(`/meetings/${m.id}/edit`) } onCancel={ setCancelTarget } />,
        },
    ], [navigate, user, now]);

    const roomDs = useArrayDataSource<Room, number, unknown>({ items: data.rooms }, [data.rooms]);
    const typeDs = useArrayDataSource<{ id: MeetingType; name: string }, MeetingType, unknown>({ items: typeItems }, []);

    const activeFilters = (roomIds.length ? 1 : 0) + (types.length ? 1 : 0) + (role !== 'all' ? 1 : 0);
    const searching = !!query?.trim() || activeFilters > 0;
    const clearAll = () => { setQuery(undefined); setRoomIds([]); setTypes([]); setRole('all'); };

    const exportCsv = () => {
        downloadCsv(
            `meetings-${tab}-${todayStr(now)}.csv`,
            ['Title', 'Date', 'Start', 'End', 'Status', 'Type', 'Room', 'Host', 'Participants', 'Attendance'],
            tabRows.map((r) => [r.meeting.title, r.meeting.date, r.meeting.start, r.meeting.end, r.status, r.meeting.type, r.room?.name ?? '', r.host?.name ?? '', r.people.map((p) => p.name).join('; '), r.meeting.attendanceMethod]),
        );
        notify.success(`Exported ${tabRows.length} ${tabRows.length === 1 ? 'meeting' : 'meetings'}.`);
    };

    const showing = tabRows.length === 0 ? '0' : `${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, tabRows.length)}`;

    return (
        <>
            <PageHeader
                title="Meetings"
                subtitle={ admin ? 'Every meeting in the company. Administrators have read-only access.' : 'Everything you host or are invited to.' }
                actions={ (
                    <>
                        <Button caption="Export" icon={ DownloadIcon } fill="outline" color="secondary" isDisabled={ tabRows.length === 0 } onClick={ exportCsv } />
                        {canCreate && <Button caption="New meeting" icon={ AddIcon } color="primary" onClick={ () => navigate('/meetings/new') } />}
                    </>
                ) }
            />
            <Panel background="surface-main" shadow cx="card">
                <div className="tabs-bar">
                    <Tabs items={ TABS.map((t) => ({ ...t, count: counts[t.id] })) } value={ tab } onValueChange={ setTab } />
                </div>
                <Toolbar query={ query } onQuery={ setQuery } filtersOpen={ filtersOpen } onToggleFilters={ () => setFiltersOpen((o) => !o) } activeCount={ activeFilters } />

                {filtersOpen && (
                    <div className="filters-row" id="meeting-filters" role="group" aria-label="Meeting filters">
                        <Field label="Room" htmlFor="f-room">
                            <PickerInput<Room, number>
                                dataSource={ roomDs } value={ roomIds } onValueChange={ (v) => setRoomIds(v ?? []) } selectionMode="multi" valueType="id"
                                getName={ (r) => `${r.name} (${r.building})` } entityName="room" placeholder="Any room" size="30" rawProps={ { input: { id: 'f-room' } } }
                            />
                        </Field>
                        <Field label="Type" htmlFor="f-type">
                            <PickerInput<{ id: MeetingType; name: string }, MeetingType>
                                dataSource={ typeDs } value={ types } onValueChange={ (v) => setTypes(v ?? []) } selectionMode="multi" valueType="id"
                                getName={ (t) => t.name } entityName="type" placeholder="Any type" size="30" rawProps={ { input: { id: 'f-type' } } }
                            />
                        </Field>
                        {!admin && (
                            <Field label="My role">
                                <MultiSwitch<RoleFilter>
                                    size="30" value={ role } onValueChange={ setRole }
                                    items={ [{ id: 'all', caption: 'All' }, { id: 'hosting', caption: 'Hosting' }, { id: 'invited', caption: 'Invited' }] }
                                />
                            </Field>
                        )}
                        {activeFilters > 0 && <Button caption="Clear filters" fill="ghost" color="secondary" onClick={ clearAll } />}
                    </div>
                )}
                {activeFilters > 0 && (
                    <div className="toolbar" aria-label="Active filters">
                        <div className="chips">
                            {roomIds.map((id) => <Tag key={ `r${id}` } caption={ `Room: ${data.rooms.find((r) => r.id === id)?.name ?? id}` } color="info" size="30" onClear={ () => setRoomIds((p) => p.filter((x) => x !== id)) } />)}
                            {types.map((t) => <Tag key={ t } caption={ `Type: ${t}` } color="info" size="30" onClear={ () => setTypes((p) => p.filter((x) => x !== t)) } />)}
                            {role !== 'all' && <Tag caption={ `Role: ${role === 'hosting' ? 'Hosting' : 'Invited'}` } color="info" size="30" onClear={ () => setRole('all') } />}
                        </div>
                    </div>
                )}

                {tabRows.length === 0 ? (
                    searching ? (
                        <EmptyState icon={ SearchIcon } title="No meetings match your search" description={ query?.trim() ? `Nothing found for "${query.trim()}" in ${TABS.find((t) => t.id === tab)!.caption.toLowerCase()} meetings with the current filters. Check the spelling or remove a filter.` : 'No meetings match the current filters. Remove a filter to see more.' } actionLabel="Clear filters" onAction={ clearAll } />
                    ) : (
                        <EmptyState icon={ CalendarIcon } title={ emptyCopy[tab].title } description={ emptyCopy[tab].description } actionLabel={ canCreate && (tab === 'upcoming' || tab === 'drafts') ? 'Create meeting' : undefined } onAction={ () => navigate('/meetings/new') } />
                    )
                ) : (
                    <>
                        {compact ? (
                            <MeetingCards rows={ pageRows } user={ user } onOpen={ (m) => navigate(openPath(m)) } menu={ rowMenu } />
                        ) : (
                            <div className="table-wrap" style={ { height: pageRows.length * 48 + 60 } }>
                                <DataTable { ...view.getListProps() } getRows={ view.getVisibleRows } value={ tableState } onValueChange={ setTableState } columns={ columns } headerTextCase="upper" size="48" border={ false } showColumnsConfig={ false } />
                            </div>
                        )}
                        <div className="table-foot">
                            <Text size="none" fontSize="14" lineHeight="18" color="secondary" rawProps={ { 'aria-live': 'polite' } }>Showing {showing} of {tabRows.length}</Text>
                            {totalPages > 1 && <Paginator value={ safePage } onValueChange={ setPage } totalPages={ totalPages } size="30" />}
                        </div>
                    </>
                )}
            </Panel>

            {cancelTarget && (
                <CancelMeetingDialog
                    meeting={ cancelTarget }
                    room={ data.roomOf(cancelTarget) }
                    onClose={ () => setCancelTarget(null) }
                    onDone={ () => { notify.success(cancelTarget.status === 'Draft' ? 'Draft discarded.' : 'Meeting cancelled.'); setCancelTarget(null); } }
                />
            )}
        </>
    );
}

export function MeetingList() {
    const query = useMeetingsData();
    return (
        <AppShell>
            <QueryView
                query={ query }
                errorTitle="We couldn't load meetings"
                errorDescription="The list could not be retrieved. Your meetings are unchanged."
                skeleton={ (
                    <>
                        <PageHeader title="Meetings" subtitle="Everything you host or are invited to." />
                        <Panel background="surface-main" shadow cx="card"><SkeletonRows rows={ 7 } cols={ 4 } /></Panel>
                    </>
                ) }
            >
                {(data) => <ListContent data={ data } />}
            </QueryView>
        </AppShell>
    );
}
