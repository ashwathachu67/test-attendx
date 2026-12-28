import React, { useMemo, useState } from 'react';
import { useArrayDataSource } from '@epam/uui-core';
import { Badge, Button, DatePicker, NumericInput, Panel, PickerInput, Switch, Text, TextInput, TimePicker } from '@epam/uui';
import { api } from '../../api/client';
import type { Booking } from '../../api/client';
import { useLiveQuery } from '../../state/useLiveQuery';
import { DAY_END_HOUR, DAY_START_HOUR, equipmentOptions } from '../../domain/reference';
import { addDays, formatDate, minutesOf, overlaps, pickerToTime, todayStr } from '../../domain/time';
import type { TimeOfDay } from '../../domain/time';
import type { Room } from '../../domain/types';
import { LocationIcon } from '../../icons';
import { Field } from '../../ui/FormKit';
import { ErrorAlertLine } from '../../ui/Alerts';

interface RoomFinderProps {
    rooms: Room[];
    building: string | null;
    date: string | null;
    start: TimeOfDay | null;
    end: TimeOfDay | null;
    /** People who need a seat, host included. */
    attendees: number;
    selectedRoomId: number | null;
    /** The meeting being edited, so it does not block its own slot. */
    excludeMeetingId?: number;
    onBuildingChange: (building: string | null) => void;
    onDateChange: (date: string | null) => void;
    onTimeChange: (start: TimeOfDay | null, end: TimeOfDay | null) => void;
    /** "Book" on a result card: choose the room and go back to the form. */
    onBook: (roomId: number) => void;
    /** A slot dragged on the scheduler: choose room, date and time without leaving the finder. */
    onPick: (roomId: number, date: string, start: TimeOfDay, end: TimeOfDay) => void;
}

interface Drag { roomId: number; day: string; from: number; to: number }

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const timezone = (() => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
        return 'local time';
    }
})();

