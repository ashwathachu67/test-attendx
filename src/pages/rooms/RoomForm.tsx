import React, { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useArrayDataSource } from '@epam/uui-core';
import { Button, CheckboxGroup, LinkButton, NumericInput, Panel, PickerInput, Switch, Text, TextArea, TextInput } from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, SkeletonCard } from '../../ui/States';
import { QueryView } from '../../ui/QueryView';
import { Dialog } from '../../ui/Dialog';
import { Field, FormActions, SubmitButton } from '../../ui/FormKit';
import { ErrorAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { api } from '../../api/client';
import type { MeetingSummary } from '../../api/client';
import { errorMessage, isApiError } from '../../api/errors';
import { canManageRooms } from '../../domain/permissions';
import { buildings, equipmentOptions } from '../../domain/reference';
import { formatDate, minutesOf, todayStr, toTimeStr } from '../../domain/time';
import type { Room, RoomInput } from '../../domain/types';
import { validateRoom } from '../../domain/validation';
import type { FieldErrors, RoomField } from '../../domain/validation';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useNotify } from '../../state/useNotify';
import { CalendarIcon, ErrorIcon } from '../../icons';
import { combineQueries } from './roomView';
import './rooms.css';

interface Values {
    name: string;
    building: string | null;
    floor: number | null;
    capacity: number | null;
    equipment: string[];
    description: string;
    bookable: boolean;
}

const blank: Values = { name: '', building: null, floor: null, capacity: null, equipment: [], description: '', bookable: true };
const fromRoom = (r: Room): Values => ({ name: r.name, building: r.building, floor: r.floor, capacity: r.capacity, equipment: r.equipment, description: r.description, bookable: r.active });
const toInput = (v: Values): RoomInput => ({ name: v.name, building: v.building, floor: v.floor, capacity: v.capacity, equipment: v.equipment, description: v.description, active: v.bookable });

const equipmentItems = equipmentOptions.map((e) => ({ id: e, name: e }));
const buildingItems = buildings.map((b) => ({ id: b.name, name: b.name }));

const summaryLine = (m: MeetingSummary) => `${formatDate(m.date)}, ${m.start}-${m.end}`;

interface BodyProps {
    room: Room | null;
    existing: Room[];
    upcomingBookings: number | null;
}

