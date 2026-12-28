import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useArrayDataSource } from '@epam/uui-core';
import { Button, DatePicker, MultiSwitch, NumericInput, Panel, PickerInput, Switch, Text, TextArea, TextInput, TimePicker } from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, ErrorState, SkeletonCard } from '../../ui/States';
import { Field, FormActions, SubmitButton } from '../../ui/FormKit';
import { ErrorAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { CancelMeetingDialog } from '../../ui/CancelMeetingDialog';
import { api } from '../../api/client';
import type { Booking, MeetingDetail, MeetingSummary } from '../../api/client';
import { errorMessage, isApiError } from '../../api/errors';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useNotify } from '../../state/useNotify';
import { useNow } from '../../state/useNow';
import { meetingFlags } from '../../domain/meetingFlow';
import { canCreateMeeting } from '../../domain/permissions';
import { addDays, formatDate, minutesOf, overlaps, pickerToTime, timeFromMinutes, timeToPicker, todayStr } from '../../domain/time';
import type { TimeOfDay } from '../../domain/time';
import { validateMeeting } from '../../domain/validation';
import type { FieldErrors, MeetingField } from '../../domain/validation';
import type { AttendanceMethod, MeetingInput, Person, Room } from '../../domain/types';
import { CalendarIcon, ClockIcon, ErrorIcon, GroupIcon, LocationIcon } from '../../icons';
import { RoomFinder } from './RoomFinder';
import './meetings.css';

interface Values {
    title: string;
    date: string | null;
    start: TimeOfDay | null;
    end: TimeOfDay | null;
    building: string | null;
    roomId: number | null;
    link: string;
    participants: number[];
    agenda: string;
    reminder: boolean;
    attendanceMethod: AttendanceMethod;
    windowMinutes: number | null;
    requireLocation: boolean;
    radius: number | null;
}

type ViewMode = 'form' | 'room-finder';
type Attempt = 'publish' | 'draft' | null;
type RoomOption = Room & { conflict?: Booking };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Next quarter hour, with a one hour default length. Late in the evening it rolls over to 09:00 tomorrow. */
function defaultSlot(now: Date): { date: string; start: TimeOfDay; end: TimeOfDay } {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    let startMin = Math.ceil((nowMin + 1) / 15) * 15;
    let date = todayStr(now);
    if (startMin + 60 > 24 * 60 - 1) {
        date = addDays(date, 1);
        startMin = 9 * 60;
    }
    return { date, start: timeToPicker(timeFromMinutes(startMin))!, end: timeToPicker(timeFromMinutes(startMin + 60))! };
}

function initialValues(existing: MeetingDetail | null, rooms: Room[], people: Person[], user: Person, params: URLSearchParams, now: Date): Values {
    const selectable = new Set(people.filter((p) => p.id !== user.id && p.status !== 'Suspended').map((p) => p.id));
    if (existing) {
        const m = existing.meeting;
        const cfg = m.attendanceConfig;
        return {
            title: m.title,
            date: m.date,
            start: timeToPicker(m.start),
            end: timeToPicker(m.end),
            building: existing.room?.building ?? null,
            roomId: m.roomId,
            link: m.link,
            participants: m.participantIds.filter((id) => id !== m.host && selectable.has(id)),
            agenda: m.agenda,
            reminder: m.reminder,
            attendanceMethod: m.attendanceMethod,
            windowMinutes: cfg?.windowMinutes ?? 15,
            requireLocation: cfg?.requireLocation ?? !!existing.room,
            radius: cfg?.buildingRadius ?? 100,
        };
    }
    const slot = defaultSlot(now);
    const roomParam = Number(params.get('roomId'));
    const room = rooms.find((r) => r.id === roomParam && r.active) ?? null;
    const dateParam = params.get('date');
    const startParam = params.get('start');
    const endParam = params.get('end');
    const startOk = !!startParam && TIME_RE.test(startParam);
    const endOk = !!endParam && TIME_RE.test(endParam);
    const useStart = startOk ? timeToPicker(startParam)! : slot.start;
    const startMinutes = useStart.hours * 60 + useStart.minutes;
    const useEnd = endOk && minutesOf(endParam!) > startMinutes ? timeToPicker(endParam)! : endAfter(startMinutes);
    return {
        title: '',
        date: dateParam && DATE_RE.test(dateParam) ? dateParam : slot.date,
        start: useStart,
        end: useEnd,
        building: room?.building ?? null,
        roomId: room?.id ?? null,
        link: '',
        participants: [],
        agenda: '',
        reminder: true,
        attendanceMethod: 'None',
        windowMinutes: 15,
        requireLocation: true,
        radius: 100,
    };
}

