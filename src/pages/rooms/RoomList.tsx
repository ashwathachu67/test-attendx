import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, DatePicker, Dropdown, DropdownMenuBody, DropdownMenuButton, FlexRow, NumericInput, Panel, ProgressBar, SearchInput, Tabs, Tag, Text } from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, SkeletonCard, SkeletonRows } from '../../ui/States';
import { QueryView } from '../../ui/QueryView';
import { RoomStatusIndicator } from '../../ui/Bits';
import { api } from '../../api/client';
import type { Booking } from '../../api/client';
import { canCreateMeeting, canManageRooms } from '../../domain/permissions';
import { equipmentOptions } from '../../domain/reference';
import { addDays, formatDate, formatDateLong, todayStr } from '../../domain/time';
import type { Room } from '../../domain/types';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useNow } from '../../state/useNow';
import { AddIcon, BackIcon, ChevronRightIcon, EditIcon, FilterIcon, GroupIcon, LocationIcon, SearchIcon } from '../../icons';
import { AXIS_HOURS, AXIS_LENGTH, AXIS_START, blockGeometry, combineQueries, nowPosition, roomStatus, utilization } from './roomView';
import './rooms.css';

const pct = (minutes: number) => `${((minutes - AXIS_START) / AXIS_LENGTH) * 100}%`;
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

interface TimelineProps {
    rooms: Room[];
    bookings: Booking[];
    date: string;
    now: Date;
}

function Availability({ rooms, bookings, date, now }: TimelineProps) {
    const navigate = useNavigate();
    const marker = nowPosition(date, now);
    return (
        <>
            <div className="timeline" role="table" aria-label={ `Room availability for ${formatDateLong(date)}` }>
                <div className="timeline__row timeline__row--head" role="row">
                    <div className="timeline__name" role="columnheader"><Text size="none" fontSize="12" lineHeight="18" color="secondary">Room</Text></div>
                    <div className="timeline__track timeline__track--head" role="columnheader" aria-label="Hours">
                        {AXIS_HOURS.map((h) => <span key={ h } className="timeline__hour" style={ { left: pct(h * 60) } }>{hh(h)}</span>)}
                    </div>
                </div>
                {rooms.map((r) => {
                    const mine = bookings.filter((b) => b.roomId === r.id && b.date === date);
                    const visible = mine.filter((b) => blockGeometry(b));
                    return (
                        <div className="timeline__row" role="row" key={ r.id }>
                            <div className="timeline__name" role="rowheader">
                                <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{r.name}</Text>
                                <Text size="none" fontSize="12" lineHeight="18" color="secondary">{r.building} - {r.capacity} seats</Text>
                            </div>
                            <div className={ `timeline__track${r.active ? '' : ' timeline__track--off'}` } role="cell">
                                {AXIS_HOURS.slice(1).map((h) => <span key={ h } className="timeline__line" style={ { left: pct(h * 60) } } aria-hidden="true" />)}
                                {!r.active && <span className="timeline__off">Room is deactivated</span>}
                                {r.active && visible.length === 0 && <span className="sr-only">No bookings</span>}
                                {r.active && visible.map((b) => {
                                    const g = blockGeometry(b)!;
                                    const label = `${b.title}, ${b.start} to ${b.end}`;
                                    const style = { left: `${g.left}%`, width: `${g.width}%` };
                                    return b.visible ? (
                                        <button key={ b.meetingId } type="button" className={ `timeline__block${b.mine ? ' timeline__block--mine' : ''}` } style={ style } title={ label } aria-label={ `${label}. Open meeting` } onClick={ () => navigate(`/meetings/${b.meetingId}`) }>{b.title}</button>
                                    ) : (
                                        <span key={ b.meetingId } className="timeline__block timeline__block--private" style={ style } title={ label } aria-label={ label }>{b.title}</span>
                                    );
                                })}
                                {r.active && marker !== null && <span className="timeline__now" style={ { left: `${marker}%` } } title={ `Now, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` } aria-hidden="true" />}
                            </div>
                        </div>
                    );
                })}
            </div>
            <div className="timeline__legend" aria-label="Legend">
                <span><i /> Meeting</span>
                <span><i className="mine" /> Hosted by you</span>
                <span><i className="private" /> Booked by someone else</span>
                {marker !== null && <span><i style={ { borderLeftColor: 'var(--uui-critical-50)', background: 'var(--uui-critical-50)', width: 2, borderLeftWidth: 0 } } /> Now</span>}
            </div>
        </>
    );
}