function RoomFormBody({ room, existing, upcomingBookings }: BodyProps) {
    const navigate = useNavigate();
    const notify = useNotify();
    const isEdit = !!room;
    const [v, setV] = useState<Values>(() => (room ? fromRoom(room) : blank));
    const [submitted, setSubmitted] = useState(false);
    const [serverErrors, setServerErrors] = useState<FieldErrors<RoomField>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [dialog, setDialog] = useState<null | 'delete' | 'blocked'>(null);
    const [blocking, setBlocking] = useState<MeetingSummary[]>([]);
    const [dialogBusy, setDialogBusy] = useState(false);
    const [dialogError, setDialogError] = useState<string | null>(null);
    const summaryRef = useRef<HTMLDivElement>(null);

    const buildingDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({ items: buildingItems }, []);

    const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
        setV((p) => ({ ...p, [key]: value }));
        if (key === 'name' || key === 'building') setServerErrors((p) => ({ ...p, name: undefined, building: undefined }));
        else setServerErrors((p) => ({ ...p, [key]: undefined }));
    };

    const clientErrors = useMemo(() => validateRoom(toInput(v), existing, room?.id), [v, existing, room?.id]);
    const errors: FieldErrors<RoomField> = { ...serverErrors, ...(submitted ? clientErrors : {}) };
    const errorCount = Object.values(errors).filter(Boolean).length;

    const submit = async () => {
        setSubmitted(true);
        setFormError(null);
        if (Object.keys(clientErrors).length) {
            summaryRef.current?.focus();
            return;
        }
        setSaving(true);
        try {
            const input = toInput(v);
            if (room) await api.updateRoom(room.id, input);
            else await api.createRoom(input);
            notify.success(room ? `${input.name.trim()} was updated.` : `${input.name.trim()} was added${input.active ? ' and can now be booked' : ''}.`);
            navigate('/rooms');
        } catch (e) {
            if (isApiError(e) && e.code === 'VALIDATION') setServerErrors((e.details ?? {}) as FieldErrors<RoomField>);
            else setFormError(errorMessage(e));
            setSaving(false);
            summaryRef.current?.focus();
        }
    };

    const confirmDelete = async () => {
        if (!room) return;
        setDialogBusy(true);
        setDialogError(null);
        try {
            await api.deleteRoom(room.id);
            notify.success(`${room.name} was deleted.`);
            navigate('/rooms');
        } catch (e) {
            if (isApiError(e) && e.code === 'CONFLICT') {
                setBlocking((e.details ?? []) as MeetingSummary[]);
                setDialog('blocked');
            } else {
                setDialogError(errorMessage(e));
            }
            setDialogBusy(false);
        }
    };

    const deactivate = async () => {
        if (!room) return;
        setDialogBusy(true);
        setDialogError(null);
        try {
            await api.updateRoom(room.id, { ...toInput(fromRoom(room)), active: false });
            notify.success(`${room.name} was deactivated. Nobody can book it until you turn it back on.`);
            navigate('/rooms');
        } catch (e) {
            setDialogError(errorMessage(e));
            setDialogBusy(false);
        }
    };

    const closeDialog = () => { if (!dialogBusy) { setDialog(null); setDialogError(null); } };

    return (
        <>
            <PageHeader
                title={ room ? `Edit ${room.name}` : 'Add room' }
                subtitle="Rooms appear in the meeting form once they are saved and bookable."
                backTo={ { label: 'Rooms', path: '/rooms' } }
            />
            <div className="form-alerts" ref={ summaryRef } tabIndex={ -1 } role="alert" aria-live="assertive">
                {formError && <ErrorAlertLine onClose={ () => setFormError(null) }>{formError} Your changes are kept on this page.</ErrorAlertLine>}
                {!formError && submitted && errorCount > 0 && <ErrorAlertLine>Fix the {errorCount} highlighted {errorCount === 1 ? 'field' : 'fields'} to continue.</ErrorAlertLine>}
            </div>

            <form onSubmit={ (e) => { e.preventDefault(); submit(); } } noValidate>
                <Panel background="surface-main" shadow cx="card card--narrow">
                    <div className="card__body card__body--lg">
                        <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Room details</Text>
                        <Field label="Room name" htmlFor="r-name" required error={ errors.name }>
                            <TextInput id="r-name" value={ v.name } onValueChange={ (x) => set('name')(x ?? '') } placeholder="e.g. Prague" isInvalid={ !!errors.name } isDisabled={ saving } maxLength={ 60 } />
                        </Field>
                        <div className="form-grid form-grid--3">
                            <Field label="Building" htmlFor="r-building" required error={ errors.building }>
                                <PickerInput<{ id: string; name: string }, string>
                                    dataSource={ buildingDs }
                                    value={ v.building as string }
                                    onValueChange={ (x) => set('building')(x ?? null) }
                                    selectionMode="single"
                                    valueType="id"
                                    getName={ (b) => b.name }
                                    entityName="building"
                                    placeholder="Select building"
                                    isInvalid={ !!errors.building }
                                    isDisabled={ saving }
                                    rawProps={ { input: { id: 'r-building' } } }
                                />
                            </Field>
                            <Field label="Floor" htmlFor="r-floor" optional error={ errors.floor }>
                                <NumericInput id="r-floor" value={ v.floor } onValueChange={ set('floor') } min={ -2 } max={ 40 } placeholder="0" isInvalid={ !!errors.floor } isDisabled={ saving } />
                            </Field>
                            <Field label="Capacity" htmlFor="r-capacity" required error={ errors.capacity } hint="Number of seats">
                                <NumericInput id="r-capacity" value={ v.capacity } onValueChange={ set('capacity') } min={ 0 } max={ 200 } placeholder="e.g. 12" isInvalid={ !!errors.capacity } isDisabled={ saving } />
                            </Field>
                        </div>
                        <Field label="Equipment" optional>
                            <CheckboxGroup items={ equipmentItems } value={ v.equipment } onValueChange={ set('equipment') } direction="horizontal" isDisabled={ saving } />
                        </Field>
                        <Field label="Description" htmlFor="r-desc" optional>
                            <TextArea id="r-desc" value={ v.description } onValueChange={ (x) => set('description')(x ?? '') } rows={ 3 } maxLength={ 255 } placeholder="Access notes, layout, rules" isDisabled={ saving } />
                        </Field>
                        <div className="stack stack--sm">
                            <Switch label="Room can be booked" value={ v.bookable } onValueChange={ set('bookable') } isDisabled={ saving } />
                            {!v.bookable && <Text size="none" fontSize="12" lineHeight="18" color="secondary">The room is shown as under maintenance and cannot be chosen for new meetings. Existing bookings are kept.</Text>}
                        </div>
                        {isEdit && upcomingBookings !== null && (
                            <div className="room-context" role="note">
                                <div className="summary">
                                    <CalendarIcon />
                                    <Text size="none" fontSize="14" lineHeight="18">
                                        {upcomingBookings === 0 ? 'No upcoming bookings in this room.' : `${upcomingBookings} upcoming ${upcomingBookings === 1 ? 'booking' : 'bookings'} in this room.`}
                                    </Text>
                                </div>
                                {upcomingBookings > 0 && <Text size="none" fontSize="12" lineHeight="18" color="secondary">The room cannot be deleted while it has upcoming bookings.</Text>}
                            </div>
                        )}
                    </div>
                </Panel>
                <FormActions align={ isEdit ? 'between' : 'end' }>
                    {isEdit && <LinkButton caption="Delete room" color="critical" isDisabled={ saving } onClick={ () => setDialog('delete') } />}
                    <div className="form-actions__group">
                        <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ saving } onClick={ () => navigate('/rooms') } />
                        <SubmitButton pending={ saving } caption={ isEdit ? 'Save changes' : 'Add room' } pendingCaption="Saving..." onClick={ submit } />
                    </div>
                </FormActions>
            </form>

            {dialog === 'delete' && room && (
                <Dialog
                    title={ `Delete ${room.name}?` }
                    onClose={ closeDialog }
                    footer={ (
                        <>
                            <Button caption="Keep room" fill="outline" color="secondary" isDisabled={ dialogBusy } onClick={ closeDialog } />
                            <SubmitButton pending={ dialogBusy } caption="Delete room" pendingCaption="Deleting..." color="critical" onClick={ confirmDelete } />
                        </>
                    ) }
                >
                    <div className="stack">
                        {dialogError && <ErrorAlertLine size="36">{dialogError}</ErrorAlertLine>}
                        <Text size="none" fontSize="14" lineHeight="24">This permanently removes the room. Past meetings stay in the history but no longer point to a room.</Text>
                    </div>
                </Dialog>
            )}
            {dialog === 'blocked' && room && (
                <Dialog
                    title={ `${room.name} can't be deleted yet` }
                    onClose={ closeDialog }
                    footer={ (
                        <>
                            <Button caption="Close" fill="outline" color="secondary" isDisabled={ dialogBusy } onClick={ closeDialog } />
                            {room.active && <SubmitButton pending={ dialogBusy } caption="Deactivate room instead" pendingCaption="Deactivating..." onClick={ deactivate } />}
                        </>
                    ) }
                >
                    <div className="stack">
                        {dialogError && <ErrorAlertLine size="36">{dialogError}</ErrorAlertLine>}
                        <WarningAlertLine size="36">{blocking.length} upcoming {blocking.length === 1 ? 'meeting is' : 'meetings are'} booked in this room.</WarningAlertLine>
                        <ul className="rows blocked-list">
                            {blocking.map((m) => (
                                <li key={ m.id } className="rows__item">
                                    <div className="rows__main">
                                        <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{m.title}</Text>
                                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">{summaryLine(m)}</Text>
                                    </div>
                                </li>
                            ))}
                        </ul>
                        <Text size="none" fontSize="14" lineHeight="24" color="secondary">
                            {room.active ? 'Move or cancel these meetings first, or deactivate the room so nobody can book it.' : 'Move or cancel these meetings first. The room is already deactivated, so nobody can book it.'}
                        </Text>
                    </div>
                </Dialog>
            )}
        </>
    );
}

