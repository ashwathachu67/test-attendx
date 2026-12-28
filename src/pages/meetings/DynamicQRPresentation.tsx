import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Panel, ProgressBar, Text } from '@epam/uui';
import { PageHeader } from '../../ui/PageHeader';
import { SkeletonCard } from '../../ui/States';
import { QrImage } from '../../ui/QrImage';
import { SubmitButton } from '../../ui/FormKit';
import { WarningAlertLine } from '../../ui/Alerts';
import { api } from '../../api/client';
import { isApiError } from '../../api/errors';
import { meetingFlags } from '../../domain/meetingFlow';
import { QR_ROTATION_SECONDS, SHORT_CODE_ROTATION_SECONDS, scanUrl } from '../../domain/qr';
import { formatClock, formatDate } from '../../domain/time';
import type { QRSession } from '../../domain/types';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useMeetingActions } from '../../state/useMeetingActions';
import { useNotify } from '../../state/useNotify';
import { useNow } from '../../state/useNow';
import { ClockIcon } from '../../icons';
import { copyText, HostPage, NotApplicable, ShortCodeBox } from './attendanceShared';
import './attendance.css';

type QrData = Awaited<ReturnType<typeof api.getQrState>>;

/**
 * While a session is active this page is the "rotator": it asks the API for a fresh code every few seconds.
 * Warns (without blocking) when the service cannot be reached, and catches up as soon as the tab is visible again.
 */
