import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, LinkButton, Text } from '@epam/uui';
import { MeetingActions } from './MeetingActions';
import { MeetingStatusIndicator, ParticipantStack } from './Bits';
import type { MeetingFlags } from '../domain/meetingFlow';
import { startOf } from '../domain/meetingFlow';
import type { Meeting, Person, Response, Room } from '../domain/types';
import { formatDate, relativeLabel, todayStr } from '../domain/time';

const responseTone: Record<Response, 'success' | 'warning' | 'critical'> = { Accepted: 'success', Pending: 'warning', Declined: 'critical' };

interface Props {
    meeting: Meeting;
    room?: Room | null;
    host?: Person;
    participants: Person[];
    flags: MeetingFlags;
    now: Date;
    /** The signed-in user, so invited people see their own reply. */
    userId: number;
    showHost?: boolean;
    onCancelled?: () => void;
}

function whenLabel(m: Meeting, now: Date): string | null {
    if (m.status === 'In progress') return 'In progress';
    if (m.status === 'Scheduled' && startOf(m) > now) return `Starts ${relativeLabel(startOf(m), now)}`;
    return null;
}

/** One meeting in a dashboard-style list: time, title, where, who, status and the next action. */
export function MeetingRow({ meeting: m, room, host, participants, flags, now, userId, showHost, onCancelled }: Props) {
    const navigate = useNavigate();
    const isToday = m.date === todayStr(now);
    const invited = m.host !== userId && m.participantIds.includes(userId);
    const reply = m.responses[userId];
    const relative = whenLabel(m, now);
    const place = room ? `${room.name}, ${room.building}` : 'Online';
    const people = `${participants.length} ${participants.length === 1 ? 'participant' : 'participants'}`;

    return (
        <li className="rows__item meeting-row">
            <div className="meeting-row__lead">
                <div className="rows__time">
                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{m.start}</Text>
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{m.end}</Text>
                </div>
                <div className="rows__main">
                    <div className="meeting-row__title">
                        <LinkButton caption={ m.title || 'Untitled meeting' } onClick={ () => navigate(`/meetings/${m.id}`) } />
                        {m.attendanceMethod !== 'None' && <Badge caption={ m.attendanceMethod } size="18" color="info" fill="outline" />}
                        {invited && reply && <Badge caption={ `You: ${reply}` } size="18" color={ responseTone[reply] } fill="outline" />}
                    </div>
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                        {!isToday && `${formatDate(m.date)} · `}{place} · {people}
                        {host && (showHost || m.host !== userId) ? ` · Host: ${host.name}` : ''}
                        {relative ? ` · ${relative}` : ''}
                    </Text>
                </div>
            </div>
            <div className="meeting-row__aside">
                {/* Hidden on phones: the count is already in the line above, and the avatars have no room there. */}
                <span className="meeting-row__people"><ParticipantStack people={ participants } /></span>
                <MeetingStatusIndicator status={ flags.status } />
                <div className="rows__actions">
                    <MeetingActions meeting={ m } room={ room } flags={ flags } size="30" compact onCancelled={ onCancelled } />
                </div>
            </div>
        </li>
    );
}