export function RoomList() {
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const [params, setParams] = useSearchParams();
    const tab = params.get('tab') === 'availability' ? 'availability' : 'rooms';
    const setTab = (t: string) => setParams((prev) => { const n = new URLSearchParams(prev); if (t === 'availability') n.set('tab', t); else n.delete('tab'); return n; }, { replace: true });

    const now = useNow(30_000);
    const [date, setDate] = useState(() => todayStr());
    const [query, setQuery] = useState<string | undefined>();
    const [minCapacity, setMinCapacity] = useState<number | null>(null);
    const [equipment, setEquipment] = useState<string[]>([]);

    const roomsQuery = useLiveQuery(() => api.listRooms(), [user.id]);
    // All bookings at once: switching the date is then instant and does not flash a skeleton.
    const bookingsQuery = useLiveQuery(() => api.listBookings(), [user.id]);
    const combined = useMemo(() => combineQueries(roomsQuery, bookingsQuery), [roomsQuery, bookingsQuery]);

    const manage = canManageRooms(user);
    const canBook = canCreateMeeting(user);

    const allEquipment = useMemo(() => Array.from(new Set([...equipmentOptions, ...(roomsQuery.data ?? []).flatMap((r) => r.equipment)])), [roomsQuery.data]);

    const filtered = useMemo(() => {
        const q = (query ?? '').trim().toLowerCase();
        return (roomsQuery.data ?? []).filter((r) => {
            if (q && !r.name.toLowerCase().includes(q) && !r.building.toLowerCase().includes(q)) return false;
            if (minCapacity && r.capacity < minCapacity) return false;
            return equipment.every((e) => r.equipment.includes(e));
        });
    }, [roomsQuery.data, query, minCapacity, equipment]);

    const filtersActive = !!(query?.trim() || minCapacity || equipment.length);
    const clearFilters = () => { setQuery(''); setMinCapacity(null); setEquipment([]); };
    const isToday = date === todayStr(now);

    const grouped = useMemo(() => {
        const map = new Map<string, Room[]>();
        filtered.forEach((r) => map.set(r.building, [...(map.get(r.building) ?? []), r]));
        return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
    }, [filtered]);

    const skeleton = tab === 'rooms'
        ? <div className="card__body" aria-busy="true"><div className="grid grid--3"><SkeletonCard lines={ 4 } /><SkeletonCard lines={ 4 } /><SkeletonCard lines={ 4 } /></div></div>
        : <SkeletonRows rows={ 8 } cols={ 3 } />;

    return (
        <AppShell>
            <PageHeader
                title="Meeting rooms"
                subtitle="Browse rooms and check availability across buildings."
                actions={ manage ? <Button caption="Add room" icon={ AddIcon } color="primary" onClick={ () => navigate('/rooms/new') } /> : undefined }
            />
            <Panel background="surface-main" shadow cx="card">
                <div className="tabs-bar">
                    <Tabs items={ [{ id: 'rooms', caption: 'Rooms', count: roomsQuery.data ? filtered.length : undefined }, { id: 'availability', caption: 'Availability' }] } value={ tab } onValueChange={ setTab } />
                </div>
                <div className="toolbar">
                    <div className="toolbar__search"><SearchInput value={ query } onValueChange={ setQuery } placeholder="Search by name or building" debounceDelay={ 300 } rawProps={ { 'aria-label': 'Search rooms' } } /></div>
                    <FlexRow columnGap="6" cx="toolbar__group">
                        <label htmlFor="rooms-min-capacity" className="sr-only">Minimum capacity</label>
                        <NumericInput id="rooms-min-capacity" value={ minCapacity } onValueChange={ (v) => setMinCapacity(v || null) } placeholder="Min capacity" min={ 1 } max={ 200 } />
                        <Dropdown
                            renderTarget={ (props) => <Button { ...props } caption={ equipment.length ? `Equipment (${equipment.length})` : 'Equipment' } icon={ FilterIcon } fill="outline" color="secondary" /> }
                            renderBody={ (props) => (
                                <DropdownMenuBody { ...props }>
                                    {allEquipment.map((eq) => (
                                        <DropdownMenuButton
                                            key={ eq }
                                            caption={ eq }
                                            isSelected={ equipment.includes(eq) }
                                            onClick={ () => setEquipment((prev) => (prev.includes(eq) ? prev.filter((e) => e !== eq) : [...prev, eq])) }
                                        />
                                    ))}
                                </DropdownMenuBody>
                            ) }
                            placement="bottom-end"
                        />
                        {filtersActive && <Button caption="Clear filters" fill="ghost" color="secondary" onClick={ clearFilters } />}
                    </FlexRow>
                    <div className="date-nav" role="group" aria-label="Date">
                        <Button icon={ BackIcon } fill="outline" color="secondary" onClick={ () => setDate((d) => addDays(d, -1)) } rawProps={ { 'aria-label': 'Previous day' } } />
                        <div className="date-nav__picker"><DatePicker value={ date } onValueChange={ (d) => setDate(d ?? todayStr()) } format="ddd, MMM D" placeholder="Select date" rawProps={ { input: { 'aria-label': 'Date' } } } /></div>
                        <Button icon={ ChevronRightIcon } fill="outline" color="secondary" onClick={ () => setDate((d) => addDays(d, 1)) } rawProps={ { 'aria-label': 'Next day' } } />
                        {!isToday && <Button caption="Today" fill="ghost" color="secondary" onClick={ () => setDate(todayStr()) } />}
                    </div>
                </div>
                {equipment.length > 0 && (
                    <div className="chips" style={ { padding: '12px 18px 0' } }>
                        {equipment.map((eq) => <Tag key={ eq } caption={ eq } color="info" size="30" onClear={ () => setEquipment((prev) => prev.filter((e) => e !== eq)) } />)}
                    </div>
                )}

                <QueryView query={ combined } skeleton={ skeleton } errorTitle="We couldn't load rooms" errorDescription="Room data is temporarily unavailable. Bookings are not affected.">
                    {({ a: rooms, b: bookings }) => {
                        if (rooms.length === 0) {
                            return (
                                <EmptyState
                                    icon={ LocationIcon }
                                    title="No meeting rooms yet"
                                    description={ manage ? 'Add your first room so hosts can reserve it. You can set capacity and equipment.' : 'No rooms have been set up yet. Ask an administrator to add meeting rooms.' }
                                    actionLabel={ manage ? 'Add room' : undefined }
                                    onAction={ manage ? () => navigate('/rooms/new') : undefined }
                                />
                            );
                        }
                        if (filtered.length === 0) {
                            return (
                                <EmptyState
                                    icon={ SearchIcon }
                                    title="No rooms match these filters"
                                    description="Try a smaller capacity, fewer equipment requirements, or a different search."
                                    actionLabel="Clear filters"
                                    onAction={ clearFilters }
                                />
                            );
                        }
                        if (tab === 'availability') return <Availability rooms={ filtered } bookings={ bookings } date={ date } now={ now } />;
                        return (
                            <div className="card__body">
                                {grouped.map(([building, list]) => (
                                    <section key={ building } className="room-section" aria-label={ building }>
                                        <div className="room-section__head">
                                            <LocationIcon />
                                            <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">{building}</Text>
                                            <Text size="none" fontSize="14" lineHeight="18" color="secondary">({list.length} {list.length === 1 ? 'room' : 'rooms'})</Text>
                                        </div>
                                        <div className="grid grid--3">
                                            {list.map((r) => {
                                                const status = roomStatus(r, bookings, now);
                                                const used = utilization(bookings.filter((b) => b.roomId === r.id && b.date === date));
                                                return (
                                                    <Panel key={ r.id } background="surface-main" shadow cx="room">
                                                        <div className="room__body">
                                                            <div className="room__head">
                                                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">{r.name}</Text>
                                                                <RoomStatusIndicator status={ status } />
                                                            </div>
                                                            {r.floor !== null && <div className="summary"><LocationIcon /><Text size="none" fontSize="14" lineHeight="18" color="secondary">Floor {r.floor}</Text></div>}
                                                            <div className="summary"><GroupIcon /><Text size="none" fontSize="14" lineHeight="18" color="secondary">Seats {r.capacity}</Text></div>
                                                            {r.description && <Text size="none" fontSize="12" lineHeight="18" color="secondary">{r.description}</Text>}
                                                            <div className="tags">{r.equipment.map((e) => <Tag key={ e } caption={ e } size="24" />)}</div>
                                                            <div className="util">
                                                                <div className="util__label">
                                                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{isToday ? 'Booked today' : `Booked ${formatDate(date)}`}</Text>
                                                                    <Text size="none" fontSize="12" lineHeight="18">{used}%</Text>
                                                                </div>
                                                                <ProgressBar progress={ used } hideLabel size="12" rawProps={ { 'aria-label': `${r.name} is booked ${used}% of the working day` } } />
                                                            </div>
                                                            <div className="room__actions">
                                                                {manage && <Button caption="Edit" icon={ EditIcon } size="30" fill="outline" color="secondary" onClick={ () => navigate(`/rooms/${r.id}/edit`) } rawProps={ { 'aria-label': `Edit ${r.name}` } } />}
                                                                {canBook && <Button caption="Book" size="30" color="primary" isDisabled={ !r.active } onClick={ () => navigate(`/meetings/new?roomId=${r.id}&date=${date}`) } rawProps={ { 'aria-label': `Book ${r.name}` } } />}
                                                            </div>
                                                        </div>
                                                    </Panel>
                                                );
                                            })}
                                        </div>
                                    </section>
                                ))}
                            </div>
                        );
                    }}
                </QueryView>
            </Panel>
        </AppShell>
    );
}
