import { useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Panel, ProgressBar, Text } from '@epam/uui';
import { PageHeader } from '../../ui/PageHeader';
import { EmptyState, SkeletonCard } from '../../ui/States';
import { QrCanvas, QrImage } from '../../ui/QrImage';
import { api } from '../../api/client';
import { buildingById } from '../../domain/reference';
import { meetingFlags, startOf, staticQrState, staticWindow, START_EARLY_MINUTES } from '../../domain/meetingFlow';
import { scanUrl } from '../../domain/qr';
import { formatClock, formatDate, relativeLabel } from '../../domain/time';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useNotify } from '../../state/useNotify';
import { useNow } from '../../state/useNow';
import { CalendarIcon, ClockIcon, DownloadIcon, ErrorIcon, LocationIcon } from '../../icons';
import { copyText, fileSlug, HostPage, NotApplicable, ShortCodeBox } from './attendanceShared';
import './attendance.css';

type AttendanceData = Awaited<ReturnType<typeof api.getAttendance>>;

export function StaticQRPreview() {
    const { id } = useParams();
    const meetingId = Number(id);
    const { user } = useCurrentUser();
    const query = useLiveQuery(() => api.getAttendance(meetingId), [meetingId, user.id]);

    return (
        <HostPage
            query={ query }
            meetingId={ meetingId }
            deniedText="Only the meeting host can view the attendance QR code."
            skeleton={ <><PageHeader title="Loading..." /><SkeletonCard lines={ 8 } /></> }
        >
            {(data) => <StaticQrContent data={ data } />}
        </HostPage>
    );
}

