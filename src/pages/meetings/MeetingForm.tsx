import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useArrayDataSource } from '@epam/uui-core';
import {
    Button, Checkbox, DatePicker, ErrorAlert, MultiSwitch, Panel, PickerInput, SuccessAlert, Switch, Text, TextArea, TextInput, TimePicker,
} from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { DemoBar, useDemoState } from '../../ui/DemoBar';
import { Dialog } from '../../ui/Dialog';
import { EmptyState } from '../../ui/States';
import { Field, FormActions, SubmitButton } from '../../ui/FormKit';
import { MEETING_FORM_STATES } from '../../screens';
import { AttendanceMethod, Person, Room, meetingById, meetings, people, roomById, rooms } from '../../data';
import { canCreateMeeting, getMeetingPermissions } from '../../utils/permissions';
import { CalendarIcon, ClockIcon, ErrorIcon, GroupIcon, LocationIcon } from '../../icons';
import { RoomFinder } from './RoomFinder';

type Time = { hours: number; minutes: number } | null;
interface Values {
    title: string;
    date: string | null;
    start: Time;
    end: Time;
    building: string | null;
    roomId: number | null;
    participants: number[];
    agenda: string;
    repeat: string;
    link: string;
    reminder: boolean;
    attendanceMethod: AttendanceMethod;
    requireLocationValidation: boolean;
}

const blank: Values = { title: '', date: null, start: null, end: null, building: null, roomId: null, participants: [], agenda: '', repeat: 'none', link: '', reminder: true, attendanceMethod: 'None', requireLocationValidation: false };
const filled: Values = {
    title: 'Design review: booking flow', date: '2026-12-23', start: { hours: 11, minutes: 0 }, end: { hours: 12, minutes: 0 },
    building: 'HQ North', roomId: 2, participants: [3, 6, 7, 1], agenda: 'Walk through the room-booking flow, collect feedback and agree the next steps.', repeat: 'none',
    link: 'https://teams.epam.com/l/meetup-join/design-review', reminder: true,
    attendanceMethod: 'Static QR', requireLocationValidation: true,
};
const presets: Record<string, Values> = {
    empty: blank,
    filled,
    errors: { ...blank, date: '2026-12-20', start: { hours: 14, minutes: 0 }, end: { hours: 13, minutes: 0 }, link: 'epam.com/join' },
    saving: filled, saved: filled, error: filled,
};

const formatDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Date not set');
const formatTime = (t: Time) => (t ? `${String(t.hours).padStart(2, '0')}:${String(t.minutes).padStart(2, '0')}` : '--:--');
type ViewMode = 'form' | 'room-finder' | 'scheduler';

