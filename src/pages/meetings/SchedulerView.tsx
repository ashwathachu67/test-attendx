import { useMemo, useState } from 'react';
import { Panel, Text, Button, Switch, PickerInput, DatePicker } from '@epam/uui';
import { useArrayDataSource } from '@epam/uui-core';
import { Person, Room, people, rooms, meetings } from '../../data';

interface SchedulerViewProps {
    selectedDate: string | null;
    participants: number[];
    selectedRoomId: number | null;
    onDateChange?: (date: string | null) => void;
    onTimeSelect?: (day: string, startHour: number, endHour?: number) => void;
    onParticipantsChange?: (participants: number[]) => void;
    onRoomChange?: (roomId: number | null) => void;
}

interface TimeSlot {
    hour: number;
    availableCount: number;
    totalCount: number;
    busyPeople: string[];
    isFullyAvailable: boolean;
}

export function SchedulerView({
    selectedDate,
    participants,
    selectedRoomId,
    onDateChange,
    onTimeSelect,
    onParticipantsChange,
    onRoomChange,
}: SchedulerViewProps) {
    const [duration, setDuration] = useState(1);
    const [workHoursOnly, setWorkHoursOnly] = useState(true);
    const [showAddPerson, setShowAddPerson] = useState(false);
    const [showAddRoom, setShowAddRoom] = useState(false);
    const [selectedTimeSlot, setSelectedTimeSlot] = useState<{ day: string; hour: number } | null>(null);

    // Generate days for the scheduler (4 days visible)
    const days = useMemo(() => {
        const baseDate = selectedDate ? new Date(selectedDate) : new Date();
        const result = [];

        for (let i = 0; i < 4; i++) {
            const date = new Date(baseDate);
            date.setDate(date.getDate() + i);
            const dateStr = date.toISOString().split('T')[0];

            let label = '';
            if (i === 0) {
                label = 'Today';
            } else if (i === 1) {
                label = 'Tomorrow';
            } else {
                label = date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
            }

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

    const selectedPeople = useMemo(() =>
        people.filter((p) => participants.includes(p.id)),
    [participants]);

    const selectedRoom = useMemo(() =>
        selectedRoomId ? rooms.find((r) => r.id === selectedRoomId) : null,
    [selectedRoomId]);

    const peopleDs = useArrayDataSource<Person, number, unknown>({
        items: people.filter((p) => p.status !== 'Suspended' && !participants.includes(p.id))
    }, [participants]);

    const roomsDs = useArrayDataSource<Room, number, unknown>({
        items: rooms.filter((r) => r.status !== 'Maintenance' && r.id !== selectedRoomId)
    }, [selectedRoomId]);

    // Format date for comparison with meetings
    const formatDateForComparison = (dateStr: string): string => {
        const date = new Date(dateStr);
        return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    };

    // Check if a time slot is busy for a person
    const isPersonBusy = (personId: number, day: string, hour: number): boolean => {
        const formattedDate = formatDateForComparison(day);
        const personMeetings = meetings.filter(
            (m) => m.participantIds.includes(personId) && m.date === formattedDate && m.status !== 'Cancelled'
        );

        for (const meeting of personMeetings) {
            const [startH, startM] = meeting.start.split(':').map(Number);
            const [endH, endM] = meeting.end.split(':').map(Number);
            const meetingStart = startH;
            const meetingEnd = startM > 0 ? endH + 1 : endH;

            if (hour >= meetingStart && hour < meetingEnd) {
                return true;
            }
        }

        return false;
    };

    // Check if a room is busy
    const isRoomBusy = (roomId: number, day: string, hour: number): boolean => {
        const formattedDate = formatDateForComparison(day);
        const roomMeetings = meetings.filter(
            (m) => m.roomId === roomId && m.date === formattedDate && m.status !== 'Cancelled'
        );

        for (const meeting of roomMeetings) {
            const [startH, startM] = meeting.start.split(':').map(Number);
            const [endH, endM] = meeting.end.split(':').map(Number);
            const meetingStart = startH;
            const meetingEnd = startM > 0 ? endH + 1 : endH;

            if (hour >= meetingStart && hour < meetingEnd) {
                return true;
            }
        }

        return false;
    };

    const handleAddParticipant = (personId: number | null) => {
        if (personId && !participants.includes(personId)) {
            onParticipantsChange?.([...participants, personId]);
        }
        setShowAddPerson(false);
    };

    const handleRemoveParticipant = (personId: number) => {
        onParticipantsChange?.(participants.filter((id) => id !== personId));
    };

    // Calculate availability for each time slot
    const getAvailabilityData = (day: string): TimeSlot[] => {
        const result: TimeSlot[] = [];
        const totalParticipants = selectedPeople.length + (selectedRoom ? 1 : 0);

        for (const hour of hours) {
            const busyPeople: string[] = [];
            let availableCount = 0;

            // Check each participant
            for (const person of selectedPeople) {
                if (isPersonBusy(person.id, day, hour)) {
                    busyPeople.push(person.name);
                } else {
                    availableCount++;
                }
            }

            // Check room if selected
            if (selectedRoom) {
                if (isRoomBusy(selectedRoom.id, day, hour)) {
                    busyPeople.push(`Room: ${selectedRoom.name}`);
                } else {
                    availableCount++;
                }
            }

            result.push({
                hour,
                availableCount,
                totalCount: totalParticipants,
                busyPeople,
                isFullyAvailable: availableCount === totalParticipants && totalParticipants > 0,
            });
        }

        return result;
    };

    // Find best available time slots
    const getBestTimeSlots = (day: string): Array<{ startHour: number; score: number }> => {
        const availability = getAvailabilityData(day);
        const slots: Array<{ startHour: number; score: number }> = [];

        for (let i = 0; i <= availability.length - duration; i++) {
            let score = 0;
            let isValid = true;

            for (let j = 0; j < duration; j++) {
                const slot = availability[i + j];
                score += slot.availableCount;
                if (!slot.isFullyAvailable) {
                    isValid = false;
                }
            }

            if (isValid) {
                slots.push({ startHour: availability[i].hour, score });
            }
        }

        return slots.sort((a, b) => b.score - a.score);
    };

    const handleTimeSlotClick = (day: string, hour: number) => {
        setSelectedTimeSlot({ day, hour });
    };

    const handleConfirmSelection = () => {
        if (selectedTimeSlot) {
            const endHour = selectedTimeSlot.hour + duration;
            onDateChange?.(selectedTimeSlot.day);
            onTimeSelect?.(selectedTimeSlot.day, selectedTimeSlot.hour, endHour);
        }
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {/* Header */}
            <Panel background="surface-main" shadow>
                <div style={{ padding: '24px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '24px' }}>
                        <Text size="36" fontSize="18" lineHeight="24" fontWeight="600">
                            Availability Graph
                        </Text>
                        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '16px' }}>
                            <DatePicker
                                value={selectedDate}
                                onValueChange={onDateChange}
                                format="MMM D, YYYY"
                                size="30"
                            />
                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <Text size="24" fontSize="12" lineHeight="18">Duration:</Text>
                                <input
                                    type="number"
                                    value={duration}
                                    onChange={(e) => setDuration(Number(e.target.value))}
                                    style={{ width: '50px', padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--uui-divider-light)' }}
                                    min="1"
                                    max="8"
                                    step="1"
                                />
                                <Text size="24" fontSize="12" lineHeight="18">h</Text>
                            </div>
                            <Switch
                                label="Work hours only"
                                value={workHoursOnly}
                                onValueChange={setWorkHoursOnly}
                                size="18"
                            />
                            <Button
                                caption="Confirm Selection"
                                color="success"
                                fill="solid"
                                size="36"
                                isDisabled={!selectedTimeSlot}
                                onClick={handleConfirmSelection}
                            />
                        </div>
                    </div>

                    {/* Participants and Room Management */}
                    <div style={{ display: 'flex', gap: '24px' }}>
                        <div style={{ flex: 1 }}>
                            <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                PARTICIPANTS ({selectedPeople.length})
                            </Text>
                            <div style={{ marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                {selectedPeople.map((person) => (
                                    <div
                                        key={person.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            padding: '4px 8px',
                                            background: 'var(--uui-neutral-10)',
                                            borderRadius: '16px',
                                        }}
                                    >
                                        <img
                                            src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${person.name}`}
                                            alt={person.name}
                                            style={{ width: '20px', height: '20px', borderRadius: '50%' }}
                                        />
                                        <Text size="24" fontSize="12" lineHeight="18">{person.name.split(' ')[0]}</Text>
                                        <span
                                            style={{ cursor: 'pointer', fontSize: '14px', lineHeight: '14px' }}
                                            onClick={() => handleRemoveParticipant(person.id)}
                                        >
                                            ×
                                        </span>
                                    </div>
                                ))}
                                {showAddPerson ? (
                                    <PickerInput<Person, number>
                                        dataSource={peopleDs}
                                        value={null}
                                        onValueChange={handleAddParticipant}
                                        selectionMode="single"
                                        valueType="id"
                                        getName={(p) => p.name}
                                        entityName="person"
                                        placeholder="Add person"
                                        size="24"
                                    />
                                ) : (
                                    <Button
                                        caption="+ Add"
                                        fill="ghost"
                                        size="24"
                                        color="info"
                                        onClick={() => setShowAddPerson(true)}
                                    />
                                )}
                            </div>
                        </div>

                        <div style={{ flex: 1 }}>
                            <Text size="24" fontSize="12" lineHeight="18" fontWeight="600" color="secondary">
                                ROOM {selectedRoom && `(${selectedRoom.name})`}
                            </Text>
                            <div style={{ marginTop: '8px' }}>
                                {selectedRoom ? (
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                            padding: '4px 8px',
                                            background: 'var(--uui-neutral-10)',
                                            borderRadius: '16px',
                                            width: 'fit-content',
                                        }}
                                    >
                                        <Text size="24" fontSize="12" lineHeight="18">
                                            {selectedRoom.name} - {selectedRoom.building}
                                        </Text>
                                        <span
                                            style={{ cursor: 'pointer', fontSize: '14px', lineHeight: '14px' }}
                                            onClick={() => onRoomChange?.(null)}
                                        >
                                            ×
                                        </span>
                                    </div>
                                ) : showAddRoom ? (
                                    <PickerInput<Room, number>
                                        dataSource={roomsDs}
                                        value={null}
                                        onValueChange={(id) => {
                                            if (id) onRoomChange?.(id);
                                            setShowAddRoom(false);
                                        }}
                                        selectionMode="single"
                                        valueType="id"
                                        getName={(r) => `${r.name} - ${r.building}`}
                                        entityName="room"
                                        placeholder="Select room"
                                        size="24"
                                    />
                                ) : (
                                    <Button
                                        caption="+ Add Room"
                                        fill="ghost"
                                        size="24"
                                        color="info"
                                        onClick={() => setShowAddRoom(true)}
                                    />
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </Panel>

            {/* Availability Graphs for each day */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '16px' }}>
                {days.map((day) => {
                    const availability = getAvailabilityData(day.date);
                    const bestSlots = getBestTimeSlots(day.date);
                    const maxHeight = 200;

                    return (
                        <Panel key={day.date} background="surface-main" shadow>
                            <div style={{ padding: '16px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                    <Text size="30" fontSize="16" lineHeight="24" fontWeight="600">
                                        {day.label}
                                    </Text>
                                    <Text size="24" fontSize="12" lineHeight="18" color="secondary">
                                        {formatDateForComparison(day.date)}
                                    </Text>
                                </div>

                                {/* Bar Chart */}
                                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: `${maxHeight}px`, marginBottom: '8px' }}>
                                    {availability.map((slot) => {
                                        const percentage = slot.totalCount > 0 ? (slot.availableCount / slot.totalCount) * 100 : 0;
                                        const barHeight = (percentage / 100) * maxHeight;
                                        const isSelected = selectedTimeSlot?.day === day.date && selectedTimeSlot?.hour === slot.hour;
                                        const isBestSlot = bestSlots.length > 0 && bestSlots[0].startHour === slot.hour;

                                        return (
                                            <div
                                                key={slot.hour}
                                                style={{
                                                    flex: 1,
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    alignItems: 'center',
                                                    cursor: slot.isFullyAvailable ? 'pointer' : 'default',
                                                }}
                                                onClick={() => slot.isFullyAvailable && handleTimeSlotClick(day.date, slot.hour)}
                                                title={slot.busyPeople.length > 0 ? `Busy: ${slot.busyPeople.join(', ')}` : 'Everyone available'}
                                            >
                                                <div
                                                    style={{
                                                        width: '100%',
                                                        height: `${barHeight}px`,
                                                        background: isSelected
                                                            ? '#0097A7'
                                                            : isBestSlot
                                                            ? '#4CAF50'
                                                            : slot.isFullyAvailable
                                                            ? '#00BCD4'
                                                            : percentage > 50
                                                            ? '#FFA500'
                                                            : '#FF5252',
                                                        borderRadius: '4px 4px 0 0',
                                                        transition: 'all 0.2s',
                                                        border: isSelected ? '2px solid #006064' : undefined,
                                                    }}
                                                />
                                                <div style={{ marginTop: '4px', textAlign: 'center', width: '100%' }}>
                                                    <Text size="24" fontSize="10" lineHeight="14" color="secondary">
                                                        {slot.hour}:00
                                                    </Text>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Legend and Best Times */}
                                <div style={{ borderTop: '1px solid var(--uui-divider-light)', paddingTop: '12px' }}>
                                    <div style={{ display: 'flex', gap: '16px', marginBottom: '8px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '12px', height: '12px', background: '#4CAF50', borderRadius: '2px' }} />
                                            <Text size="24" fontSize="10" lineHeight="14">Best time</Text>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '12px', height: '12px', background: '#00BCD4', borderRadius: '2px' }} />
                                            <Text size="24" fontSize="10" lineHeight="14">All available</Text>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '12px', height: '12px', background: '#FFA500', borderRadius: '2px' }} />
                                            <Text size="24" fontSize="10" lineHeight="14">Partial</Text>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <div style={{ width: '12px', height: '12px', background: '#FF5252', borderRadius: '2px' }} />
                                            <Text size="24" fontSize="10" lineHeight="14">Busy</Text>
                                        </div>
                                    </div>

                                    {bestSlots.length > 0 && (
                                        <div>
                                            <Text size="24" fontSize="12" lineHeight="18" fontWeight="600">
                                                Suggested times:
                                            </Text>
                                            <div style={{ display: 'flex', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                                                {bestSlots.slice(0, 3).map((slot) => (
                                                    <Button
                                                        key={slot.startHour}
                                                        caption={`${String(slot.startHour).padStart(2, '0')}:00 - ${String(slot.startHour + duration).padStart(2, '0')}:00`}
                                                        fill="outline"
                                                        size="24"
                                                        color="success"
                                                        onClick={() => handleTimeSlotClick(day.date, slot.startHour)}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {bestSlots.length === 0 && (
                                        <Text size="24" fontSize="12" lineHeight="18" color="critical">
                                            No fully available {duration}h slots found
                                        </Text>
                                    )}
                                </div>
                            </div>
                        </Panel>
                    );
                })}
            </div>
        </div>
    );
}