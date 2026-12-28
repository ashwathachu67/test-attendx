import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@epam/uui';
import { CancelMeetingDialog } from './CancelMeetingDialog';
import { SubmitButton } from './FormKit';
import { useMeetingActions } from '../state/useMeetingActions';
import type { MeetingFlags } from '../domain/meetingFlow';
import type { Meeting, Room } from '../domain/types';
import { CheckIcon, EditIcon, SearchIcon } from '../icons';

interface Props {
    meeting: Meeting;
    room?: Room | null;
    flags: MeetingFlags;
    size?: '30' | '36';
    /** Rows show only the next step; the details page shows everything available. */
    compact?: boolean;
    onCancelled?: () => void;
}

/** The buttons for a meeting, derived from `meetingFlags` so every screen offers the same actions in the same order. */
export function MeetingActions({ meeting: m, room, flags: f, size = '36', compact, onCancelled }: Props) {
    const navigate = useNavigate();
    const act = useMeetingActions(m.id);
    const [cancelling, setCancelling] = useState(false);
    const go = (path: string) => () => navigate(path);
    const busy = act.busy !== null;
    const out = { fill: 'outline', color: 'secondary' } as const;

    const primary: React.ReactNode[] = [];
    if (f.canStart) primary.push(<SubmitButton size={ size } key="start" caption="Start meeting" pendingCaption="Starting..." pending={ act.busy === 'start' } isDisabled={ busy } onClick={ act.start } />);
    if (f.canStartEntry && m.phase === 'Started') primary.push(<SubmitButton size={ size } key="entry" caption="Start entry QR" pendingCaption="Opening..." pending={ act.busy === 'entry' } isDisabled={ busy } onClick={ () => act.startSession('Entry') } />);
    if (f.canOpenPresenter) primary.push(<Button key="present" caption="Open QR" size={ size } color="primary" onClick={ go(`/meetings/${m.id}/qr/dynamic`) } />);
    if (f.canStartExit) primary.push(<SubmitButton size={ size } key="exit" caption="Start exit QR" pendingCaption="Opening..." pending={ act.busy === 'exit' } isDisabled={ busy } onClick={ () => act.startSession('Exit') } />);
    if (f.canViewStaticQr) primary.push(<Button key="static" caption="View QR" size={ size } icon={ SearchIcon } { ...(f.canStart ? out : { color: 'primary' as const }) } onClick={ go(`/meetings/${m.id}/qr/static`) } />);
    if (f.canScan) primary.push(<Button key="scan" caption="Scan QR" size={ size } color="primary" onClick={ go(`/meetings/${m.id}/scan`) } />);
    if (f.canReview) primary.push(<Button key="review" caption={ f.isFinalized ? 'View attendance' : 'Review attendance' } size={ size } icon={ CheckIcon } { ...(f.needsReview ? { color: 'primary' as const } : out) } onClick={ go(`/meetings/${m.id}/attendance/review`) } />);

    const secondary: React.ReactNode[] = [];
    if (f.canStopQr) secondary.push(<SubmitButton size={ size } key="stop" caption="Stop QR" pendingCaption="Stopping..." pending={ act.busy === 'stop' } isDisabled={ busy } onClick={ act.stopSession } />);
    if (f.canEnd) secondary.push(<Button key="end" caption="End meeting" size={ size } fill="outline" color="critical" isDisabled={ busy } onClick={ act.end } />);
    if (f.canEdit) secondary.push(<Button key="edit" caption={ m.status === 'Draft' ? 'Edit draft' : 'Edit' } size={ size } icon={ EditIcon } { ...out } onClick={ go(`/meetings/${m.id}/edit`) } />);
    if (f.canCancel && !compact) secondary.push(<Button key="cancel" caption={ m.status === 'Draft' ? 'Discard draft' : 'Cancel meeting' } size={ size } fill="outline" color="critical" onClick={ () => setCancelling(true) } />);

    const shown = compact ? [...primary.slice(0, 1), ...secondary.filter((n) => (n as React.ReactElement).key === 'edit')] : [...primary, ...secondary];

    return (
        <>
            {shown}
            {cancelling && (
                <CancelMeetingDialog
                    meeting={ m }
                    room={ room }
                    onClose={ () => setCancelling(false) }
                    onDone={ () => { setCancelling(false); onCancelled?.(); } }
                />
            )}
        </>
    );
}
