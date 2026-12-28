import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, LinkButton, Panel, StatusIndicator, Text } from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { QueryView } from '../../ui/QueryView';
import { SkeletonCard, SkeletonRows } from '../../ui/States';
import { MeetingStatusIndicator, PersonCell } from '../../ui/Bits';
import { MeetingActions } from '../../ui/MeetingActions';
import { ErrorAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { api } from '../../api/client';
import type { MeetingDetail } from '../../api/client';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useMeetingActions } from '../../state/useMeetingActions';
import { useNotify } from '../../state/useNotify';
import { useNow } from '../../state/useNow';
import { attendanceTone, summarize } from '../../domain/attendance';
import type { Tone } from '../../domain/attendance';
import { durationMinutes, meetingFlags, staticWindow } from '../../domain/meetingFlow';
import { isAdmin } from '../../domain/permissions';
import { formatClock, formatDate, formatDateTime, formatDuration } from '../../domain/time';
import { buildingById } from '../../domain/reference';
import type { HistoryAction, MeetingPhase, Person, Response } from '../../domain/types';
import { CalendarIcon, CheckIcon, ClockIcon, GroupIcon, LocationIcon } from '../../icons';
import './meetings.css';

const responseTone: Record<Response, 'success' | 'warning' | 'critical'> = { Accepted: 'success', Pending: 'warning', Declined: 'critical' };

const phaseTone: Record<MeetingPhase, Tone> = {
    'Not Started': 'neutral',
    Started: 'info',
    'Entry QR Active': 'success',
    'In Progress': 'info',
    'Exit QR Active': 'success',
    Ended: 'warning',
    'Attendance Finalized': 'success',
};

const historyLabel: Record<HistoryAction, string> = {
    MEETING_CREATED: 'Meeting created',
    MEETING_UPDATED: 'Meeting updated',
    MEETING_PUBLISHED: 'Draft published',
    MEETING_CANCELLED: 'Meeting cancelled',
    MEETING_STARTED: 'Meeting started',
    MEETING_ENDED: 'Meeting ended',
    QR_SESSION_STARTED: 'QR session started',
    QR_SESSION_STOPPED: 'QR session stopped',
    ATTENDANCE_OVERRIDDEN: 'Attendance changed manually',
    ATTENDANCE_FINALIZED: 'Attendance finalized',
};

const isHttps = (url: string) => /^https:\/\//i.test(url);

function Fact({ icon: Icon, label, children }: { icon: React.ComponentType; label: string; children: React.ReactNode }) {
    return (
        <div className="summary">
            <Icon />
            <div>
                <Text size="none" fontSize="12" lineHeight="18" color="secondary">{label}</Text>
                {children}
            </div>
        </div>
    );
}

const Value = ({ children }: { children: React.ReactNode }) => <Text size="none" fontSize="14" lineHeight="18">{children}</Text>;

function DetailsSkeleton() {
    return (
        <>
            <PageHeader title="Loading meeting..." backTo={ { label: 'Meetings', path: '/meetings' } } />
            <div className="grid grid--main" role="status" aria-busy="true" aria-label="Loading meeting">
                <SkeletonCard lines={ 6 } />
                <Panel background="surface-main" shadow><SkeletonRows rows={ 5 } cols={ 2 } /></Panel>
            </div>
        </>
    );
}

function ParticipantsCard({ detail, user, now }: { detail: MeetingDetail; user: Person; now: Date }) {
    const { meeting: m, participants, records } = detail;
    const recordOf = (id: number) => records?.find((r) => r.participantId === id);
    const showAttendance = !!records && m.attendanceMethod !== 'None' && m.phase !== 'Not Started' && m.status !== 'Draft';
    const flags = meetingFlags(m, user, now);
    const act = useMeetingActions(m.id);
    const mine = m.responses[user.id];

    return (
        <Panel background="surface-main" shadow cx="card">
            <div className="card__head">
                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Participants ({participants.length})</Text>
            </div>
            {flags.canRespond && (
                <div className="card__body" style={ { paddingTop: 0 } }>
                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                        {mine === 'Pending' ? 'You have not replied yet.' : `You replied: ${mine}.`}
                    </Text>
                    <div className="rsvp" role="group" aria-label="Your response">
                        <Button caption="Accept" size="30" color="primary" fill={ mine === 'Accepted' ? 'solid' : 'outline' } isDisabled={ act.busy === 'respond' } rawProps={ { 'aria-pressed': mine === 'Accepted' } } onClick={ () => act.respond('Accepted') } />
                        <Button caption="Decline" size="30" color="critical" fill={ mine === 'Declined' ? 'solid' : 'outline' } isDisabled={ act.busy === 'respond' } rawProps={ { 'aria-pressed': mine === 'Declined' } } onClick={ () => act.respond('Declined') } />
                    </div>
                </div>
            )}
            <ul className="detail-list">
                {participants.map((p) => {
                    const rec = recordOf(p.id);
                    const reply = m.responses[p.id];
                    return (
                        <li key={ p.id } className="detail-list__item">
                            <PersonCell person={ p } note={ p.id === m.host ? 'Host' : p.id === user.id ? 'You' : undefined } />
                            <div className="detail-list__meta">
                                {showAttendance && rec ? (
                                    <StatusIndicator caption={ rec.attendanceStatus } color={ attendanceTone[rec.attendanceStatus] } size="24" fill={ rec.attendanceStatus === 'Present' ? 'solid' : 'outline' } />
                                ) : (
                                    p.id !== m.host && reply && <Badge caption={ reply } size="24" color={ responseTone[reply] } fill="outline" />
                                )}
                            </div>
                        </li>
                    );
                })}
            </ul>
        </Panel>
    );
}