function useRotator(meetingId: number, active: boolean): { reconnecting: boolean } {
    const [reconnecting, setReconnecting] = useState(false);
    const inFlight = useRef(false);

    useEffect(() => {
        if (!active) {
            setReconnecting(false);
            return undefined;
        }
        let stopped = false;
        const rotate = async () => {
            if (inFlight.current || stopped) return;
            inFlight.current = true;
            try {
                await api.rotateQr(meetingId);
                if (!stopped) setReconnecting(false);
            } catch (e) {
                // "No active session" / permission errors mean the session ended elsewhere: the live query will say so.
                if (!stopped && (!isApiError(e) || e.code === 'UNAVAILABLE')) setReconnecting(true);
            } finally {
                inFlight.current = false;
            }
        };
        const timer = setInterval(rotate, QR_ROTATION_SECONDS * 1000);
        const onVisible = () => { if (document.visibilityState === 'visible') void rotate(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            stopped = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [meetingId, active]);

    return { reconnecting };
}

const mmss = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function Countdown({ session }: { session: QRSession }) {
    const now = useNow(250);
    const elapsed = Math.floor((now.getTime() - new Date(session.lastRotatedAt).getTime()) / 1000);
    const left = Math.min(QR_ROTATION_SECONDS, Math.max(0, QR_ROTATION_SECONDS - elapsed));
    return (
        <span className="presenter__countdown">
            <ClockIcon />
            <Text size="none" fontSize="14" lineHeight="18" color="secondary">Rotates in {left}s</Text>
        </span>
    );
}

/** The typeable code changes far less often than the QR, so say when, or people will race the clock. */
function ShortCodeTimer({ issuedAt }: { issuedAt: string }) {
    const now = useNow(1000);
    const left = SHORT_CODE_ROTATION_SECONDS - Math.floor((now.getTime() - new Date(issuedAt).getTime()) / 1000);
    return <Text size="none" fontSize="12" lineHeight="18" color="secondary">{left > 0 ? `New code in ${left}s. The previous one still works for a short while.` : 'New code any moment.'}</Text>;
}

function Elapsed({ since, until }: { since: string; until?: string | null }) {
    const now = useNow(1000);
    const end = until ? new Date(until).getTime() : now.getTime();
    return <>{mmss(Math.max(0, Math.floor((end - new Date(since).getTime()) / 1000)))}</>;
}

export function DynamicQRPresentation() {
    const { id } = useParams();
    const meetingId = Number(id);
    const { user } = useCurrentUser();
    const query = useLiveQuery(() => api.getQrState(meetingId), [meetingId, user.id]);

    return (
        <HostPage
            query={ query }
            meetingId={ meetingId }
            deniedText="Only the meeting host can start and control QR sessions."
            skeleton={ <><PageHeader title="Loading..." /><SkeletonCard lines={ 8 } /></> }
        >
            {(data) => <Presenter data={ data } />}
        </HostPage>
    );
}

function Presenter({ data }: { data: QrData }) {
    const { meeting, session, scanned, totalParticipants } = data;
    const navigate = useNavigate();
    const notify = useNotify();
    const { user } = useCurrentUser();
    const now = useNow(15_000);
    const act = useMeetingActions(meeting.id);
    const flags = meetingFlags(meeting, user, now);
    const stageRef = useRef<HTMLDivElement>(null);
    const [fullscreen, setFullscreen] = useState(false);

    const active = !!session && !session.endedAt;
    const { reconnecting } = useRotator(meeting.id, active);
    const back = { label: 'Meeting details', path: `/meetings/${meeting.id}` };

    useEffect(() => {
        const onChange = () => setFullscreen(!!document.fullscreenElement);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    const toggleFullscreen = async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await stageRef.current?.requestFullscreen();
        } catch {
            notify.warning('Full screen is not available in this browser.');
        }
    };

    const link = active && session ? scanUrl(meeting.id, session.currentQRCode) : '';
    const qr = useMemo(
        () => (link ? <QrImage value={ link } size={ 420 } label={ `${session!.type} QR code for ${meeting.title}. It changes every ${QR_ROTATION_SECONDS} seconds.` } /> : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [link],
    );

    if (meeting.attendanceMethod !== 'Dynamic QR') {
        return <><PageHeader title={ meeting.title } backTo={ back } /><NotApplicable meetingId={ meeting.id } title="No dynamic QR session" description="This meeting does not use dynamic QR attendance." /></>;
    }

    const validScans = scanned.filter((s) => s.scan.validationStatus === 'Valid').length;
    const pct = totalParticipants ? Math.round((scanned.length / totalParticipants) * 100) : 0;
    const sessionLabel = session ? `${session.type} session` : 'QR session';

    // --- Not running: summary / next steps -----------------------------------------------------------------
    if (!active) {
        const nextSteps: React.ReactNode[] = [];
        if (flags.canStartExit) nextSteps.push(<SubmitButton key="exit" caption="Start exit session" pendingCaption="Opening..." pending={ act.busy === 'exit' } isDisabled={ act.busy !== null } onClick={ () => act.startSession('Exit') } />);
        if (flags.canStartEntry && !flags.canStartExit) nextSteps.push(<SubmitButton key="entry" caption="Start entry session" pendingCaption="Opening..." pending={ act.busy === 'entry' } isDisabled={ act.busy !== null } onClick={ () => act.startSession('Entry') } />);
        else if (flags.canStartEntry) nextSteps.push(<Button key="entry" caption="Reopen entry session" fill="outline" color="secondary" isDisabled={ act.busy !== null } onClick={ () => act.startSession('Entry') } />);
        if (flags.canEnd) nextSteps.push(<SubmitButton key="end" caption="End meeting" pendingCaption="Ending..." pending={ act.busy === 'end' } isDisabled={ act.busy !== null } onClick={ act.end } />);
        if (flags.canReview) nextSteps.push(<Button key="review" caption="Review attendance" color="primary" onClick={ () => navigate(`/meetings/${meeting.id}/attendance/review`) } />);

        const ended = meeting.phase === 'Ended' || meeting.phase === 'Attendance Finalized';
        const title = session ? `${session.type} session stopped` : ended ? 'This meeting has ended' : 'No QR session is running';
        const description = session
            ? `${scanned.length} of ${totalParticipants} participants scanned during the ${session.type.toLowerCase()} session. ${ended ? 'The meeting has ended: review attendance next.' : 'Choose what happens next.'}`
            : meeting.status === 'In progress'
                ? 'Open an entry session so participants can scan in. The code changes every few seconds while the session runs.'
                : meeting.status === 'Scheduled'
                    ? 'Start the meeting from its details page before opening a QR session.'
                    : `This meeting is ${meeting.status.toLowerCase()}, so QR sessions are closed.`;

        return (
            <>
                <PageHeader title={ meeting.title } subtitle={ `${formatDate(meeting.date)}, ${meeting.start} - ${meeting.end}` } backTo={ back } />
                <Panel background="surface-main" shadow cx="card">
                    <div className="presenter__summary" style={ { margin: '0 auto' } } role="status">
                        <Text size="none" fontSize="20" lineHeight="24" fontWeight="600">{title}</Text>
                        <Text size="none" fontSize="14" lineHeight="24" color="secondary">{description}</Text>
                        <div className="presenter__toolbar">
                            {nextSteps}
                            <Button caption="Back to meeting" fill="outline" color="secondary" onClick={ () => navigate(back.path) } />
                        </div>
                    </div>
                </Panel>
                {scanned.length > 0 && (
                    <div className="mt-18">
                        <ScanList scanned={ scanned } title={ session ? `${session.type} scans` : 'Scans' } />
                    </div>
                )}
            </>
        );
    }

    // --- Running ------------------------------------------------------------------------------------------
    const copyLink = async () => (await copyText(link) ? notify.success('Scan link copied. It is only valid for a few seconds.') : notify.error('Could not copy the link.'));

    return (
        <div ref={ stageRef } className={ fullscreen ? 'presenter presenter--full' : 'presenter' }>
            {reconnecting && (
                <div className="form-alerts"><WarningAlertLine>Reconnecting... participants may see expired codes until the connection returns.</WarningAlertLine></div>
            )}
            <div className="qr-presentation">
                <div className="qr-presentation__header">
                    <div>
                        <Text size="none" fontSize="24" lineHeight="30" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 1 } }>{meeting.title}</Text>
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">{formatDate(meeting.date)}, {meeting.start} - {meeting.end}</Text>
                    </div>
                    <Badge caption={ sessionLabel } size="36" color="success" fill="solid" />
                </div>

                <div className="qr-presentation__main">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="qr-presentation__code presenter__qr">
                            {qr}
                            <Countdown session={ session! } />
                            <span className="qr-caption" aria-label="Current code">{session!.currentQRCode}</span>
                            {session!.shortCodes.length > 0 && (
                                <ShortCodeBox code={ session!.shortCodes[session!.shortCodes.length - 1].code }>
                                    <ShortCodeTimer issuedAt={ session!.shortCodes[session!.shortCodes.length - 1].issuedAt } />
                                </ShortCodeBox>
                            )}
                            <div className="presenter__toolbar">
                                <Button caption="Copy scan link" fill="outline" color="secondary" size="30" onClick={ copyLink } />
                                {document.fullscreenEnabled && <Button caption={ fullscreen ? 'Exit full screen' : 'Full screen' } fill="outline" color="secondary" size="30" onClick={ toggleFullscreen } />}
                            </div>
                            <Text size="none" fontSize="12" lineHeight="18" color="tertiary">Keep this page open and visible. Codes only change while it is.</Text>
                        </div>
                    </Panel>
                </div>

                <div className="qr-presentation__sidebar">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body">
                            <div className="metric">
                                <Text size="none" fontSize="12" lineHeight="18" color="secondary">Session time</Text>
                                <Text size="none" fontSize="20" lineHeight="24" fontWeight="600"><Elapsed since={ session!.startedAt } /></Text>
                            </div>
                            <div className="metric" aria-live="polite">
                                <Text size="none" fontSize="12" lineHeight="18" color="secondary">Scans</Text>
                                <Text size="none" fontSize="20" lineHeight="24" fontWeight="600">{validScans} / {totalParticipants}</Text>
                                <ProgressBar progress={ pct } hideLabel size="12" />
                                {scanned.length > validScans && <Text size="none" fontSize="12" lineHeight="18" color="warning">{scanned.length - validScans} flagged for review</Text>}
                            </div>
                            <ScanList scanned={ scanned } title="Recent scans" bare />
                            <div className="form-actions form-actions--end" style={ { marginTop: '12px' } }>
                                <SubmitButton caption="Stop QR session" color="critical" pending={ act.busy === 'stop' } pendingCaption="Stopping..." isDisabled={ act.busy !== null } onClick={ act.stopSession } />
                            </div>
                        </div>
                    </Panel>
                </div>
            </div>
        </div>
    );
}

function ScanList({ scanned, title, bare }: { scanned: QrData['scanned']; title: string; bare?: boolean }) {
    const list = scanned.length === 0 ? (
        <Text size="none" fontSize="14" lineHeight="18" color="secondary">No scans yet. Waiting for participants...</Text>
    ) : (
        <ul className="rows scan-list" aria-label={ title }>
            {scanned.map(({ participant, scan }) => (
                <li key={ scan.id } className="rows__item">
                    <div className="rows__main">
                        <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{participant.name}</Text>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">{formatClock(scan.scannedAt)}</Text>
                    </div>
                    <Badge caption={ scan.validationStatus === 'Valid' ? 'Valid' : `Needs review: ${scan.validationStatus}` } size="18" color={ scan.validationStatus === 'Valid' ? 'success' : 'warning' } fill="outline" />
                </li>
            ))}
        </ul>
    );
    if (bare) {
        return <><Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{title}</Text>{list}</>;
    }
    return (
        <Panel background="surface-main" shadow cx="card">
            <div className="card__body">
                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">{title}</Text>
                {list}
            </div>
        </Panel>
    );
}
