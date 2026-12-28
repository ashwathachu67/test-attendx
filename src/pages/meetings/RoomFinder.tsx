import { useMemo, useState } from 'react';
import { Button, Panel, PickerInput, Text, TextInput, DatePicker, TimePicker, Switch } from '@epam/uui';
import { useArrayDataSource } from '@epam/uui-core';
import { Room, rooms, meetings, equipmentOptions } from '../../data';
import { LocationIcon } from '../../icons';

interface RoomFinderProps {
    selectedOffice: string | null;
    selectedDate: string | null;
    startTime: { hours: number; minutes: number } | null;
    endTime: { hours: number; minutes: number } | null;
    capacity: number;
    duration: number;
    invitees: number[];
    onOfficeChange: (office: string | null) => void;
    onRoomSelect: (roomId: number) => void;
    onDurationChange: (duration: number) => void;
    onDateChange: (date: string | null) => void;
    onStartTimeChange: (time: { hours: number; minutes: number } | null) => void;
    onEndTimeChange: (time: { hours: number; minutes: number } | null) => void;
    selectedRoomId: number | null;
}

export function RoomFinder({
    selectedOffice,
    selectedDate,
    startTime,
    endTime,
    capacity,
    duration,
    invitees,
    onOfficeChange,
    onRoomSelect,
    onDurationChange,
    onDateChange,
    onStartTimeChange,
    onEndTimeChange,
    selectedRoomId,
}: RoomFinderProps) {
    const [endDate, setEndDate] = useState<string | null>(selectedDate);
    const [searchQuery, setSearchQuery] = useState('');
    const [minCapacity, setMinCapacity] = useState<number | null>(null);
    const [selectedEquipment, setSelectedEquipment] = useState<string[]>([]);
    const [workHoursOnly, setWorkHoursOnly] = useState(true);
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState<{ day: string; hour: number } | null>(null);
    const [dragEnd, setDragEnd] = useState<{ day: string; hour: number } | null>(null);


    const buildings = useMemo(() =>
        Array.from(new Set(rooms.map((r) => r.building))).sort(),
    []);

    const buildingItems = useMemo(() =>
        buildings.map((b) => ({ id: b, name: b })),
    [buildings]);

    const buildingsDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({
        items: buildingItems
    }, [buildingItems]);

    const equipmentItems = useMemo(() =>
        equipmentOptions.map((e) => ({ id: e, name: e })),
    []);

    const equipmentDs = useArrayDataSource<{ id: string; name: string }, string, unknown>({
        items: equipmentItems
    }, [equipmentItems]);

    // Generate days for the scheduler (4 days visible)
    const days = useMemo(() => {
        const baseDate = selectedDate ? new Date(selectedDate) : new Date();
        const result = [];

        for (let i = 0; i < 4; i++) {
            const date = new Date(baseDate);
            date.setDate(date.getDate() + i);
            const dateStr = date.toISOString().split('T')[0];

            const label = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

            result.push({ label, date: dateStr });
        }

        return result;
    }, [selectedDate]);

    // Generate time slots based on work hours setting
    const hours = useMemo(() => {
        const result = [];
        const start = workHoursOnly ? 9 : 0;
        const end = workHoursOnly ? 18 : 23;
        for (let h = start; h <= end; h++) {
            result.push(h);
        }
        return result;
    }, [workHoursOnly]);

    const selectedRoom = useMemo(() =>
        selectedRoomId ? rooms.find((r) => r.id === selectedRoomId) : null,
    [selectedRoomId]);

    // Check if a room is busy
    const isRoomBusy = (roomId: number, day: string, hour: number): boolean => {
        const formattedDate = formatDateForComparison(day);
        const roomMeetings = meetings.filter(
            (m) => m.roomId === roomId && m.date === formattedDate && m.status !== 'Cancelled'
        );

        for (const meeting of roomMeetings) {
            const [startH] = meeting.start.split(':').map(Number);
            const [endH, endM] = meeting.end.split(':').map(Number);
            const meetingStart = startH;
            const meetingEnd = endM > 0 ? endH + 1 : endH;

            if (hour >= meetingStart && hour < meetingEnd) {
                return true;
            }
        }

        return false;
    };

    const handleMouseDown = (day: string, hour: number) => {
        setIsDragging(true);
        setDragStart({ day, hour });
        setDragEnd({ day, hour });
    };

    const handleMouseEnter = (day: string, hour: number) => {
        if (isDragging && dragStart && dragStart.day === day) {
            setDragEnd({ day, hour });
        }
    };

    const handleMouseUp = () => {
        if (isDragging && dragStart && dragEnd && dragStart.day === dragEnd.day) {
            const startHour = Math.min(dragStart.hour, dragEnd.hour);
            const endHour = Math.max(dragStart.hour, dragEnd.hour) + 1;

            // Update the date and time in the filters
            onDateChange?.(dragStart.day);
            onStartTimeChange?.({ hours: startHour, minutes: 0 });
            onEndTimeChange?.({ hours: endHour, minutes: 0 });

            // Calculate and update duration
            onDurationChange?.(endHour - startHour);
        }
        setIsDragging(false);
        setDragStart(null);
        setDragEnd(null);
    };

    const isHourInSelection = (day: string, hour: number): boolean => {
        if (isDragging && dragStart && dragEnd && dragStart.day === day && dragEnd.day === day) {
            const start = Math.min(dragStart.hour, dragEnd.hour);
            const end = Math.max(dragStart.hour, dragEnd.hour);
            return hour >= start && hour <= end;
        }

        // Show current selection from form
        if (selectedDate && startTime && endTime) {
            const formDate = new Date(selectedDate).toISOString().split('T')[0];
            if (formDate === day) {
                return hour >= startTime.hours && hour < endTime.hours;
            }
        }

        return false;
    };

    // Format date for comparison with meetings
    const formatDateForComparison = (dateStr: string | null): string => {
        if (!dateStr) return '';
        const date = new Date(dateStr);
        return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    };

    // Check if room is available at the selected time
    const isRoomAvailable = (room: Room): boolean => {
        if (!selectedDate || !startTime || !endTime) return true;

        const formattedDate = formatDateForComparison(selectedDate);
        const roomMeetings = meetings.filter(
            (m) => m.roomId === room.id && m.date === formattedDate && m.status !== 'Cancelled'
        );

        const requestStart = startTime.hours * 60 + startTime.minutes;
        const requestEnd = endTime.hours * 60 + endTime.minutes;

        for (const meeting of roomMeetings) {
            const [mStartH, mStartM] = meeting.start.split(':').map(Number);
            const [mEndH, mEndM] = meeting.end.split(':').map(Number);
            const meetingStart = mStartH * 60 + mStartM;
            const meetingEnd = mEndH * 60 + mEndM;

            // Check for overlap
            if (requestStart < meetingEnd && requestEnd > meetingStart) {
                return false;
            }
        }
        return true;
    };

    // Filter and display rooms
    const filteredRooms = useMemo(() => {
        if (!selectedOffice) return [];

        return rooms
            .filter((r) => {
                // Filter by office
                if (r.building !== selectedOffice) return false;

                // Filter by search query (room name)
                if (searchQuery && !r.name.toLowerCase().includes(searchQuery.toLowerCase())) {
                    return false;
                }

                // Filter by minimum capacity
                if (minCapacity !== null && r.capacity < minCapacity) return false;

                // Filter by capacity (room must fit invitees + extra capacity requested)
                const totalCapacityNeeded = invitees.length + capacity;
                if (r.capacity < totalCapacityNeeded) return false;

                // Filter by equipment
                if (selectedEquipment.length > 0) {
                    const hasAllEquipment = selectedEquipment.every((eq) => r.equipment.includes(eq));
                    if (!hasAllEquipment) return false;
                }

                // Filter by status
                if (r.status === 'Maintenance') return false;

                return true;
            })
            .map((r) => ({
                ...r,
                isAvailable: isRoomAvailable(r),
            }))
            .sort((a, b) => {
                // Sort available rooms first
                if (a.isAvailable && !b.isAvailable) return -1;
                if (!a.isAvailable && b.isAvailable) return 1;
                return 0;
            });
    }, [selectedOffice, searchQuery, minCapacity, capacity, selectedEquipment, invitees.length, selectedDate, startTime, endTime]);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', padding: '0' }}>
            {/* Top section - Filters and Room List */}
            <div style={{ display: 'flex', gap: '24px' }}>
            {/* Left sidebar - Filters */}
            <div style={{ width: '300px', flexShrink: 0 }}>
                <Panel background="surface-main" shadow>
                    <div style={{ padding: '24px' }}>
                        <Text size="36" fontSize="18" lineHeight="24" fontWeight="600">
                            Find meeting room
                        </Text>

                        <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    OFFICES ({buildings.length})
                                </Text>
                                <div style={{ marginTop: '8px' }}>
                                    <PickerInput<{ id: string; name: string }, string>
                                        dataSource={buildingsDs}
                                        value={selectedOffice as any}
                                        onValueChange={(office) => onOfficeChange(office ?? null)}
                                        selectionMode="single"
                                        valueType="id"
                                        getName={(b) => b.name}
                                        entityName="office"
                                        placeholder="Select office"
                                        size="30"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    SEARCH BY NAME
                                </Text>
                                <div style={{ marginTop: '8px' }}>
                                    <TextInput
                                        value={searchQuery}
                                        onValueChange={(v) => setSearchQuery(v ?? '')}
                                        placeholder="Type room name"
                                        size="30"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    DATES
                                </Text>
                                <div style={{ marginTop: '8px', display: 'flex', gap: '8px' }}>
                                    <DatePicker
                                        value={selectedDate}
                                        onValueChange={onDateChange}
                                        format="MMM D, YYYY"
                                        size="30"
                                        placeholder="Start date"
                                    />
                                    <DatePicker
                                        value={endDate}
                                        onValueChange={setEndDate}
                                        format="MMM D, YYYY"
                                        size="30"
                                        placeholder="End date"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    TIME
                                </Text>
                                <div style={{ marginTop: '8px', display: 'flex', gap: '8px' }}>
                                    <TimePicker
                                        value={startTime}
                                        onValueChange={onStartTimeChange}
                                        format={24}
                                        minutesStep={15}
                                        size="30"
                                    />
                                    <TimePicker
                                        value={endTime}
                                        onValueChange={onEndTimeChange}
                                        format={24}
                                        minutesStep={15}
                                        size="30"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    MIN CAPACITY
                                </Text>
                                <div style={{ marginTop: '8px' }}>
                                    <TextInput
                                        value={minCapacity !== null ? String(minCapacity) : ''}
                                        onValueChange={(v) => {
                                            if (!v) {
                                                setMinCapacity(null);
                                                return;
                                            }
                                            const num = parseInt(v);
                                            if (!isNaN(num) && num > 0) {
                                                setMinCapacity(num);
                                            }
                                        }}
                                        placeholder="Enter min capacity"
                                        size="30"
                                        type="number"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    EQUIPMENT
                                </Text>
                                <div style={{ marginTop: '8px' }}>
                                    <PickerInput<{ id: string; name: string }, string>
                                        dataSource={equipmentDs}
                                        value={selectedEquipment as any}
                                        onValueChange={(eq) => setSelectedEquipment(eq ?? [])}
                                        selectionMode="multi"
                                        valueType="id"
                                        getName={(e) => e.name}
                                        entityName="equipment"
                                        placeholder="Select equipment"
                                        size="30"
                                    />
                                </div>
                            </div>

                            <div>
                                <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                    MEETING DURATION
                                </Text>
                                <div style={{ marginTop: '8px' }}>
                                    <TextInput
                                        value={duration > 0 ? String(duration) : ''}
                                        onValueChange={(v) => {
                                            if (!v) {
                                                onDurationChange(0);
                                                return;
                                            }
                                            const num = parseFloat(v);
                                            if (!isNaN(num) && num > 0) {
                                                onDurationChange(num);
                                            }
                                        }}
                                        placeholder="Enter duration in hours"
                                        size="30"
                                        type="number"
                                    />
                                    <div style={{ marginTop: '4px' }}>
                                        <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                            hour(s)
                                        </Text>
                                    </div>
                                </div>
                            </div>


                            <Button
                                caption="Search"
                                color="primary"
                                fill="solid"
                                size="36"
                                cx={{ marginTop: '8px' }}
                            />
                        </div>
                    </div>
                </Panel>
            </div>

            {/* Right side - Room results */}
            <div style={{ flex: 1, overflowY: 'auto', maxHeight: '600px' }}>
                {!selectedOffice ? (
                    <Panel background="surface-main" shadow style={{ padding: '48px', textAlign: 'center' }}>
                        <Text size="36" fontSize="16" lineHeight="24" color="secondary">
                            Select an office to view available rooms
                        </Text>
                    </Panel>
                ) : filteredRooms.length === 0 ? (
                    <Panel background="surface-main" shadow style={{ padding: '48px', textAlign: 'center' }}>
                        <Text size="36" fontSize="16" lineHeight="24" color="secondary">
                            No rooms available matching your criteria
                        </Text>
                    </Panel>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {filteredRooms.map((room) => (
                            <Panel
                                key={room.id}
                                background="surface-main"
                                shadow
                                style={{
                                    border: selectedRoomId === room.id ? '2px solid var(--uui-info-50)' : undefined,
                                    opacity: room.isAvailable ? 1 : 0.7,
                                }}
                            >
                                <div style={{ padding: '16px', display: 'flex', gap: '16px', alignItems: 'flex-start' }}>
                                    {/* Room image placeholder */}
                                    <div
                                        style={{
                                            width: '120px',
                                            height: '80px',
                                            background: 'var(--uui-neutral-20)',
                                            borderRadius: '6px',
                                            flexShrink: 0,
                                            backgroundImage: 'linear-gradient(135deg, var(--uui-neutral-20) 25%, transparent 25%), linear-gradient(225deg, var(--uui-neutral-20) 25%, transparent 25%), linear-gradient(45deg, var(--uui-neutral-20) 25%, transparent 25%), linear-gradient(315deg, var(--uui-neutral-20) 25%, var(--uui-neutral-10) 25%)',
                                            backgroundSize: '20px 20px',
                                            backgroundPosition: '0 0, 10px 0, 10px -10px, 0px 10px',
                                        }}
                                    />

                                    {/* Room details */}
                                    <div style={{ flex: 1 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                                            <div
                                                style={{
                                                    width: '8px',
                                                    height: '8px',
                                                    borderRadius: '50%',
                                                    background: room.isAvailable ? '#4CAF50' : '#FF9800',
                                                }}
                                            />
                                            <Text size="24" fontSize="14" lineHeight="18" fontWeight="600" color="secondary">
                                                {selectedDate ? formatDateForComparison(selectedDate) : 'Select a date'}
                                            </Text>
                                        </div>
                                        <Text size="30" fontSize="16" lineHeight="24" fontWeight="600">
                                            {room.name}
                                        </Text>
                                        <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <LocationIcon width={14} height={14} />
                                            <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                                {room.building}, Floor {room.floor} • Capacity {room.capacity}
                                            </Text>
                                        </div>
                                        <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                            {room.equipment.join(', ')}
                                        </Text>
                                        {startTime && endTime && (
                                            <div style={{ marginTop: '8px' }}>
                                                <Text size="24" fontSize="12" lineHeight="18">
                                                    {`${String(startTime.hours).padStart(2, '0')}:${String(startTime.minutes).padStart(2, '0')}`} — {`${String(endTime.hours).padStart(2, '0')}:${String(endTime.minutes).padStart(2, '0')}`}
                                                </Text>
                                            </div>
                                        )}
                                        {!room.isAvailable && (
                                            <div style={{ marginTop: '4px' }}>
                                                <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                                    Room is booked for this time slot
                                                </Text>
                                            </div>
                                        )}
                                    </div>

                                    {/* Book button */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-end' }}>
                                        <Button
                                            caption="Book"
                                            color="primary"
                                            fill="solid"
                                            size="30"
                                            onClick={() => onRoomSelect(room.id)}
                                            isDisabled={!room.isAvailable}
                                        />
                                        <Button
                                            caption="View Timeline"
                                            fill="ghost"
                                            size="24"
                                            onClick={() => {
                                                // Scroll to timeline section
                                                document.querySelector('.timeline-section')?.scrollIntoView({ behavior: 'smooth' });
                                            }}
                                        />
                                    </div>
                                </div>
                            </Panel>
                        ))}
                    </div>
                )}
            </div>
        </div>


            {filteredRooms.length > 0 && (
                <div className="timeline-section">
                <Panel background="surface-main" shadow>
                    <div style={{ padding: '16px 24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                            <Text size="30" fontSize="16" lineHeight="24" fontWeight="600">
                                Scheduler
                            </Text>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                <Switch
                                    label="Work hours only"
                                    value={workHoursOnly}
                                    onValueChange={setWorkHoursOnly}
                                    size="18"
                                />
                                <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                    Timezone by Kolkata (UTC+05:30)
                                </Text>
                                {selectedRoom && (
                                    <Text size="24" fontSize="14" lineHeight="18">
                                        {selectedRoom.building}, {selectedRoom.name}
                                    </Text>
                                )}
                            </div>
                        </div>

                        {/* Timeline Grid */}
                        <div
                            style={{ overflowX: 'auto', overflowY: 'hidden' }}
                            onMouseUp={handleMouseUp}
                            onMouseLeave={handleMouseUp}
                        >
                            <div style={{ display: 'flex', minWidth: 'fit-content' }}>
                                {/* Left column - People/Rooms labels */}
                                <div style={{ width: '200px', flexShrink: 0, borderRight: '1px solid var(--uui-divider-light)' }}>
                                    {/* Header */}
                                    <div style={{ height: '52px', borderBottom: '1px solid var(--uui-divider-light)' }} />

                                    {/* Room rows */}
                                    {filteredRooms.map((room) => (
                                        <div
                                            key={room.id}
                                            style={{
                                                height: '50px',
                                                padding: '8px 12px',
                                                borderBottom: '1px solid var(--uui-divider-light)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '8px',
                                                background: room.id === selectedRoomId ? 'var(--uui-info-10)' : 'var(--uui-surface-main)',
                                            }}
                                        >
                                            <div
                                                style={{
                                                    width: '28px',
                                                    height: '28px',
                                                    background: 'var(--uui-neutral-20)',
                                                    borderRadius: '4px',
                                                }}
                                            />
                                            <div>
                                                <Text size="24" fontSize="13" lineHeight="18" fontWeight="600">
                                                    {room.name}
                                                </Text>
                                                <Text size="24" fontSize="11" lineHeight="14" color="secondary">
                                                    {room.building}, Floor {room.floor}
                                                </Text>
                                            </div>
                                        </div>
                                    ))}

                                    {/* Legend */}
                                    <div style={{
                                        marginTop: '16px',
                                        padding: '0 12px',
                                        display: 'flex',
                                        gap: '16px',
                                    }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '20px', height: '12px', background: '#FFA500' }} />
                                            <Text size="24" fontSize="11" lineHeight="14">busy</Text>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '20px', height: '12px', background: 'var(--uui-neutral-20)' }} />
                                            <Text size="24" fontSize="11" lineHeight="14">unavailable</Text>
                                        </div>
                                    </div>
                                </div>

                                {/* Right side - Timeline columns for each day */}
                                {days.map((day) => (
                                    <div key={day.date} style={{ flex: 1, minWidth: '300px' }}>
                                        {/* Day header with time labels */}
                                        <div style={{
                                            height: '52px',
                                            borderBottom: '1px solid var(--uui-divider-light)',
                                            borderRight: '1px solid var(--uui-divider-light)',
                                            background: 'var(--uui-surface-main)',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            paddingBottom: '4px',
                                        }}>
                                            <div style={{ padding: '4px 12px 2px 12px' }}>
                                                <Text size="24" fontSize="14" lineHeight="18" fontWeight="600">
                                                    {day.label}
                                                </Text>
                                            </div>
                                            <div style={{
                                                display: 'flex',
                                                fontSize: '10px',
                                                color: 'var(--uui-text-tertiary)',
                                                paddingTop: '2px',
                                            }}>
                                                {hours.map((hour) => (
                                                    <div key={hour} style={{
                                                        flex: 1,
                                                        textAlign: 'center',
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                    }}>
                                                        {hour}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Time slots for all filtered rooms */}
                                        {filteredRooms.map((room) => (
                                            <div
                                                key={room.id}
                                                style={{
                                                    height: '50px',
                                                    borderBottom: '1px solid var(--uui-divider-light)',
                                                    borderRight: '1px solid var(--uui-divider-light)',
                                                    display: 'flex',
                                                    position: 'relative',
                                                }}
                                            >
                                                {hours.map((hour) => {
                                                    const isBusy = isRoomBusy(room.id, day.date, hour);
                                                    const isSelected = room.id === selectedRoomId && isHourInSelection(day.date, hour);
                                                    return (
                                                        <div
                                                            key={hour}
                                                            style={{
                                                                flex: 1,
                                                                borderRight: '1px solid var(--uui-divider-light)',
                                                                background: isSelected
                                                                    ? '#00BCD4'
                                                                    : isBusy
                                                                    ? '#FFA500'
                                                                    : 'transparent',
                                                                cursor: isBusy ? 'not-allowed' : 'pointer',
                                                                userSelect: 'none',
                                                            }}
                                                            onMouseDown={() => !isBusy && handleMouseDown(day.date, hour)}
                                                            onMouseEnter={() => !isBusy && handleMouseEnter(day.date, hour)}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </Panel>
                </div>
            )}
        </div>

    );

}