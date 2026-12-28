import React from 'react';
import { Avatar, AvatarStack, StatusIndicator, Text } from '@epam/uui';
import { avatarUrl } from './avatar';
import type { DisplayStatus, Person, RoomStatus } from '../domain/types';
import type { Tone } from '../domain/attendance';

const meetingTone: Record<DisplayStatus, Tone> = {
    Scheduled: 'info',
    'In progress': 'success',
    Completed: 'neutral',
    Cancelled: 'critical',
    Draft: 'warning',
    Missed: 'warning',
};
const roomTone: Record<RoomStatus, Tone> = { Available: 'success', Occupied: 'info', Maintenance: 'critical' };

export function MeetingStatusIndicator({ status }: { status: DisplayStatus }) {
    return <StatusIndicator caption={ status } color={ meetingTone[status] } size="24" fill="outline" />;
}

export function RoomStatusIndicator({ status }: { status: RoomStatus }) {
    return <StatusIndicator caption={ status } color={ roomTone[status] } size="24" fill="outline" />;
}

export function ParticipantStack({ people, max = 4 }: { people: Pick<Person, 'name'>[]; max?: number }) {
    return (
        <AvatarStack
            avatarSize="24"
            direction="right"
            avatarsCount={ max }
            urlArray={ people.map((p) => avatarUrl(p.name)) }
            rawProps={ { 'aria-label': `${people.length} participants` } }
        />
    );
}

export function PersonCell({ person, showEmail = true, note }: { person: Pick<Person, 'name' | 'email'>; showEmail?: boolean; note?: string }) {
    return (
        <div className="person">
            <Avatar img={ avatarUrl(person.name) } size="36" alt={ person.name } />
            <div className="person__text">
                <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{person.name}{note ? <span className="person__note"> · {note}</span> : null}</Text>
                {showEmail && <Text size="none" fontSize="12" lineHeight="18" color="secondary">{person.email}</Text>}
            </div>
        </div>
    );
}