function EditRoom({ id }: { id: number }) {
    const roomQuery = useLiveQuery(() => api.getRoom(id), [id]);
    const roomsQuery = useLiveQuery(() => api.listRooms(), []);
    const bookingsQuery = useLiveQuery(() => api.listBookings({ from: todayStr() }), []);
    const navigate = useNavigate();
    const combined = useMemo(() => combineQueries(roomQuery, roomsQuery), [roomQuery, roomsQuery]);

    return (
        <QueryView
            query={ combined }
            skeleton={ <SkeletonCard lines={ 8 } /> }
            errorTitle="We couldn't load this room"
            missing={ { title: 'Room not found', description: 'This room may have been deleted. Go back to the room list.', actionLabel: 'Back to rooms', onAction: () => navigate('/rooms') } }
        >
            {({ a: room, b: rooms }) => {
                const now = new Date();
                const nowMin = minutesOf(toTimeStr(now));
                const upcoming = bookingsQuery.data
                    ? bookingsQuery.data.filter((b) => b.roomId === room.id && (b.date > todayStr(now) || minutesOf(b.end) > nowMin)).length
                    : null;
                // Keyed by id so an edit in another tab does not clobber what you are typing: values load once.
                return <RoomFormBody key={ room.id } room={ room } existing={ rooms } upcomingBookings={ upcoming } />;
            }}
        </QueryView>
    );
}

function CreateRoom() {
    const roomsQuery = useLiveQuery(() => api.listRooms(), []);
    return (
        <QueryView query={ roomsQuery } skeleton={ <SkeletonCard lines={ 8 } /> } errorTitle="We couldn't open the form">
            {(rooms) => <RoomFormBody room={ null } existing={ rooms } upcomingBookings={ null } />}
        </QueryView>
    );
}

export function RoomForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const { user } = useCurrentUser();

    return (
        <AppShell>
            {!canManageRooms(user) ? (
                <>
                    <PageHeader title="Access denied" backTo={ { label: 'Rooms', path: '/rooms' } } />
                    <EmptyState icon={ ErrorIcon } title="Access denied" description="Only administrators can create or edit room details." actionLabel="Back to rooms" onAction={ () => navigate('/rooms') } />
                </>
            ) : id ? <EditRoom id={ Number(id) } /> : <CreateRoom />}
        </AppShell>
    );
}