export function MeetingForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = !!id;
    const [state, setState] = useDemoState(MEETING_FORM_STATES);
    const [v, setV] = useState<Values>(blank);
    const [showCancelDialog, setShowCancelDialog] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>('form');
    const set = <K extends keyof Values>(key: K) => (value: Values[K]) => setV((prev) => ({ ...prev, [key]: value }));

    useEffect(() => { setV(presets[state]); }, [state]);

    // Check permissions
    const userCanCreate = canCreateMeeting();
    const meeting = isEdit && id ? meetingById(Number(id)) : null;
    const permissions = meeting ? getMeetingPermissions(meeting) : null;
    const canEdit = isEdit ? (permissions?.canEditMeeting ?? false) : userCanCreate;

    // Redirect if no permission
    if (!canEdit) {
        return (
            <AppShell>
                <PageHeader
                    title="Access Denied"
                    backTo={ { label: 'Dashboard', path: '/dashboard' } }
                />
                <EmptyState
                    icon={ ErrorIcon }
                    title="Access Denied"
                    description={ isEdit ? "You don't have permission to edit this meeting. Only the meeting creator can edit it." : "Only employees can create meetings." }
                    actionLabel="Back to Dashboard"
                    onAction={ () => navigate('/dashboard') }
                />
                <DemoBar options={ MEETING_FORM_STATES } value={ state } onChange={ setState } />
            </AppShell>
        );
    }

    const peopleDs = useArrayDataSource<Person, number, unknown>({ items: people.filter((p) => p.status !== 'Suspended') }, []);

    // Get unique buildings from rooms
    const buildings = useMemo(() => Array.from(new Set(rooms.map((r) => r.building))).sort(), []);

    const buildingItems = useMemo(() => buildings.map((b) => ({ id: b, name: b })), [buildings]);
    const buildingsDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({ items: buildingItems }, [buildingItems]);

    // Check room availability based on date and time
    const isRoomAvailable = (room: Room, date: string | null, start: Time, end: Time): boolean => {
        if (!date || !start || !end) return true; // Can't determine availability without time

        const bookedMeetings = meetings.filter((m) => m.roomId === room.id && m.date === formatDate(date) && m.status !== 'Cancelled');

        for (const meeting of bookedMeetings) {
            const meetingStart = meeting.start.split(':').map(Number);
            const meetingEnd = meeting.end.split(':').map(Number);
            const meetingStartMin = meetingStart[0] * 60 + meetingStart[1];
            const meetingEndMin = meetingEnd[0] * 60 + meetingEnd[1];
            const requestStartMin = start.hours * 60 + start.minutes;
            const requestEndMin = end.hours * 60 + end.minutes;

            // Check for overlap
            if (requestStartMin < meetingEndMin && requestEndMin > meetingStartMin) {
                return false;
            }
        }
        return true;
    };

    // Filter available rooms based on selected building and time
    const availableRooms = useMemo(() => {
        if (!v.building) return [];
        const filtered = rooms
            .filter((r) => r.building === v.building && r.status !== 'Maintenance')
            .map((r) => ({
                ...r,
                isAvailable: isRoomAvailable(r, v.date, v.start, v.end),
            }))
            .sort((a, b) => (b.isAvailable ? 1 : 0) - (a.isAvailable ? 1 : 0)); // Available rooms first
        return filtered;
    }, [v.building, v.date, v.start, v.end]);

    const roomsDs = useArrayDataSource({
        items: availableRooms,
        getId: (room: any) => room.id,
    }, [availableRooms]);

    const saving = state === 'saving';
    const showErrors = state === 'errors';

    const err = {
        title: showErrors ? 'Enter a meeting title so people know what it is about.' : undefined,
        date: showErrors ? 'Choose a date that is today or later.' : undefined,
        end: showErrors ? 'The end time must be after the start time.' : undefined,
        building: showErrors ? 'Select a building for the meeting.' : undefined,
        room: showErrors ? 'Select a room from the available options.' : undefined,
        link: showErrors ? 'Enter a valid link that starts with https://.' : undefined,
    };

    const handleRoomSelect = (roomId: number) => {
        const room = rooms.find(r => r.id === roomId);
        set('roomId')(roomId);
        if (room) {
            set('building')(room.building);
        }
        setViewMode('form');
    };

    return (
        <AppShell>
            <PageHeader
                title={ isEdit ? 'Edit meeting' : 'New meeting' }
                subtitle={ isEdit ? 'Changes are sent to participants when you save.' : 'Invitations are sent when you create the meeting.' }
                backTo={ { label: 'Meetings', path: '/meetings' } }
            />

            <div className="form-alerts">
                {state === 'saved' && (
                    <SuccessAlert actions={ [{ name: 'VIEW MEETING', action: () => navigate('/meetings/102') }] } onClose={ () => setState('filled') }>
                        <Text size="none" fontSize="14" lineHeight="18">Meeting saved. {v.participants.length > 0 ? `Invitations were sent to ${v.participants.length} people.` : 'Meeting created successfully.'}</Text>
                    </SuccessAlert>
                )}
                {state === 'error' && (
                    <ErrorAlert actions={ [{ name: 'TRY AGAIN', action: () => setState('saving') }] } onClose={ () => setState('filled') }>
                        <Text size="none" fontSize="14" lineHeight="18">We could not save your meeting. Your changes are kept on this page.</Text>
                    </ErrorAlert>
                )}
                {showErrors && (
                    <ErrorAlert>
                        <Text size="none" fontSize="14" lineHeight="18">Fix the {Object.values(err).filter(Boolean).length} highlighted fields to continue.</Text>
                    </ErrorAlert>
                )}
            </div>

            {/* View mode switcher */}
            {!isEdit && (
                <div style={{ marginBottom: '24px', display: 'flex', gap: '12px' }}>
                    <Button
                        caption="Form View"
                        fill={viewMode === 'form' ? 'solid' : 'outline'}
                        color="primary"
                        size="36"
                        onClick={() => setViewMode('form')}
                    />
                    <Button
                        caption="Room Finder"
                        fill={viewMode === 'room-finder' ? 'solid' : 'outline'}
                        color="primary"
                        size="36"
                        onClick={() => setViewMode('room-finder')}
                    />
                </div>
            )}

            {viewMode === 'room-finder' && (
                <RoomFinder
                    selectedOffice={v.building}
                    selectedDate={v.date}
                    startTime={v.start}
                    endTime={v.end}
                    capacity={1}
                    duration={v.start && v.end ? (v.end.hours * 60 + v.end.minutes - v.start.hours * 60 - v.start.minutes) / 60 : 0}
                    invitees={v.participants}
                    onOfficeChange={(office) => set('building')(office)}
                    onRoomSelect={handleRoomSelect}
                    onDurationChange={(dur) => {
                        if (v.start) {
                            const totalMinutes = dur * 60;
                            const endMinutes = v.start.hours * 60 + v.start.minutes + totalMinutes;
                            set('end')({ hours: Math.floor(endMinutes / 60), minutes: endMinutes % 60 });
                        }
                    }}
                    onDateChange={(date) => set('date')(date)}
                    onStartTimeChange={(time) => set('start')(time)}
                    onEndTimeChange={(time) => set('end')(time)}
                    selectedRoomId={v.roomId}
                />
            )}

            {viewMode === 'form' && (
            <form className="grid grid--form" onSubmit={ (e) => e.preventDefault() } noValidate>
                <Panel background="surface-main" shadow cx="card">
                    <div className="card__body card__body--lg">
                        <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Details</Text>
                        <Field label="Title" htmlFor="m-title" required error={ err.title }>
                            <TextInput id="m-title" value={ v.title } onValueChange={ (x) => set('title')(x ?? '') } placeholder="e.g. Sprint planning" isInvalid={ !!err.title } isDisabled={ saving } maxLength={ 80 } />
                        </Field>

                        <div className="form-grid form-grid--3">
                            <Field label="Date" htmlFor="m-date" required error={ err.date }>
                                <DatePicker id="m-date" value={ v.date } onValueChange={ set('date') } format="MMM D, YYYY" isInvalid={ !!err.date } isDisabled={ saving } placeholder="Select date" />
                            </Field>
                            <Field label="Start" required>
                                <TimePicker value={ v.start } onValueChange={ set('start') } format={ 24 } minutesStep={ 15 } isDisabled={ saving } />
                            </Field>
                            <Field label="End" required error={ err.end }>
                                <TimePicker value={ v.end } onValueChange={ set('end') } format={ 24 } minutesStep={ 15 } isInvalid={ !!err.end } isDisabled={ saving } />
                            </Field>
                        </div>

                        <Field label="Building" htmlFor="m-building" required error={ err.building }>
                            <PickerInput<{ id: string; name: string }, string>
                                dataSource={ buildingsDs }
                                value={ v.building as any }
                                onValueChange={ (building) => { set('building')(building ?? null); set('roomId')(null); } }
                                selectionMode="single"
                                valueType="id"
                                getName={ (b) => b.name }
                                entityName="building"
                                placeholder="Select building"
                                isDisabled={ saving }
                                isInvalid={ !!err.building }
                                rawProps={ { input: { id: 'm-building' } } }
                            />
                        </Field>

                        {v.building && availableRooms.length > 0 && (
                            <Field label="Room" htmlFor="m-room" required error={ err.room } info={ `${availableRooms.filter((r: any) => r.isAvailable).length} available, ${availableRooms.filter((r: any) => !r.isAvailable).length} booked` }>
                                <PickerInput
                                    dataSource={ roomsDs }
                                    value={ v.roomId }
                                    onValueChange={ set('roomId') }
                                    selectionMode="single"
                                    valueType="id"
                                    getName={ (r: any) => r?.name || '' }
                                    entityName="room"
                                    placeholder="Select room"
                                    isDisabled={ saving }
                                    isInvalid={ !!err.room }
                                    rawProps={ { input: { id: 'm-room' } } }
                                />
                            </Field>
                        )}
                        {v.building && availableRooms.length === 0 && (
                            <Field label="Room" htmlFor="m-room" required error="No rooms available in this building at this time">
                                <TextInput id="m-room" value="" onValueChange={ () => {} } isDisabled placeholder="No rooms available" />
                            </Field>
                        )}

                        <Field label="Participants" htmlFor="m-people" optional info="People receive an invitation by email and in their dashboard.">
                            <PickerInput<Person, number>
                                dataSource={ peopleDs } value={ v.participants } onValueChange={ (x) => set('participants')(x ?? []) } selectionMode="multi" valueType="id"
                                getName={ (p) => p.name } entityName="participant" placeholder="Add people" isDisabled={ saving } rawProps={ { input: { id: 'm-people' } } }
                            />
                        </Field>

                        <Field label="Agenda" htmlFor="m-agenda" optional>
                            <TextArea id="m-agenda" value={ v.agenda } onValueChange={ (x) => set('agenda')(x ?? '') } placeholder="What should people prepare? What will you decide?" rows={ 4 } isDisabled={ saving } maxLength={ 500 } />
                        </Field>

                        <Field label="Notifications">
                            <Switch label="Remind everyone 15 minutes before" value={ v.reminder } onValueChange={ set('reminder') } isDisabled={ saving } />
                        </Field>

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
                            />
                        </Field>

                        {v.attendanceMethod === 'Static QR' && (
                            <>
                                <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                                    Generates a single QR code that participants scan once to mark their attendance. Best for simple attendance tracking.
                                </Text>

                                <Field label="Location validation">
                                    <Switch
                                        label="Require location validation for participants"
                                        value={ v.requireLocationValidation }
                                        onValueChange={ set('requireLocationValidation') }
                                        isDisabled={ saving }
                                    />
                                </Field>
                            </>
                        )}

                        {v.attendanceMethod === 'Dynamic QR' && (
                            <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                                Host controls entry and exit QR sessions. Codes rotate every 3 seconds for security. Provides detailed entry/exit tracking and requires host to manage the session.
                            </Text>
                        )}
                    </div>
                </Panel>

                <aside className="stack">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body">
                            <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Summary</Text>
                            <div className="summary"><CalendarIcon /><Text size="none" fontSize="14" lineHeight="18">{formatDate(v.date)}</Text></div>
                            <div className="summary"><ClockIcon /><Text size="none" fontSize="14" lineHeight="18">{formatTime(v.start)} - {formatTime(v.end)}</Text></div>
                            <div className="summary"><LocationIcon /><Text size="none" fontSize="14" lineHeight="18">
                                {v.roomId ? `${roomById(v.roomId)?.name}, ${v.building}` : v.building ? v.building : 'Online meeting'}
                            </Text></div>
                            <div className="summary"><GroupIcon /><Text size="none" fontSize="14" lineHeight="18">{v.participants.length} {v.participants.length === 1 ? 'participant' : 'participants'}</Text></div>
                        </div>
                    </Panel>
                </aside>

                <div className="grid__full">
                    {isEdit && permissions?.canDeleteMeeting ? (
                        <div style={ { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } }>
                            <Button caption="Cancel meeting" color="critical" fill="outline" isDisabled={ saving } onClick={ () => setShowCancelDialog(true) } />
                            <FormActions align="end">
                                <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ saving } onClick={ () => navigate('/meetings') } />
                                <Button caption="Save as draft" fill="outline" color="primary" isDisabled={ saving } />
                                <SubmitButton pending={ saving } caption="Save changes" pendingCaption="Saving..." onClick={ () => setState('saving') } />
                            </FormActions>
                        </div>
                    ) : (
                        <FormActions align="end">
                            <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ saving } onClick={ () => navigate('/meetings') } />
                            <Button caption="Save as draft" fill="outline" color="primary" isDisabled={ saving } />
                            <SubmitButton pending={ saving } caption={ isEdit ? 'Save changes' : 'Create meeting' } pendingCaption="Saving..." onClick={ () => setState('saving') } />
                        </FormActions>
                    )}
                </div>
            </form>
             )}

            {viewMode === 'form' && showCancelDialog && (
                <Dialog
                    title="Cancel this meeting?"
                    onClose={ () => setShowCancelDialog(false) }
                    footer={ (
                        <>
                            <Button caption="Keep meeting" fill="outline" color="secondary" onClick={ () => setShowCancelDialog(false) } />
                            <Button caption="Cancel meeting" color="critical" onClick={ () => { setShowCancelDialog(false); navigate('/dashboard'); } } />
                        </>
                    ) }
                >
                    <div className="stack">
                        <Text size="none" fontSize="14" lineHeight="24">
                            "{v.title || 'This meeting'}" will be cancelled for all {v.participants.length} participants and the room will be released. This cannot be undone.
                        </Text>
                        <Checkbox label="Notify participants" value onValueChange={ () => {} } />
                        <Field label="Note to participants" optional htmlFor="cancel-note">
                            <TextArea id="cancel-note" value="" onValueChange={ () => {} } placeholder="Explain why the meeting is cancelled" rows={ 3 } />
                        </Field>
                    </div>
                </Dialog>
            )}
            <DemoBar options={ MEETING_FORM_STATES } value={ state } onChange={ setState } />
        </AppShell>
    );
}