export function RoomFinder({ rooms, building, date, start, end, attendees, selectedRoomId, excludeMeetingId, onBuildingChange, onDateChange, onTimeChange, onBook, onPick }: RoomFinderProps) {
    const [search, setSearch] = useState('');
    const [minCapacity, setMinCapacity] = useState<number | null>(null);
    const [equipment, setEquipment] = useState<string[]>([]);
    const [workHoursOnly, setWorkHoursOnly] = useState(true);
    const [drag, setDrag] = useState<Drag | null>(null);

    const activeRooms = useMemo(() => rooms.filter((r) => r.active), [rooms]);
    const buildingItems = useMemo(() => Array.from(new Set(activeRooms.map((r) => r.building))).sort().map((b) => ({ id: b, name: b })), [activeRooms]);
    const buildingDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({ items: buildingItems }, [buildingItems]);
    const equipmentItems = useMemo(() => equipmentOptions.map((e) => ({ id: e, name: e })), []);
    const equipmentDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({ items: equipmentItems }, [equipmentItems]);

    // Four days starting at the chosen date.
    const days = useMemo(() => {
        const first = date ?? todayStr();
        return Array.from({ length: 4 }, (_, i) => { const d = addDays(first, i); return { date: d, label: formatDate(d) }; });
    }, [date]);

    const bookings = useLiveQuery(() => api.listBookings({ from: days[0].date }), [days[0].date]);
    const all: Booking[] = useMemo(() => (bookings.data ?? []).filter((b) => b.meetingId !== excludeMeetingId), [bookings.data, excludeMeetingId]);

    const hours = useMemo(() => {
        const from = workHoursOnly ? DAY_START_HOUR : 0;
        const to = workHoursOnly ? DAY_END_HOUR : 24;
        return Array.from({ length: to - from }, (_, i) => from + i);
    }, [workHoursOnly]);

    const startMin = start ? start.hours * 60 + start.minutes : null;
    const endMin = end ? end.hours * 60 + end.minutes : null;
    const slotSet = !!date && startMin !== null && endMin !== null && endMin > startMin;
    const duration = startMin !== null && endMin !== null && endMin > startMin ? endMin - startMin : null;

    const bookingsFor = (roomId: number, day: string) => all.filter((b) => b.roomId === roomId && b.date === day);
    const isBusy = (roomId: number, day: string, hour: number) => bookingsFor(roomId, day).some((b) => overlaps(hour * 60, hour * 60 + 60, minutesOf(b.start), minutesOf(b.end)));
    const slotConflict = (room: Room): Booking | undefined => (slotSet ? bookingsFor(room.id, date!).find((b) => overlaps(startMin!, endMin!, minutesOf(b.start), minutesOf(b.end))) : undefined);

    const results = useMemo(() => {
        if (!building) return [];
        return activeRooms
            .filter((r) => r.building === building)
            .filter((r) => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()))
            .filter((r) => (minCapacity === null || r.capacity >= minCapacity) && r.capacity >= attendees)
            .filter((r) => equipment.every((e) => r.equipment.includes(e)))
            .map((r) => ({ room: r, conflict: slotConflict(r) }))
            .sort((a, b) => Number(!!a.conflict) - Number(!!b.conflict) || a.room.name.localeCompare(b.room.name));
        // slotConflict closes over bookings and the chosen slot.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [building, activeRooms, search, minCapacity, attendees, equipment, all, date, startMin, endMin]);

    const gridRooms = results.map((r) => r.room);

    // --- drag to choose a free slot on a room's row ---
    const begin = (room: Room, day: string, hour: number) => { if (!isBusy(room.id, day, hour)) setDrag({ roomId: room.id, day, from: hour, to: hour }); };
    const extend = (room: Room, day: string, hour: number) => {
        if (!drag || drag.roomId !== room.id || drag.day !== day) return;
        const lo = Math.min(drag.from, hour);
        const hi = Math.max(drag.from, hour);
        for (let h = lo; h <= hi; h += 1) if (isBusy(room.id, day, h)) return; // never drag across a booking
        setDrag({ ...drag, to: hour });
    };
    const commit = () => {
        if (drag) {
            const lo = Math.min(drag.from, drag.to);
            const hi = Math.max(drag.from, drag.to) + 1;
            onPick(drag.roomId, drag.day, { hours: lo, minutes: 0 }, hi >= 24 ? { hours: 23, minutes: 59 } : { hours: hi, minutes: 0 });
        }
        setDrag(null);
    };

    const inSelection = (roomId: number, day: string, hour: number) => {
        if (drag) return drag.roomId === roomId && drag.day === day && hour >= Math.min(drag.from, drag.to) && hour <= Math.max(drag.from, drag.to);
        return slotSet && roomId === selectedRoomId && day === date && overlaps(hour * 60, hour * 60 + 60, startMin!, endMin!);
    };

    const setDuration = (minutes: number | null) => {
        if (startMin === null || !minutes || minutes < 15) return;
        const e = Math.min(startMin + minutes, 24 * 60 - 1);
        onTimeChange(start, { hours: Math.floor(e / 60), minutes: e % 60 });
    };

    const changeStart = (t: TimeOfDay | null) => {
        if (!t) return onTimeChange(null, end);
        const s = t.hours * 60 + t.minutes;
        const keep = endMin !== null && endMin > s;
        const e = keep ? end : { hours: Math.floor(Math.min(s + 60, 24 * 60 - 1) / 60), minutes: Math.min(s + 60, 24 * 60 - 1) % 60 };
        onTimeChange(t, e);
    };

    return (
        <div className="rf">
            <div className="rf__top">
                <div className="rf__filters">
                    <Panel background="surface-main" shadow>
                        <div className="rf__filters-body">
                            <Text size="36" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Find a meeting room</Text>
                            <Field label="Office" htmlFor="rf-office">
                                <PickerInput<{ id: string; name: string }, string>
                                    dataSource={ buildingDs } value={ building as string } onValueChange={ (b) => onBuildingChange(b ?? null) } selectionMode="single" valueType="id"
                                    getName={ (b) => b.name } entityName="office" placeholder="Select office" size="30" rawProps={ { input: { id: 'rf-office' } } }
                                />
                            </Field>
                            <Field label="Room name" htmlFor="rf-search">
                                <TextInput id="rf-search" value={ search } onValueChange={ (v) => setSearch(v ?? '') } placeholder="Type a room name" size="30" />
                            </Field>
                            <Field label="Date" htmlFor="rf-date">
                                <DatePicker id="rf-date" value={ date } onValueChange={ onDateChange } format="MMM D, YYYY" size="30" placeholder="Select date" />
                            </Field>
                            <div className="rf__time">
                                <Field label="Start" htmlFor="rf-start"><TimePicker id="rf-start" value={ start } onValueChange={ changeStart } format={ 24 } minutesStep={ 15 } size="30" /></Field>
                                <Field label="End" htmlFor="rf-end"><TimePicker id="rf-end" value={ end } onValueChange={ (t) => onTimeChange(start, t) } format={ 24 } minutesStep={ 15 } size="30" /></Field>
                            </div>
                            <Field label="Duration (minutes)" htmlFor="rf-duration">
                                <NumericInput id="rf-duration" value={ duration } onValueChange={ setDuration } min={ 15 } max={ 600 } step={ 15 } size="30" placeholder="e.g. 60" />
                            </Field>
                            <Field label="Minimum capacity" htmlFor="rf-cap" hint={ attendees > 1 ? `At least ${attendees} seats are needed for the invited people.` : undefined }>
                                <NumericInput id="rf-cap" value={ minCapacity } onValueChange={ setMinCapacity } min={ 1 } max={ 200 } size="30" placeholder="Any" />
                            </Field>
                            <Field label="Equipment" htmlFor="rf-equip">
                                <PickerInput<{ id: string; name: string }, string>
                                    dataSource={ equipmentDs } value={ equipment } onValueChange={ (e) => setEquipment(e ?? []) } selectionMode="multi" valueType="id"
                                    getName={ (e) => e.name } entityName="equipment" placeholder="Any equipment" size="30" rawProps={ { input: { id: 'rf-equip' } } }
                                />
                            </Field>
                        </div>
                    </Panel>
                </div>

                <div className="rf__results" aria-live="polite">
                    {!building ? (
                        <Panel background="surface-main" shadow cx="rf__empty"><Text size="36" fontSize="16" lineHeight="24" color="secondary">Select an office to see its rooms.</Text></Panel>
                    ) : results.length === 0 ? (
                        <Panel background="surface-main" shadow cx="rf__empty"><Text size="36" fontSize="16" lineHeight="24" color="secondary">No rooms match these filters. Try fewer filters or a smaller capacity.</Text></Panel>
                    ) : results.map(({ room, conflict }) => (
                        <Panel key={ room.id } background="surface-main" shadow cx={ `rf__card${selectedRoomId === room.id ? ' rf__card--selected' : ''}${conflict ? ' rf__card--unavailable' : ''}` }>
                            <div className="rf__card-body">
                                <div className="rf__thumb" aria-hidden="true"><LocationIcon /></div>
                                <div className="rf__info">
                                    <Text size="30" fontSize="16" lineHeight="24" fontWeight="600">{room.name}{selectedRoomId === room.id && <> <Badge caption="Selected" size="18" color="info" fill="outline" /></>}</Text>
                                    <Text size="24" fontSize="12" lineHeight="18" color="secondary">{room.building}{room.floor !== null ? `, floor ${room.floor}` : ''} · seats {room.capacity}</Text>
                                    <Text size="24" fontSize="12" lineHeight="18" color="secondary">{room.equipment.join(', ') || 'No equipment listed'}</Text>
                                    <Text size="24" fontSize="12" lineHeight="18">
                                        <span className={ `rf__dot${conflict ? ' rf__dot--busy' : ''}` } aria-hidden="true" />
                                        {!slotSet ? 'Choose a date and time to check availability' : conflict ? `Booked ${conflict.start}-${conflict.end} on ${formatDate(date!)}` : `Free ${pickerToTime(start)}-${pickerToTime(end)} on ${formatDate(date!)}`}
                                    </Text>
                                </div>
                                <div className="rf__actions">
                                    <Button caption="Book" color="primary" size="30" isDisabled={ !!conflict } onClick={ () => onBook(room.id) } rawProps={ { 'aria-label': `Book ${room.name}` } } />
                                    <Button caption="View timeline" fill="ghost" size="24" onClick={ () => document.getElementById('rf-scheduler')?.scrollIntoView({ behavior: 'smooth' }) } />
                                </div>
                            </div>
                        </Panel>
                    ))}
                </div>
            </div>

            {bookings.error && <ErrorAlertLine actions={ [{ name: 'RETRY', action: bookings.reload }] }>Bookings could not be loaded, so availability may be out of date.</ErrorAlertLine>}

            {gridRooms.length > 0 && (
                <section id="rf-scheduler" aria-label="Availability scheduler">
                    <Panel background="surface-main" shadow>
                        <div className="rf__sched-head">
                            <Text size="30" fontSize="16" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Scheduler</Text>
                            <div className="rf__sched-opts">
                                <Switch label="Work hours only" value={ workHoursOnly } onValueChange={ setWorkHoursOnly } size="18" />
                                <Text size="24" fontSize="12" lineHeight="18" color="secondary">Times in {timezone}</Text>
                            </div>
                        </div>
                        <Text size="24" fontSize="12" lineHeight="18" color="secondary" cx="rf__help" rawProps={ { id: 'rf-sched-help', style: { padding: '0 24px 12px' } } }>
                            Drag across free hours in a room's row to choose a time slot with the mouse. To pick a slot with the keyboard, use the date and time fields on the left.
                        </Text>
                        <div className="rf__grid-scroll" onMouseUp={ commit } onMouseLeave={ commit } aria-describedby="rf-sched-help">
                            <div className="rf__grid">
                                <div className="rf__labels">
                                    <div className="rf__corner" />
                                    {gridRooms.map((room) => (
                                        <div key={ room.id } className={ `rf__label${room.id === selectedRoomId ? ' rf__label--selected' : ''}` }>
                                            <Text size="24" fontSize="13" lineHeight="18" fontWeight="600">{room.name}</Text>
                                            <Text size="24" fontSize="11" lineHeight="14" color="secondary">{room.building}{room.floor !== null ? `, floor ${room.floor}` : ''}</Text>
                                        </div>
                                    ))}
                                    <div className="rf__legend">
                                        <span className="rf__legend-item"><span className="rf__swatch rf__swatch--busy" /><Text size="24" fontSize="11" lineHeight="14">booked</Text></span>
                                        <span className="rf__legend-item"><span className="rf__swatch rf__swatch--selected" /><Text size="24" fontSize="11" lineHeight="14">your slot</Text></span>
                                    </div>
                                </div>
                                {days.map((day) => (
                                    <div key={ day.date } className="rf__day">
                                        <div className="rf__day-head">
                                            <div className="rf__day-title"><Text size="24" fontSize="14" lineHeight="18" fontWeight="600">{day.label}</Text></div>
                                            <div className="rf__hours">{hours.map((h) => <span key={ h }>{h}</span>)}</div>
                                        </div>
                                        {gridRooms.map((room) => (
                                            <div key={ room.id } className="rf__row">
                                                {hours.map((h) => {
                                                    const busy = isBusy(room.id, day.date, h);
                                                    const selected = inSelection(room.id, day.date, h);
                                                    return (
                                                        <div
                                                            key={ h }
                                                            className={ `rf__cell${busy ? ' rf__cell--busy' : ''}${selected ? ' rf__cell--selected' : ''}` }
                                                            title={ `${room.name}, ${day.label}, ${pad(h)}:00${busy ? ' (booked)' : ''}` }
                                                            onMouseDown={ () => begin(room, day.date, h) }
                                                            onMouseEnter={ () => extend(room, day.date, h) }
                                                        />
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                        {drag && <span className="sr-only" aria-live="polite">Selecting {hhmm(Math.min(drag.from, drag.to) * 60)} to {hhmm((Math.max(drag.from, drag.to) + 1) * 60)}</span>}
                    </Panel>
                </section>
            )}
        </div>
    );
}
