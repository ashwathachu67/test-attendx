import React, { useEffect, useMemo, useState } from 'react';
import { DataColumnProps, DataSourceState, useArrayDataSource } from '@epam/uui-core';
import { Badge, Button, DataTable, DropdownMenuBody, DropdownMenuButton, DropdownMenuSplitter, IconButton, Panel, Paginator, PickerInput, SearchInput, StatusIndicator, Tag, Text } from '@epam/uui';
import { Dropdown } from '@epam/uui-components';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, SkeletonRows } from '../../ui/States';
import { QueryView } from '../../ui/QueryView';
import { PersonCell } from '../../ui/Bits';
import { Field } from '../../ui/FormKit';
import { downloadCsv } from '../../ui/csv';
import { api } from '../../api/client';
import { errorMessage } from '../../api/errors';
import { canManagePeople } from '../../domain/permissions';
import { todayStr } from '../../domain/time';
import type { Person, PersonStatus } from '../../domain/types';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { COMPACT_LIST_QUERY, useMediaQuery } from '../../state/useMediaQuery';
import { useNotify } from '../../state/useNotify';
import { DeleteIcon, DownloadIcon, FilterIcon, GroupIcon, MailIcon, MoreIcon, SearchIcon, SendIcon } from '../../icons';
import { InviteDialog } from './InviteDialog';
import { ChangeRoleDialog, RemoveDialog } from './PeopleDialogs';
import './participants.css';

const PAGE_SIZE = 10;
const EMPTY: Person[] = [];
const statusTone = { Active: 'success', Invited: 'info', Suspended: 'critical' } as const;
type TableState = DataSourceState<Record<string, any>, number>;
type Option = { id: string; name: string };
type Dialog = null | { type: 'invite' } | { type: 'role'; ids: number[] } | { type: 'remove'; ids: number[] };

const sortValue = (p: Person, field: string | number | symbol): string => (field === 'department' ? p.department : field === 'status' ? p.status : p.name).toLowerCase();

const toOptions = (items: string[]): Option[] => items.map((i) => ({ id: i, name: i }));