function toInput(v: Values): MeetingInput {
    const isStatic = v.attendanceMethod === 'Static QR';
    return {
        title: v.title,
        date: v.date,
        start: pickerToTime(v.start),
        end: pickerToTime(v.end),
        roomId: v.roomId,
        link: v.link,
        participantIds: v.participants,
        agenda: v.agenda,
        reminder: v.reminder,
        attendanceMethod: v.attendanceMethod,
        windowMinutes: isStatic ? (v.windowMinutes ?? NaN) : (v.windowMinutes ?? 15),
        requireLocation: v.requireLocation && v.roomId !== null,
        buildingRadius: v.requireLocation && v.roomId !== null ? (v.radius ?? NaN) : (v.radius ?? 100),
    };
}

const endAfter = (startMin: number): TimeOfDay => timeToPicker(timeFromMinutes(Math.min(startMin + 60, 24 * 60 - 1)))!;

interface BodyProps {
    user: Person;
    rooms: Room[];
    people: Person[];
    existing: MeetingDetail | null;
}

function FormBody({ user, rooms, people, existing }: BodyProps) {
    const navigate = useNavigate();
    const notify = useNotify();
    const [params] = useSearchParams();
    const now = useNow(30_000);
    const isEdit = !!existing;
    const isDraft = existing?.meeting.status === 'Draft';
    const canDraft = !isEdit || isDraft;

    const initial = useMemo(() => initialValues(existing, rooms, people, user, params, new Date()), []); // eslint-disable-line react-hooks/exhaustive-deps
    const [v, setV] = useState<Values>(initial);
    const initialJson = useRef(JSON.stringify(initial));
    const saved = useRef(false);

    const [viewMode, setViewMode] = useState<ViewMode>('form');
    const [attempt, setAttempt] = useState<Attempt>(null);
    const [touched, setTouched] = useState<Partial<Record<MeetingField, boolean>>>({});
    const [serverErrors, setServerErrors] = useState<FieldErrors<MeetingField>>({});
    const [conflicts, setConflicts] = useState<MeetingSummary[] | null>(null);
    const [banner, setBanner] = useState<string | null>(null);
    const [pending, setPending] = useState<Attempt>(null);
    const [cancelling, setCancelling] = useState(false);
    const saving = pending !== null;

    const touch = (k: MeetingField) => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
    const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
        setV((p) => ({ ...p, [key]: value }));
        setServerErrors({});
        setBanner(null);
        if (key === 'date' || key === 'start' || key === 'end' || key === 'roomId') setConflicts(null);
    };

    // Warn before a reload or tab close would throw away typed changes.
    const dirty = JSON.stringify(v) !== initialJson.current;
    useEffect(() => {
        if (!dirty) return undefined;
        const handler = (e: BeforeUnloadEvent) => { if (!saved.current) { e.preventDefault(); e.returnValue = ''; } };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, [dirty]);

    const selectablePeople = useMemo(() => people.filter((p) => p.id !== user.id && p.status !== 'Suspended'), [people, user.id]);
    const peopleDs = useArrayDataSource<Person, number, unknown>({ items: selectablePeople }, [selectablePeople]);

    const buildingItems = useMemo(() => Array.from(new Set(rooms.filter((r) => r.active).map((r) => r.building))).sort().map((b) => ({ id: b, name: b })), [rooms]);
    const buildingDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({ items: buildingItems }, [buildingItems]);

    const bookings = useLiveQuery(() => api.listBookings({ date: v.date! }), [v.date], { enabled: !!v.date });
    const startMin = v.start ? v.start.hours * 60 + v.start.minutes : null;
    const endMin = v.end ? v.end.hours * 60 + v.end.minutes : null;
    const slotSet = !!v.date && startMin !== null && endMin !== null && endMin > startMin;

    const roomOptions = useMemo<RoomOption[]>(() => {
        if (!v.building) return [];
        return rooms
            .filter((r) => r.active && r.building === v.building)
            .map((r) => ({
                ...r,
                conflict: slotSet ? (bookings.data ?? []).find((b) => b.roomId === r.id && b.meetingId !== existing?.meeting.id && overlaps(startMin!, endMin!, minutesOf(b.start), minutesOf(b.end))) : undefined,
            }))
            .sort((a, b) => Number(!!a.conflict) - Number(!!b.conflict) || a.name.localeCompare(b.name));
    }, [rooms, v.building, slotSet, startMin, endMin, bookings.data, existing?.meeting.id]);
    const roomDs = useArrayDataSource<RoomOption, number, unknown>({ items: roomOptions }, [roomOptions]);

    const room = rooms.find((r) => r.id === v.roomId) ?? null;
    const selectedConflict = roomOptions.find((r) => r.id === v.roomId)?.conflict;
    const input = toInput(v);

    // Which rules apply depends on what the person is trying to do.
    const mode = attempt ?? 'publish';
    const found = validateMeeting(input, { now, room, draft: mode === 'draft' });
    if (mode === 'publish' && selectedConflict && !found.room) found.room = `${room?.name} is booked ${selectedConflict.start}-${selectedConflict.end} on ${formatDate(v.date!)}.`;
    const visible: FieldErrors<MeetingField> = {};
    (Object.keys(found) as MeetingField[]).forEach((k) => { if (attempt || touched[k]) visible[k] = found[k]; });
    const errors: FieldErrors<MeetingField> = { ...visible, ...serverErrors };
    const errorCount = Object.values(errors).filter(Boolean).length;

    const chooseRoom = (roomId: number | null) => {
        const r = rooms.find((x) => x.id === roomId);
        setV((p) => ({ ...p, roomId, building: r ? r.building : p.building }));
        setServerErrors({});
        setConflicts(null);
        touch('room');
    };

    const changeStart = (t: TimeOfDay | null) => {
        touch('start');
        setServerErrors({});
        setConflicts(null);
        setV((p) => {
            if (!t) return { ...p, start: null };
            const s = t.hours * 60 + t.minutes;
            const e = p.end ? p.end.hours * 60 + p.end.minutes : null;
            return { ...p, start: t, end: e !== null && e > s ? p.end : endAfter(s) };
        });
    };

    const submit = async (mode: 'publish' | 'draft') => {
        setAttempt(mode);
        setBanner(null);
        setConflicts(null);
        const found = validateMeeting(input, { now: new Date(), room, draft: mode === 'draft' });
        if (mode === 'publish' && selectedConflict) found.room = found.room ?? 'That room is already booked at this time.';
        if (Object.keys(found).length) {
            document.getElementById('form-summary')?.focus();
            return;
        }
        setPending(mode);
        try {
            const m = await api.saveMeeting(input, { id: existing?.meeting.id, draft: mode === 'draft' });
            saved.current = true;
            const others = m.participantIds.length - 1;
            notify.success(
                mode === 'draft' ? 'Draft saved. Only you can see it until you publish it.'
                    : isDraft ? 'Meeting published.'
                    : isEdit ? 'Meeting updated.'
                    : others > 0 ? `Meeting created. ${others} ${others === 1 ? 'person' : 'people'} will see it on their dashboard.` : 'Meeting created.',
            );
            navigate(`/meetings/${m.id}`);
        } catch (e) {
            setPending(null);
            if (isApiError(e) && e.code === 'VALIDATION') setServerErrors((e.details ?? {}) as FieldErrors<MeetingField>);
            else if (isApiError(e) && e.code === 'CONFLICT') setConflicts((e.details ?? []) as MeetingSummary[]);
            else setBanner(errorMessage(e));
            document.getElementById('form-summary')?.focus();
        }
    };

    const totalPeople = v.participants.length + 1;
    const overCapacity = !!room && totalPeople > room.capacity;
    const availableCount = roomOptions.filter((r) => !r.conflict).length;
    const qr = v.attendanceMethod !== 'None';
    const locationOn = v.requireLocation && !!room;
    const backPath = isEdit ? `/meetings/${existing!.meeting.id}` : '/meetings';

    const title = isEdit ? (isDraft ? 'Edit draft' : 'Edit meeting') : 'New meeting';
    const subtitle = isDraft ? 'Drafts are only visible to you until you publish them.' : isEdit ? 'Participants see your changes as soon as you save.' : 'Participants will see the meeting on their dashboard once you create it.';

    return (
        <>
            <PageHeader title={ title } subtitle={ subtitle } backTo={ { label: isEdit ? 'Meeting details' : 'Meetings', path: backPath } } />

            <div className="form-alerts" id="form-summary" tabIndex={ -1 } aria-live="polite" role="status">
                {errorCount > 0 && <ErrorAlertLine>Fix the {errorCount} highlighted {errorCount === 1 ? 'field' : 'fields'} to continue.</ErrorAlertLine>}
                {conflicts && (
                    <WarningAlertLine>
                        {room?.name ?? 'The room'} is already booked at that time:
                        <ul className="conflict-list">
                            {conflicts.map((c) => <li key={ c.id }>{c.title}, {formatDate(c.date)} {c.start}-{c.end}</li>)}
                        </ul>
                        Pick another room or time.
                    </WarningAlertLine>
                )}
                {banner && <ErrorAlertLine onClose={ () => setBanner(null) }>{banner} Your changes are kept on this page.</ErrorAlertLine>}
            </div>

            <div className="view-switch" role="group" aria-label="Form view">
                <Button caption="Form view" fill={ viewMode === 'form' ? 'solid' : 'outline' } color="primary" size="36" rawProps={ { 'aria-pressed': viewMode === 'form' } } onClick={ () => setViewMode('form') } />
                <Button caption="Room finder" fill={ viewMode === 'room-finder' ? 'solid' : 'outline' } color="primary" size="36" rawProps={ { 'aria-pressed': viewMode === 'room-finder' } } onClick={ () => setViewMode('room-finder') } />
            </div>

            {viewMode === 'room-finder' && (
                <>
                    <RoomFinder
                        rooms={ rooms }
                        building={ v.building }
                        date={ v.date }
                        start={ v.start }
                        end={ v.end }
                        attendees={ totalPeople }
                        selectedRoomId={ v.roomId }
                        excludeMeetingId={ existing?.meeting.id }
                        onBuildingChange={ (b) => setV((p) => ({ ...p, building: b, roomId: p.roomId !== null && rooms.find((r) => r.id === p.roomId)?.building !== b ? null : p.roomId })) }
                        onDateChange={ (d) => { set('date')(d); touch('date'); } }
                        onTimeChange={ (s, e) => { setV((p) => ({ ...p, start: s, end: e })); setConflicts(null); touch('start'); touch('end'); } }
                        onBook={ (roomId) => { chooseRoom(roomId); setViewMode('form'); } }
                        onPick={ (roomId, date, s, e) => { setV((p) => ({ ...p, roomId, building: rooms.find((r) => r.id === roomId)?.building ?? p.building, date, start: s, end: e })); setConflicts(null); } }
                    />
                    <FormActions align="end"><Button caption="Back to form" color="primary" onClick={ () => setViewMode('form') } /></FormActions>
                </>
            )}

            {viewMode === 'form' && (
                <form className="grid grid--form" onSubmit={ (e) => { e.preventDefault(); submit('publish'); } } noValidate aria-busy={ saving }>
                    <div className="stack">
                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__body card__body--lg">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Details</Text>
                                <Field label="Title" htmlFor="m-title" required error={ errors.title }>
                                    <TextInput id="m-title" value={ v.title } onValueChange={ (x) => set('title')(x ?? '') } onBlur={ () => touch('title') } placeholder="e.g. Sprint planning" isInvalid={ !!errors.title } isDisabled={ saving } maxLength={ 80 } />
                                </Field>
                                <Field label="Agenda" htmlFor="m-agenda" optional>
                                    <TextArea id="m-agenda" value={ v.agenda } onValueChange={ (x) => set('agenda')(x ?? '') } placeholder="What should people prepare? What will you decide?" rows={ 4 } isDisabled={ saving } maxLength={ 500 } />
                                </Field>
                            </div>
                        </Panel>

                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__body card__body--lg">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>When and where</Text>
                                {/* Same two columns as Building and Room below: Date on the left, Start and End sharing the right. */}
                                <div className="form-grid">
                                    <Field label="Date" htmlFor="m-date" required error={ errors.date }>
                                        <DatePicker id="m-date" value={ v.date } onValueChange={ (d) => { set('date')(d); touch('date'); } } format="MMM D, YYYY" isInvalid={ !!errors.date } isDisabled={ saving } placeholder="Select date" />
                                    </Field>
                                    <div className="form-grid form-grid--pair">
                                        <Field label="Start" htmlFor="m-start" required error={ errors.start }>
                                            <TimePicker id="m-start" value={ v.start } onValueChange={ changeStart } format={ 24 } minutesStep={ 15 } isInvalid={ !!errors.start } isDisabled={ saving } />
                                        </Field>
                                        <Field label="End" htmlFor="m-end" required error={ errors.end }>
                                            <TimePicker id="m-end" value={ v.end } onValueChange={ (t) => { set('end')(t); touch('end'); } } format={ 24 } minutesStep={ 15 } isInvalid={ !!errors.end } isDisabled={ saving } />
                                        </Field>
                                    </div>
                                </div>

                                <div className="form-grid">
                                    <Field label="Building" htmlFor="m-building" optional hint="Leave empty for an online-only meeting.">
                                        <PickerInput<{ id: string; name: string }, string>
                                            dataSource={ buildingDs }
                                            value={ v.building as string }
                                            onValueChange={ (b) => {
                                                set('building')(b ?? null);
                                                if (room && room.building !== b) chooseRoom(null);
                                            } }
                                            selectionMode="single"
                                            valueType="id"
                                            getName={ (b) => b.name }
                                            entityName="building"
                                            placeholder="Select building"
                                            isDisabled={ saving }
                                            rawProps={ { input: { id: 'm-building' } } }
                                        />
                                    </Field>
                                    <Field
                                        label="Room"
                                        htmlFor="m-room"
                                        optional
                                        error={ errors.room }
                                        info={ v.building && slotSet ? `${availableCount} available, ${roomOptions.length - availableCount} booked at this time` : undefined }
                                        hint={ !v.building ? 'Choose a building to see its rooms.' : roomOptions.length === 0 ? 'This building has no rooms you can book.' : undefined }
                                    >
                                        <PickerInput<RoomOption, number>
                                            dataSource={ roomDs }
                                            value={ v.roomId as number }
                                            onValueChange={ (id) => chooseRoom(id ?? null) }
                                            selectionMode="single"
                                            valueType="id"
                                            getName={ (r) => (r.conflict ? `${r.name} (booked ${r.conflict.start}-${r.conflict.end})` : `${r.name} (${r.capacity} seats)`) }
                                            getRowOptions={ (r) => ({ isDisabled: !!r.conflict }) }
                                            entityName="room"
                                            placeholder={ v.building ? 'Select room' : 'Select a building first' }
                                            isDisabled={ saving || !v.building || roomOptions.length === 0 }
                                            isInvalid={ !!errors.room }
                                            rawProps={ { input: { id: 'm-room' } } }
                                        />
                                    </Field>
                                </div>

                                <Field label="Online meeting link" htmlFor="m-link" optional error={ errors.link } hint="Use a link that starts with https://. Needed if there is no room.">
                                    <TextInput id="m-link" value={ v.link } onValueChange={ (x) => { set('link')(x ?? ''); } } onBlur={ () => touch('link') } placeholder="https://" isInvalid={ !!errors.link } isDisabled={ saving } />
                                </Field>
                            </div>
                        </Panel>

                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__body card__body--lg">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>People</Text>
                                <Field label="Participants" htmlFor="m-people" optional info="You are added automatically. Participants see the meeting on their dashboard.">
                                    <PickerInput<Person, number>
                                        dataSource={ peopleDs }
                                        value={ v.participants }
                                        onValueChange={ (x) => set('participants')(x ?? []) }
                                        selectionMode="multi"
                                        valueType="id"
                                        getName={ (p) => p.name }
                                        entityName="participant"
                                        placeholder="Add people"
                                        isDisabled={ saving }
                                        rawProps={ { input: { id: 'm-people' } } }
                                    />
                                </Field>
                                <Switch label="Show a reminder 15 minutes before" value={ v.reminder } onValueChange={ set('reminder') } isDisabled={ saving } />
                            </div>
                        </Panel>

                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__body card__body--lg">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Attendance</Text>
                                <Field label="Attendance tracking method" required>
                                    <MultiSwitch<AttendanceMethod>
                                        size="36"
                                        value={ v.attendanceMethod }
                                        onValueChange={ set('attendanceMethod') }
                                        items={ [
                                            { id: 'None', caption: 'None', isDisabled: saving },
                                            { id: 'Static QR', caption: 'Static QR', isDisabled: saving },
                                            { id: 'Dynamic QR', caption: 'Dynamic QR', isDisabled: saving },
                                        ] }
                                        rawProps={ { role: 'group', 'aria-label': 'Attendance tracking method' } }
                                    />
                                </Field>

                                {v.attendanceMethod === 'Static QR' && (
                                    <>
                                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">One QR code that participants scan once to mark their attendance. Simple, and works well for short meetings.</Text>
                                        <Field label="Scan window (minutes)" htmlFor="m-window" required error={ errors.window } hint="Scans are accepted this many minutes before and after the start time.">
                                            <NumericInput id="m-window" value={ v.windowMinutes } onValueChange={ set('windowMinutes') } min={ 1 } max={ 120 } isInvalid={ !!errors.window } isDisabled={ saving } />
                                        </Field>
                                    </>
                                )}
                                {v.attendanceMethod === 'Dynamic QR' && (
                                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">You open an entry and an exit session during the meeting. The code changes every few seconds, so only people in the room can scan it.</Text>
                                )}

                                {qr && (
                                    <>
                                        <div className="form-hint-row">
                                            <Switch label="Check that participants are at the building" value={ locationOn } onValueChange={ set('requireLocation') } isDisabled={ saving || !room } />
                                            <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                                                {room ? `Scans are compared with the location of ${room.building}. People outside the radius are flagged for your review.` : 'Select a room to check scans against its building.'}
                                            </Text>
                                        </div>
                                        {locationOn && (
                                            <Field label="Allowed distance (metres)" htmlFor="m-radius" required error={ errors.radius }>
                                                <NumericInput id="m-radius" value={ v.radius } onValueChange={ set('radius') } min={ 10 } max={ 2000 } step={ 10 } isInvalid={ !!errors.radius } isDisabled={ saving } />
                                            </Field>
                                        )}
                                    </>
                                )}
                            </div>
                        </Panel>
                    </div>

                    <aside className="stack">
                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__body">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Summary</Text>
                                <div className="summary"><CalendarIcon /><Text size="none" fontSize="14" lineHeight="18">{v.date ? formatDate(v.date, { year: true }) : 'Date not set'}</Text></div>
                                <div className="summary"><ClockIcon /><Text size="none" fontSize="14" lineHeight="18">{pickerToTime(v.start) ?? '--:--'} - {pickerToTime(v.end) ?? '--:--'}</Text></div>
                                <div className="summary"><LocationIcon /><Text size="none" fontSize="14" lineHeight="18">{room ? `${room.name}, ${room.building}` : v.link.trim() ? 'Online meeting' : 'No room or link yet'}</Text></div>
                                <div className="summary"><GroupIcon /><Text size="none" fontSize="14" lineHeight="18">{totalPeople} {totalPeople === 1 ? 'person' : 'people'} including you</Text></div>
                                {overCapacity && <WarningAlertLine size="36">{room!.name} seats {room!.capacity}. You have invited {totalPeople}.</WarningAlertLine>}
                            </div>
                        </Panel>
                    </aside>

                    <div className="grid__full">
                        <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' } }>
                            <div>
                                {isEdit && (isDraft || existing!.meeting.status === 'Scheduled') && (
                                    <Button caption={ isDraft ? 'Discard draft' : 'Cancel meeting' } color="critical" fill="outline" isDisabled={ saving } onClick={ () => setCancelling(true) } />
                                )}
                            </div>
                            <FormActions align="end">
                                <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ saving } onClick={ () => navigate(backPath) } />
                                {canDraft && (
                                    <Button caption={ pending === 'draft' ? 'Saving draft...' : 'Save as draft' } fill="outline" color="primary" isDisabled={ saving } onClick={ () => submit('draft') } />
                                )}
                                <SubmitButton pending={ pending === 'publish' } isDisabled={ saving } caption={ isDraft ? 'Publish meeting' : isEdit ? 'Save changes' : 'Create meeting' } pendingCaption={ isDraft ? 'Publishing...' : 'Saving...' } onClick={ () => submit('publish') } />
                            </FormActions>
                        </div>
                    </div>
                </form>
            )}

            {cancelling && existing && (
                <CancelMeetingDialog
                    meeting={ existing.meeting }
                    room={ existing.room }
                    onClose={ () => setCancelling(false) }
                    onDone={ () => { saved.current = true; setCancelling(false); notify.success(isDraft ? 'Draft discarded.' : 'Meeting cancelled.'); navigate('/meetings'); } }
                />
            )}
        </>
    );
}