function StaticQrContent({ data }: { data: AttendanceData }) {
    const { meeting, records, people } = data;
    const navigate = useNavigate();
    const notify = useNotify();
    const { user } = useCurrentUser();
    const now = useNow(10_000);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const flags = meetingFlags(meeting, user, now);
    const back = { label: 'Meeting details', path: `/meetings/${meeting.id}` };
    const header = <PageHeader title={ meeting.title } subtitle="Static QR code" backTo={ back } />;

    const cfg = meeting.attendanceConfig;
    const win = staticWindow(meeting);
    const building = buildingById(cfg?.buildingId);
    const url = meeting.staticQRCode ? scanUrl(meeting.id, meeting.staticQRCode) : '';

    // Participants other than the host, and what they have scanned so far.
    const others = records.filter((r) => r.participantId !== meeting.host);
    const scanned = useMemo(
        () => others.filter((r) => r.entryScan).sort((a, b) => b.entryScan!.scannedAt.localeCompare(a.entryScan!.scannedAt)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [records],
    );
    const presentCount = others.filter((r) => r.attendanceStatus === 'Present').length;
    const reviewCount = others.filter((r) => r.attendanceStatus === 'Needs Review').length;
    const personOf = (pid: number) => people.find((p) => p.id === pid);

    if (meeting.attendanceMethod !== 'Static QR') {
        return <>{header}<NotApplicable meetingId={ meeting.id } title="No static QR code" description="This meeting does not use static QR attendance. Change the attendance method by editing the meeting before it starts." /></>;
    }
    if (!flags.canViewStaticQr || !url) {
        return <>{header}<NotApplicable meetingId={ meeting.id } title="No QR code available" description={ meeting.status === 'Draft' ? 'Publish the meeting to get its attendance QR code.' : `This meeting is ${meeting.status.toLowerCase()}, so its QR code is no longer available.` } /></>;
    }

    const qrState = staticQrState(meeting, now);

    if (qrState === 'not-ready') {
        const lead = Math.max(START_EARLY_MINUTES, cfg?.windowMinutes ?? 15);
        const opens = new Date(startOf(meeting).getTime() - lead * 60000);
        return (
            <>
                {header}
                <EmptyState
                    icon={ ClockIcon }
                    title="QR code not ready yet"
                    description={ `The attendance QR code becomes available ${lead} minutes before the meeting, at ${formatClock(opens.toISOString())} (${relativeLabel(opens, now)}). This page updates by itself.` }
                    actionLabel="Back to meeting"
                    onAction={ () => navigate(back.path) }
                />
            </>
        );
    }

    if (qrState === 'closed') {
        return (
            <>
                {header}
                <EmptyState
                    icon={ ErrorIcon }
                    title="QR code expired"
                    description={ win ? `The attendance window closed at ${formatClock(win.closes.toISOString())}. Participants can no longer scan this code.` : 'Participants can no longer scan this code.' }
                    actionLabel={ flags.canReview ? 'Review attendance' : 'Back to meeting' }
                    onAction={ () => navigate(flags.canReview ? `/meetings/${meeting.id}/attendance/review` : back.path) }
                    secondaryLabel={ flags.canReview ? 'Back to meeting' : undefined }
                    onSecondary={ () => navigate(back.path) }
                />
            </>
        );
    }

    const download = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.toBlob((blob) => {
            if (!blob) {
                notify.error('Could not create the image. Try copying the link instead.');
                return;
            }
            const href = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = href;
            a.download = `${fileSlug(meeting.title)}-attendance-qr.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(href), 1000);
        }, 'image/png');
    };

    const copy = async () => (await copyText(url) ? notify.success('Scan link copied.') : notify.error('Could not copy the link. Select it manually.'));

    const share = async () => {
        try {
            await navigator.share({ title: `Attendance: ${meeting.title}`, text: `Scan to mark your attendance for ${meeting.title}.`, url });
        } catch (e) {
            if ((e as { name?: string }).name !== 'AbortError') notify.error('Sharing failed. Copy the link instead.');
        }
    };

    const total = others.length;
    const pct = total ? Math.round((scanned.length / total) * 100) : 0;

    return (
        <>
            {header}
            <div className="grid grid--main">
                <div className="stack">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body card__body--lg">
                            <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">QR code for attendance</Text>
                            <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                                Show or share this code. Each participant scans it once during the attendance window to mark their presence.
                            </Text>
                            <div className="qr-presentation__code">
                                <QrImage value={ url } size={ 300 } label={ `Static QR code for ${meeting.title}` } />
                                <span className="qr-caption">{meeting.staticQRCode}</span>
                                {meeting.staticShortCode && (
                                    <ShortCodeBox code={ meeting.staticShortCode }>
                                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Type it on the scan page. It works during the same attendance window as the QR code.</Text>
                                    </ShortCodeBox>
                                )}
                            </div>
                            <QrCanvas ref={ canvasRef } value={ url } />
                            <div className="form-actions form-actions--end">
                                <Button caption="Download QR" icon={ DownloadIcon } fill="outline" color="secondary" onClick={ download } />
                                <Button caption="Copy link" fill="outline" color="secondary" onClick={ copy } />
                                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && <Button caption="Share" color="primary" onClick={ share } />}
                            </div>
                        </div>
                    </Panel>
                </div>

                <aside className="stack">
                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body" aria-live="polite">
                            <div className="card__head card__head--flush">
                                <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Live attendance</Text>
                                <Badge caption={ `${scanned.length} / ${total} scanned` } size="24" color={ scanned.length === total && total > 0 ? 'success' : 'info' } fill="outline" />
                            </div>
                            <ProgressBar progress={ pct } hideLabel size="12" />
                            <div className="chips">
                                <Badge caption={ `${presentCount} present` } size="24" color="success" fill="outline" />
                                {reviewCount > 0 && <Badge caption={ `${reviewCount} need review` } size="24" color="warning" fill="outline" />}
                            </div>
                            {scanned.length === 0 ? (
                                <Text size="none" fontSize="14" lineHeight="18" color="secondary">No scans yet. This list updates as people scan.</Text>
                            ) : (
                                <ul className="rows scanned-list" aria-label="People who have scanned">
                                    {scanned.map((r) => (
                                        <li key={ r.participantId } className="rows__item">
                                            <div className="rows__main">
                                                <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{personOf(r.participantId)?.name ?? 'Participant'}</Text>
                                                <Text size="none" fontSize="12" lineHeight="18" color="secondary">{formatClock(r.entryScan!.scannedAt)}</Text>
                                            </div>
                                            <Badge
                                                caption={ r.attendanceStatus === 'Present' ? 'Present' : `Needs review: ${r.entryScan!.validationStatus}` }
                                                size="18"
                                                color={ r.attendanceStatus === 'Present' ? 'success' : 'warning' }
                                                fill="outline"
                                            />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </Panel>

                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body">
                            <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Attendance configuration</Text>
                            <div className="summary">
                                <CalendarIcon />
                                <div>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Meeting time</Text>
                                    <Text size="none" fontSize="14" lineHeight="18">{formatDate(meeting.date)}</Text>
                                    <Text size="none" fontSize="14" lineHeight="18">{meeting.start} - {meeting.end}</Text>
                                </div>
                            </div>
                            <div className="summary">
                                <ClockIcon />
                                <div>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Attendance window</Text>
                                    {win && (
                                        <Text size="none" fontSize="14" lineHeight="18">
                                            {formatClock(win.opens.toISOString())} - {formatClock(win.closes.toISOString())}
                                        </Text>
                                    )}
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{cfg?.windowMinutes} minutes before and after the start time</Text>
                                </div>
                            </div>
                            <div className="summary">
                                <LocationIcon />
                                <div>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Location validation</Text>
                                    {cfg?.requireLocation ? (
                                        <>
                                            <Text size="none" fontSize="14" lineHeight="18">{building?.name ?? 'Unknown building'}</Text>
                                            <Text size="none" fontSize="12" lineHeight="18" color="secondary">Within {cfg.buildingRadius} m of the building</Text>
                                        </>
                                    ) : (
                                        <Text size="none" fontSize="14" lineHeight="18">Not required</Text>
                                    )}
                                </div>
                            </div>
                        </div>
                    </Panel>

                    <Panel background="surface-main" shadow cx="card">
                        <div className="card__body">
                            <Text size="none" fontSize="16" lineHeight="24" fontWeight="600">Instructions</Text>
                            <ol style={ { paddingLeft: '20px', margin: 0, display: 'flex', flexDirection: 'column', gap: '6px' } }>
                                <li><Text size="none" fontSize="14" lineHeight="18">Show or share this QR code when the meeting starts.</Text></li>
                                <li><Text size="none" fontSize="14" lineHeight="18">Participants scan it once during the attendance window, or type the 6-digit code if they cannot scan.</Text></li>
                                <li><Text size="none" fontSize="14" lineHeight="18">{cfg?.requireLocation ? 'Their location is checked against the building.' : 'No location check is applied.'}</Text></li>
                                <li><Text size="none" fontSize="14" lineHeight="18">Review any exceptions after the meeting.</Text></li>
                            </ol>
                        </div>
                    </Panel>
                </aside>
            </div>
        </>
    );
}