export function ParticipantList() {
    const { user } = useCurrentUser();
    const notify = useNotify();
    const admin = canManagePeople(user);
    const compact = useMediaQuery(COMPACT_LIST_QUERY);
    const query = useLiveQuery(() => api.listPeople(), [user.id]);
    const people = query.data ?? EMPTY;

    const [search, setSearch] = useState<string | undefined>();
    const [departments, setDepartments] = useState<string[]>([]);
    const [roles, setRoles] = useState<string[]>([]);
    const [statuses, setStatuses] = useState<string[]>([]);
    const [showFilters, setShowFilters] = useState(false);
    const [tableState, setTableState] = useState<TableState>({});
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [busy, setBusy] = useState(false);

    const departmentOptions = useMemo(() => toOptions(Array.from(new Set(people.map((p) => p.department))).sort()), [people]);
    const roleOptions = useMemo(() => toOptions(['Admin', 'Employee']), []);
    const statusOptions = useMemo(() => toOptions(['Active', 'Invited', 'Suspended']), []);
    const departmentDs = useArrayDataSource<Option, string, unknown>({ items: departmentOptions }, [departmentOptions]);
    const roleDs = useArrayDataSource<Option, string, unknown>({ items: roleOptions }, [roleOptions]);
    const statusDs = useArrayDataSource<Option, string, unknown>({ items: statusOptions }, [statusOptions]);

    const filtered = useMemo(() => {
        const q = (search ?? '').trim().toLowerCase();
        const matches = people.filter((p) => {
            if (q && ![p.name, p.email, p.department, p.title].some((f) => f.toLowerCase().includes(q))) return false;
            if (departments.length && !departments.includes(p.department)) return false;
            if (roles.length && !roles.includes(p.role)) return false;
            if (statuses.length && !statuses.includes(p.status)) return false;
            return true;
        });
        const sorting = tableState.sorting?.[0];
        const field: string | number | symbol = sorting?.field ?? 'name';
        const dir = sorting?.direction === 'desc' ? -1 : 1;
        return [...matches].sort((a, b) => sortValue(a, field).localeCompare(sortValue(b, field)) * dir || a.name.localeCompare(b.name));
    }, [people, search, departments, roles, statuses, tableState.sorting]);

    useEffect(() => { setPage(1); }, [search, departments, roles, statuses]);
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageItems = useMemo(() => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE), [filtered, safePage]);

    const dataSource = useArrayDataSource<Person, number, Record<string, any>>({ items: pageItems, getId: (p) => p.id }, [pageItems]);
    const view = dataSource.useView(tableState, setTableState, {
        getRowOptions: () => ({ checkbox: { isVisible: admin } }),
        sortBy: (p, sorting) => sortValue(p, sorting.field),
    });

    const selected = useMemo(() => {
        const ids = tableState.checked ?? [];
        return people.filter((p) => ids.includes(p.id));
    }, [people, tableState.checked]);
    const clearSelection = () => setTableState((s) => ({ ...s, checked: [] }));

    const filterCount = (departments.length ? 1 : 0) + (roles.length ? 1 : 0) + (statuses.length ? 1 : 0);
    const filtersActive = !!search?.trim() || filterCount > 0;
    const clearFilters = () => { setSearch(''); setDepartments([]); setRoles([]); setStatuses([]); };

    const resend = async (ids: number[]) => {
        setBusy(true);
        try {
            const sent = await api.resendInvitation(ids);
            if (sent > 0) notify.success(`${sent} ${sent === 1 ? 'invitation was' : 'invitations were'} resent.`);
            else notify.info('Only people with the status Invited can be sent a new invitation.');
        } catch (e) {
            notify.error(errorMessage(e));
        } finally {
            setBusy(false);
        }
    };

    const exportCsv = () => downloadCsv(`people-${todayStr()}.csv`, ['Name', 'Email', 'Department', 'Job title', 'Role', 'Status'], filtered.map((p) => [p.name, p.email, p.department, p.title, p.role, p.status]));

    /** The "..." menu of one person (admins only). Used by the table and by the cards on a phone. */
    const rowActions = (p: Person) => (
        <Dropdown
            placement="bottom-end"
            renderTarget={ (t) => <IconButton icon={ MoreIcon } color="secondary" rawProps={ { 'aria-label': `Actions for ${p.name}` } } { ...t } /> }
            renderBody={ (b) => (
                <DropdownMenuBody { ...b }>
                    <DropdownMenuButton caption="Change role" onClick={ () => setDialog({ type: 'role', ids: [p.id] }) } />
                    <DropdownMenuButton caption="Resend invitation" icon={ SendIcon } isDisabled={ p.status !== 'Invited' } onClick={ () => resend([p.id]) } />
                    <DropdownMenuSplitter />
                    <DropdownMenuButton caption="Remove" icon={ DeleteIcon } isDisabled={ p.id === user.id } onClick={ () => setDialog({ type: 'remove', ids: [p.id] }) } />
                </DropdownMenuBody>
            ) }
        />
    );

    const columns: DataColumnProps<Person>[] = useMemo(() => {
        const cols: DataColumnProps<Person>[] = [
            { key: 'name', alignSelf: 'center', caption: 'Name', grow: 1, width: 280, isSortable: true, fix: 'left', render: (p) => <PersonCell person={ p } note={ p.id === user.id ? 'You' : undefined } /> },
            { key: 'department', alignSelf: 'center', caption: 'Department', width: 150, isSortable: true, render: (p) => <Text size="none" fontSize="14" lineHeight="18">{p.department}</Text> },
            { key: 'title', alignSelf: 'center', caption: 'Job title', width: 190, render: (p) => <Text size="none" fontSize="14" lineHeight="18" color="secondary">{p.title}</Text> },
            { key: 'role', alignSelf: 'center', caption: 'Role', width: 110, render: (p) => <Badge caption={ p.role } size="24" color={ p.role === 'Admin' ? 'warning' : 'info' } fill="outline" /> },
            { key: 'status', alignSelf: 'center', caption: 'Status', width: 130, isSortable: true, render: (p) => <StatusIndicator caption={ p.status } color={ statusTone[p.status as PersonStatus] } size="24" fill="outline" /> },
        ];
        if (admin) cols.push({ key: 'actions', width: 54, fix: 'right', alignSelf: 'center', allowResizing: false, render: rowActions });
        return cols;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [admin, user.id]);

    const dialogPeople = (ids: number[]) => people.filter((p) => ids.includes(p.id));
    const dialogDone = (message: string) => { notify.success(message); setDialog(null); clearSelection(); };

    return (
        <AppShell>
            <PageHeader
                title="People"
                subtitle={ admin ? 'People who can be invited to your meetings.' : 'People who can be invited to your meetings. Only administrators can invite, change roles or remove people.' }
                actions={ (
                    <>
                        <Button caption="Export" icon={ DownloadIcon } fill="outline" color="secondary" isDisabled={ filtered.length === 0 } onClick={ exportCsv } />
                        {admin && <Button caption="Invite people" icon={ MailIcon } color="primary" onClick={ () => setDialog({ type: 'invite' }) } />}
                    </>
                ) }
            />
            <Panel background="surface-main" shadow cx="card">
                {admin && selected.length > 0 ? (
                    <div className="toolbar toolbar--selection" role="region" aria-label="Bulk actions">
                        <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{selected.length} selected</Text>
                        <Button caption="Change role" size="30" fill="outline" color="secondary" isDisabled={ busy } onClick={ () => setDialog({ type: 'role', ids: selected.map((p) => p.id) }) } />
                        <Button caption="Resend invitation" icon={ SendIcon } size="30" fill="outline" color="secondary" isDisabled={ busy || !selected.some((p) => p.status === 'Invited') } onClick={ () => resend(selected.map((p) => p.id)) } />
                        <Button caption="Remove" icon={ DeleteIcon } size="30" fill="outline" color="critical" isDisabled={ busy } onClick={ () => setDialog({ type: 'remove', ids: selected.map((p) => p.id) }) } />
                        <Button caption="Clear" size="30" fill="ghost" color="secondary" onClick={ clearSelection } />
                    </div>
                ) : (
                    <div className="toolbar">
                        <div className="toolbar__search"><SearchInput value={ search } onValueChange={ setSearch } placeholder="Search by name, email, department or title" debounceDelay={ 300 } rawProps={ { 'aria-label': 'Search people' } } /></div>
                        <Button caption={ filterCount ? `Filters (${filterCount})` : 'Filters' } icon={ FilterIcon } fill="outline" color="secondary" onClick={ () => setShowFilters((s) => !s) } rawProps={ { 'aria-expanded': showFilters } } />
                        {filtersActive && <Button caption="Clear filters" fill="ghost" color="secondary" onClick={ clearFilters } />}
                    </div>
                )}
                {showFilters && (
                    <div className="filters-row people-filters" role="group" aria-label="Filters">
                        <Field label="Department">
                            <PickerInput<Option, string> dataSource={ departmentDs } value={ departments } onValueChange={ (v) => setDepartments(v ?? []) } selectionMode="multi" valueType="id" getName={ (o) => o.name } entityName="department" placeholder="Any department" />
                        </Field>
                        <Field label="Role">
                            <PickerInput<Option, string> dataSource={ roleDs } value={ roles } onValueChange={ (v) => setRoles(v ?? []) } selectionMode="multi" valueType="id" getName={ (o) => o.name } entityName="role" placeholder="Any role" />
                        </Field>
                        <Field label="Status">
                            <PickerInput<Option, string> dataSource={ statusDs } value={ statuses } onValueChange={ (v) => setStatuses(v ?? []) } selectionMode="multi" valueType="id" getName={ (o) => o.name } entityName="status" placeholder="Any status" />
                        </Field>
                    </div>
                )}
                {(departments.length > 0 || roles.length > 0 || statuses.length > 0) && (
                    <div className="chips people-chips">
                        {departments.map((d) => <Tag key={ `d-${d}` } caption={ `Department: ${d}` } color="info" size="30" onClear={ () => setDepartments((p) => p.filter((x) => x !== d)) } />)}
                        {roles.map((r) => <Tag key={ `r-${r}` } caption={ `Role: ${r}` } color="info" size="30" onClear={ () => setRoles((p) => p.filter((x) => x !== r)) } />)}
                        {statuses.map((s) => <Tag key={ `s-${s}` } caption={ `Status: ${s}` } color="info" size="30" onClear={ () => setStatuses((p) => p.filter((x) => x !== s)) } />)}
                    </div>
                )}

                <QueryView query={ query } skeleton={ <SkeletonRows rows={ 8 } cols={ 5 } /> } errorTitle="We couldn't load people" errorDescription="The directory is not responding. Existing invitations are not affected.">
                    {() => {
                        if (people.length === 0) {
                            return (
                                <EmptyState
                                    icon={ GroupIcon }
                                    title="No people yet"
                                    description={ admin ? 'Invite colleagues by email. Once added, you can include them in meetings.' : 'The directory is empty. An administrator can invite people.' }
                                    actionLabel={ admin ? 'Invite people' : undefined }
                                    onAction={ admin ? () => setDialog({ type: 'invite' }) : undefined }
                                />
                            );
                        }
                        if (filtered.length === 0) {
                            return <EmptyState icon={ SearchIcon } title="No people found" description="Nobody matches your search and filters. Check the spelling or clear the filters." actionLabel="Clear filters" onAction={ clearFilters } />;
                        }
                        const from = (safePage - 1) * PAGE_SIZE + 1;
                        const to = from + pageItems.length - 1;
                        return (
                            <>
                                <span className="sr-only" role="status" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'person' : 'people'} shown</span>
                                {compact ? (
                                    <ul className="pcards" aria-label="People">
                                        {pageItems.map((p) => (
                                            <li key={ p.id } className="pcard">
                                                <div className="pcard__main">
                                                    <PersonCell person={ p } note={ p.id === user.id ? 'You' : undefined } />
                                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{p.title} · {p.department}</Text>
                                                    <div className="pcard__tags">
                                                        <Badge caption={ p.role } size="24" color={ p.role === 'Admin' ? 'warning' : 'info' } fill="outline" />
                                                        <StatusIndicator caption={ p.status } color={ statusTone[p.status as PersonStatus] } size="24" fill="outline" />
                                                    </div>
                                                </div>
                                                {admin && <div className="pcard__menu">{rowActions(p)}</div>}
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <div className="table-wrap" style={ { height: pageItems.length * 48 + 60 } }>
                                        <DataTable { ...view.getListProps() } getRows={ view.getVisibleRows } value={ tableState } onValueChange={ setTableState } columns={ columns } headerTextCase="upper" size="48" border={ false } showColumnsConfig={ false } />
                                    </div>
                                )}
                                <div className="table-foot">
                                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">Showing {from}-{to} of {filtered.length}</Text>
                                    {totalPages > 1 && <Paginator value={ safePage } onValueChange={ setPage } totalPages={ totalPages } size="30" />}
                                </div>
                            </>
                        );
                    }}
                </QueryView>
            </Panel>

            {dialog?.type === 'invite' && (
                <InviteDialog
                    onClose={ () => setDialog(null) }
                    onDone={ (added) => notify.success(`${added.length} ${added.length === 1 ? 'person was' : 'people were'} invited.`) }
                />
            )}
            {dialog?.type === 'role' && dialogPeople(dialog.ids).length > 0 && <ChangeRoleDialog people={ dialogPeople(dialog.ids) } onClose={ () => setDialog(null) } onDone={ dialogDone } />}
            {dialog?.type === 'remove' && dialogPeople(dialog.ids).length > 0 && <RemoveDialog people={ dialogPeople(dialog.ids) } onClose={ () => setDialog(null) } onDone={ dialogDone } />}
        </AppShell>
    );
}