export function MeetingForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const { user } = useCurrentUser();
    const now = useNow(30_000);
    const isEdit = !!id;

    const refs = useLiveQuery(() => Promise.all([api.listRooms(), api.listPeople()]), []);
    const existing = useLiveQuery(() => api.getMeeting(Number(id)), [id, user.id], { enabled: isEdit });

    const denied = (title: string, description: string, back: string, backLabel: string) => (
        <AppShell>
            <PageHeader title={ title } backTo={ { label: backLabel, path: back } } />
            <EmptyState icon={ ErrorIcon } title={ title } description={ description } actionLabel={ backLabel } onAction={ () => navigate(back) } />
        </AppShell>
    );

    if (!isEdit && !canCreateMeeting(user)) {
        return denied('Access denied', user.role === 'Admin' ? 'Administrators can view meetings but cannot create them. Switch to an employee account to schedule a meeting.' : 'Only employees can create meetings.', '/dashboard', 'Back to dashboard');
    }

    if (isEdit && existing.error && !existing.data) {
        const missing = existing.error.code === 'NOT_FOUND' || existing.error.code === 'FORBIDDEN';
        if (missing) return denied('Meeting not found', 'This meeting may have been deleted, or you may not have access to it.', '/meetings', 'Back to meetings');
    }

    const failed = refs.error ?? (isEdit ? existing.error : undefined);
    if (failed && (!refs.data || (isEdit && !existing.data))) {
        return (
            <AppShell>
                <ErrorState icon={ ErrorIcon } title="We couldn't load the form" description={ failed.message } reference={ failed.reference } onRetry={ () => { refs.reload(); if (isEdit) existing.reload(); } } />
            </AppShell>
        );
    }

    if (!refs.data || (isEdit && !existing.data)) {
        return (
            <AppShell>
                <PageHeader title={ isEdit ? 'Edit meeting' : 'New meeting' } backTo={ { label: 'Meetings', path: '/meetings' } } />
                <div className="grid grid--form" role="status" aria-busy="true" aria-label="Loading form">
                    <SkeletonCard lines={ 8 } />
                    <SkeletonCard lines={ 4 } />
                </div>
            </AppShell>
        );
    }

    if (isEdit && existing.data) {
        const flags = meetingFlags(existing.data.meeting, user, now);
        if (!flags.canEdit) {
            const hosted = existing.data.meeting.host === user.id;
            return denied(
                hosted ? 'This meeting can no longer be edited' : 'Access denied',
                hosted ? 'Meetings that have started, finished or been cancelled cannot be changed.' : user.role === 'Admin' ? 'Administrators have read-only access to meetings.' : 'Only the meeting host can edit it.',
                `/meetings/${existing.data.meeting.id}`,
                'Back to meeting',
            );
        }
    }

    const [rooms, people] = refs.data;
    return <AppShell><FormBody key={ existing.data?.meeting.id ?? 'new' } user={ user } rooms={ rooms } people={ people } existing={ isEdit ? existing.data ?? null : null } /></AppShell>;
}