function AttendanceCard({ detail, user, now }: { detail: MeetingDetail; user: Person; now: Date }) {
    const navigate = useNavigate();
    const { meeting: m, records } = detail;
    const flags = meetingFlags(m, user, now);
    const sum = summarize(records ?? []);
    const win = staticWindow(m);
    const cfg = m.attendanceConfig;
    const building = buildingById(cfg?.buildingId);

    return (
        <Panel background="surface-main" shadow cx="card">
            <div className="card__head">
                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Attendance tracking</Text>
                <Badge caption={ m.attendanceMethod } size="24" color="info" fill="outline" />
            </div>
            <div className="card__body">
                <div className="detail-grid">
                    <div className="detail-block">
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Stage</Text>
                        <StatusIndicator caption={ m.phase } color={ phaseTone[m.phase] } size="24" fill="outline" />
                    </div>
                    <div className="detail-block">
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Present</Text>
                        <Text size="none" fontSize="20" lineHeight="24" fontWeight="600">{sum.present} / {sum.total}</Text>
                    </div>
                </div>

                {m.attendanceMethod === 'Static QR' && win && (
                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                        One QR code, scanned once. Scans are accepted from {formatClock(win.opens.toISOString())} to {formatClock(win.closes.toISOString())} ({cfg?.windowMinutes} minutes either side of the start).
                    </Text>
                )}
                {m.attendanceMethod === 'Dynamic QR' && (
                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                        The host opens an entry session and an exit session. The code rotates every few seconds, so participants must be in the room to scan.
                    </Text>
                )}
                {cfg?.requireLocation && building && (
                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">Location is checked against {building.name} (within {cfg.buildingRadius} m).</Text>
                )}

                {sum.needsReview > 0 && (
                    <WarningAlertLine size="36">{sum.needsReview} participant{sum.needsReview > 1 ? 's' : ''} need{sum.needsReview === 1 ? 's' : ''} review before attendance can be finalized.</WarningAlertLine>
                )}

                {(flags.canReview || flags.canViewStaticQr || flags.canOpenPresenter) && (
                    <div className="tags">
                        {flags.canOpenPresenter && <LinkButton caption="Open QR presenter" onClick={ () => navigate(`/meetings/${m.id}/qr/dynamic`) } />}
                        {flags.canViewStaticQr && <LinkButton caption="View static QR" onClick={ () => navigate(`/meetings/${m.id}/qr/static`) } />}
                        {flags.canReview && <LinkButton caption={ flags.isFinalized ? 'View attendance records' : 'Review attendance' } icon={ CheckIcon } onClick={ () => navigate(`/meetings/${m.id}/attendance/review`) } />}
                    </div>
                )}
            </div>
        </Panel>
    );
}

function Content({ detail }: { detail: MeetingDetail }) {
    const navigate = useNavigate();
    const notify = useNotify();
    const { user } = useCurrentUser();
    const now = useNow(15_000);
    const { meeting: m, room, host, history, myRecord } = detail;
    const flags = meetingFlags(m, user, now);
    const admin = isAdmin(user);
    const showAttendanceCard = (flags.isHost || admin) && m.attendanceMethod !== 'None' && m.status !== 'Draft' && m.status !== 'Cancelled';
    const showMyAttendance = !showAttendanceCard && m.attendanceMethod !== 'None' && m.participantIds.includes(user.id) && m.host !== user.id && m.status !== 'Draft';

    return (
        <>
            <PageHeader
                title={ m.title || 'Untitled draft' }
                subtitle={ `${formatDate(m.date, { year: true })}, ${m.start}-${m.end}` }
                backTo={ { label: 'Meetings', path: '/meetings' } }
                actions={ (
                    <MeetingActions
                        meeting={ m }
                        room={ room }
                        flags={ flags }
                        onCancelled={ () => { notify.success(m.status === 'Draft' ? 'Draft discarded.' : 'Meeting cancelled.'); navigate('/meetings'); } }
                    />
                ) }
            />

            <div className="form-alerts" aria-live="polite">
                {m.status === 'Cancelled' && (
                    <ErrorAlertLine>
                        This meeting was cancelled.{m.cancelNote ? ` Note from the host: ${m.cancelNote}` : ''}
                    </ErrorAlertLine>
                )}
                {m.status === 'Draft' && (
                    <WarningAlertLine actions={ flags.canEdit ? [{ name: 'EDIT DRAFT', action: () => navigate(`/meetings/${m.id}/edit`) }] : undefined }>
                        This meeting is a draft. Only you can see it until you publish it.
                    </WarningAlertLine>
                )}
                {flags.status === 'Missed' && <WarningAlertLine>This meeting was never started and its time has passed.</WarningAlertLine>}
            </div>

            <div className="grid grid--main">
                <div className="stack">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body card__body--lg">
                            <div className="detail-head">
                                <MeetingStatusIndicator status={ flags.status } />
                                <Badge caption={ m.type } color="info" fill="outline" size="24" />
                            </div>
                            <div className="detail-grid">
                                <Fact icon={ CalendarIcon } label="Date"><Value>{formatDate(m.date, { year: true })}</Value></Fact>
                                <Fact icon={ ClockIcon } label="Time"><Value>{m.start} - {m.end} ({formatDuration(durationMinutes(m))})</Value></Fact>
                                <Fact icon={ LocationIcon } label="Location">
                                    <Value>{room ? `${room.name}, ${room.building}${room.floor !== null ? `, floor ${room.floor}` : ''}` : 'Online'}</Value>
                                    {m.link && isHttps(m.link) && <a className="link-external" href={ m.link } target="_blank" rel="noopener noreferrer">Join online<span className="sr-only"> (opens in a new tab)</span></a>}
                                </Fact>
                                <Fact icon={ GroupIcon } label="Host"><Value>{host.name}</Value></Fact>
                            </div>
                            <div>
                                <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">Agenda</Text>
                                <Text size="none" fontSize="14" lineHeight="24" color="secondary">{m.agenda || 'No agenda was added.'}</Text>
                            </div>
                        </div>
                    </Panel>

                    {showMyAttendance && (
                        <Panel background="surface-main" shadow cx="card">
                            <div className="card__head">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Your attendance</Text>
                                <Badge caption={ m.attendanceMethod } size="24" color="info" fill="outline" />
                            </div>
                            <div className="card__body">
                                <StatusIndicator caption={ myRecord?.attendanceStatus ?? 'Not Marked' } color={ attendanceTone[myRecord?.attendanceStatus ?? 'Not Marked'] } size="24" fill="outline" />
                                {flags.canScan
                                    ? <Text size="none" fontSize="14" lineHeight="18" color="secondary">Attendance is open. Scan the QR code shown by the host to mark yourself present.</Text>
                                    : <Text size="none" fontSize="14" lineHeight="18" color="secondary">{myRecord?.attendanceStatus === 'Needs Review' ? 'Your scan needs a decision from the host.' : 'The host will tell you when to scan.'}</Text>}
                            </div>
                        </Panel>
                    )}

                    {showAttendanceCard && <AttendanceCard detail={ detail } user={ user } now={ now } />}

                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__head">
                            <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" rawProps={ { role: 'heading', 'aria-level': 2 } }>Activity</Text>
                        </div>
                        {history.length === 0 ? (
                            <div className="rows__empty"><Text size="none" fontSize="14" lineHeight="18" color="secondary">Nothing has happened yet.</Text></div>
                        ) : (
                            <ul className="activity">
                                {history.map((h) => (
                                    <li key={ h.id } className="activity__item">
                                        <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{historyLabel[h.action]}</Text>
                                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">{h.actor} · {formatDateTime(h.at)}</Text>
                                        {h.detail && <Text size="none" fontSize="12" lineHeight="18" color="secondary">{h.detail}</Text>}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Panel>
                </div>

                <aside className="stack">
                    <ParticipantsCard detail={ detail } user={ user } now={ now } />
                </aside>
            </div>
        </>
    );
}

export function MeetingDetails() {
    const navigate = useNavigate();
    const { id } = useParams();
    const { user } = useCurrentUser();
    const query = useLiveQuery(() => api.getMeeting(Number(id)), [id, user.id]);

    return (
        <AppShell>
            <QueryView
                query={ query }
                skeleton={ <DetailsSkeleton /> }
                errorTitle="We couldn't load this meeting"
                missing={ {
                    title: 'Meeting not found',
                    description: 'This meeting may have been cancelled or deleted, or you may not have access to it. Check the link or go back to your meetings.',
                    actionLabel: 'Back to meetings',
                    onAction: () => navigate('/meetings'),
                } }
            >
                {(detail) => <Content detail={ detail } />}
            </QueryView>
        </AppShell>
    );
}
