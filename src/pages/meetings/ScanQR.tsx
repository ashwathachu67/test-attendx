import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge, Button, Panel, StatusIndicator, Text, TextInput } from '@epam/uui';
import { AppShell } from '../../ui/AppShell';
import { PageHeader } from '../../ui/PageHeader';
import { QueryView } from '../../ui/QueryView';
import { EmptyState, SectionSpinner, SkeletonCard } from '../../ui/States';
import { Field, htmlInput } from '../../ui/FormKit';
import { ErrorAlertLine, SuccessAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { QrScanner } from '../../ui/QrScanner';
import type { ScannerProblem } from '../../ui/QrScanner';
import { api } from '../../api/client';
import type { ScanLocation, ScanResult } from '../../api/client';
import { errorMessage } from '../../api/errors';
import { attendanceTone } from '../../domain/attendance';
import { scanAvailability, staticWindow } from '../../domain/meetingFlow';
import type { ScanAvailability } from '../../domain/meetingFlow';
import { extractCode, parseShortCode } from '../../domain/qr';
import { formatClock, formatDate } from '../../domain/time';
import { getDeviceLocation } from '../../state/location';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useNow } from '../../state/useNow';
import { CalendarIcon, CheckIcon, ClockIcon, ErrorIcon, LocationIcon, SearchIcon } from '../../icons';
import './attendance.css';

type ScanContext = Awaited<ReturnType<typeof api.getScanContext>>;
type Stage = 'idle' | 'locating' | 'validating' | 'result' | 'failed';

export function ScanQR() {
    const navigate = useNavigate();
    const { id } = useParams();
    const meetingId = Number(id);
    const { user } = useCurrentUser();
    const query = useLiveQuery(() => api.getScanContext(meetingId), [meetingId, user.id]);

    return (
        <AppShell>
            <QueryView
                query={ query }
                skeleton={ <><PageHeader title="Loading..." /><div className="scan"><SkeletonCard lines={ 5 } /></div></> }
                errorTitle="We couldn't load this meeting"
                missing={ { title: 'Meeting not found', description: 'This meeting may have been deleted, or you may not have access to it.', actionLabel: 'Back to dashboard', onAction: () => navigate('/dashboard') } }
            >
                {(ctx) => <ScanFlow ctx={ ctx } />}
            </QueryView>
        </AppShell>
    );
}

const problemText: Record<ScannerProblem, string> = {
    denied: 'Camera access is blocked for this site. Allow it in your browser settings, or enter the code below.',
    'no-camera': 'No camera was found on this device. Enter the code below instead.',
    unsupported: 'This browser cannot use the camera on this page (it needs a secure https connection). Enter the code below instead.',
    error: 'The camera could not be started. Enter the code below instead.',
};

function ScanFlow({ ctx }: { ctx: ScanContext }) {
    const { meeting, building, myScans, myRecord } = ctx;
    const navigate = useNavigate();
    const { user } = useCurrentUser();
    const [params, setParams] = useSearchParams();
    const now = useNow(5_000);
    const cfg = meeting.attendanceConfig;

    const [stage, setStage] = useState<Stage>('idle');
    const [result, setResult] = useState<ScanResult | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [cameraOn, setCameraOn] = useState(false);
    const [problem, setProblem] = useState<ScannerProblem | null>(null);
    const [manual, setManual] = useState('');
    const [manualError, setManualError] = useState<string | undefined>();
    /** The last attempt was a typed 6-digit code rather than a scanned QR, which changes what a rejection should say. */
    const [byCode, setByCode] = useState(false);
    const submitting = useRef(false);
    const linkHandled = useRef(false);

    // Availability depends on the clock (attendance window) and on live data (session opened), so derive it here.
    const avail: ScanAvailability = scanAvailability(meeting, user, now);

    const submit = async (raw: string) => {
        const text = raw.trim();
        if (!text || submitting.current) return;
        submitting.current = true;
        setCameraOn(false);
        setFailure(null);
        setResult(null);
        setByCode(!!parseShortCode(extractCode(text)));
        try {
            let location: ScanLocation = null;
            if (cfg?.requireLocation) {
                setStage('locating');
                location = await getDeviceLocation(building);
            }
            setStage('validating');
            const res = await api.submitScan(meeting.id, text, location);
            setResult(res);
            setStage('result');
        } catch (e) {
            setFailure(errorMessage(e));
            setStage('failed');
        } finally {
            submitting.current = false;
        }
    };

    // A phone camera app opens .../scan?code=...: submit it once, then drop it from the address.
    const linkCode = params.get('code');
    useEffect(() => {
        if (!linkCode || linkHandled.current) return;
        linkHandled.current = true;
        setParams((p) => { const n = new URLSearchParams(p); n.delete('code'); return n; }, { replace: true });
        if (avail.ok) void submit(linkCode);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const reset = () => {
        setStage('idle');
        setResult(null);
        setFailure(null);
        setManual('');
        setManualError(undefined);
    };

    // After an entry scan the result stays on screen; when the host opens the exit session, offer the scanner again.
    const openKind = avail.ok ? avail.kind : null;
    useEffect(() => {
        if (stage === 'result' && result?.outcome === 'entry-recorded' && openKind === 'exit') reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stage, result, openKind]);

    const submitManual = () => {
        if (!manual.trim()) {
            setManualError('Enter the 6-digit code shown by the host.');
            return;
        }
        setManualError(undefined);
        void submit(manual);
    };

    const back = { label: 'Meeting details', path: `/meetings/${meeting.id}` };
    const header = <PageHeader title={ meeting.title } subtitle="Scan QR code for attendance" backTo={ back } />;
    const goMeeting = () => navigate(back.path);

    // People who can never scan get a clear explanation instead of a dead scanner.
    if (stage === 'idle' && !avail.ok && avail.reason === 'not-participant') {
        const isHost = meeting.host === user.id;
        return (
            <>
                {header}
                <div className="scan">
                    <EmptyState
                        icon={ ErrorIcon }
                        title={ isHost ? 'You are hosting this meeting' : 'Access denied' }
                        description={ isHost ? 'Participants scan the QR code you display. Open the QR page from the meeting to show it.' : 'Only invited participants can scan the QR code for this meeting.' }
                        actionLabel="Back to meeting"
                        onAction={ goMeeting }
                    />
                </div>
            </>
        );
    }

    const entry = myScans.filter((s) => s.sessionType === 'Entry').at(-1);
    const exit = myScans.filter((s) => s.sessionType === 'Exit').at(-1);
    const wantedType = avail.ok && avail.kind === 'exit' ? 'Exit' : 'Entry';
    const alreadyScanned = myScans.some((s) => s.sessionType === wantedType);

    const renderIdle = () => {
        const status = myRecord && (entry || exit) ? (
            <div className="scan__status" role="status">
                <StatusIndicator caption={ myRecord.attendanceStatus } color={ attendanceTone[myRecord.attendanceStatus] } size="24" fill="outline" />
                {entry && <Text size="none" fontSize="14" lineHeight="18">Entry recorded at {formatClock(entry.scannedAt)}</Text>}
                {exit && <Text size="none" fontSize="14" lineHeight="18">Exit recorded at {formatClock(exit.scannedAt)}</Text>}
                {myRecord.attendanceStatus === 'Needs Review' && myRecord.validationStatus && (
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Waiting for the host to review: {myRecord.validationStatus}.</Text>
                )}
            </div>
        ) : null;

        if (!avail.ok) {
            return <>{status}<Unavailable reason={ avail.reason } ctx={ ctx } hasEntry={ !!entry } onBack={ goMeeting } /></>;
        }
        if (alreadyScanned) {
            return (
                <>
                    {status}
                    <WarningAlertLine>
                        {avail.kind === 'static'
                            ? 'You have already marked your attendance for this meeting.'
                            : avail.kind === 'entry'
                                ? 'You have already scanned for entry. Wait for the exit QR session to open.'
                                : 'You have already scanned for exit. The organizer will finalize attendance shortly.'}
                    </WarningAlertLine>
                    <div className="scan__actions"><Button caption="Back to meeting" fill="outline" color="secondary" onClick={ goMeeting } /></div>
                </>
            );
        }
        return (
            <>
                {status}
                {avail.kind !== 'static' && (
                    <div className="scan__steps">
                        <Badge caption={ avail.kind === 'entry' ? 'Entry session is open' : 'Exit session is open' } size="24" color="success" fill="outline" />
                    </div>
                )}
                <div className="scan__section">
                    {cameraOn ? (
                        <>
                            <QrScanner onDetect={ (text) => void submit(text) } onProblem={ (p) => { setCameraOn(false); setProblem(p); } } />
                            <div className="scan__actions"><Button caption="Stop camera" fill="outline" color="secondary" onClick={ () => setCameraOn(false) } /></div>
                        </>
                    ) : (
                        <EmptyState
                            compact
                            icon={ SearchIcon }
                            title="Ready to scan QR code"
                            description="Position your camera over the QR code displayed by the meeting organizer to mark your attendance."
                            actionLabel="Start scanning"
                            onAction={ () => { setProblem(null); setCameraOn(true); } }
                        />
                    )}
                    {problem && <WarningAlertLine>{problemText[problem]}</WarningAlertLine>}
                    <div className="divider-text">or enter the check-in code</div>
                    <form onSubmit={ (e) => { e.preventDefault(); submitManual(); } } className="scan__manual" noValidate>
                        <Field label="Check-in code" htmlFor="scan-code" error={ manualError }>
                            <TextInput
                                id="scan-code"
                                value={ manual }
                                onValueChange={ (v) => { setManual(v ?? ''); setManualError(undefined); } }
                                placeholder="123 456"
                                isInvalid={ !!manualError }
                                renderInput={ htmlInput({ autoComplete: 'off', inputMode: 'numeric', autoCapitalize: 'none', spellCheck: false }) }
                            />
                        </Field>
                        <Button caption="Check in" color="primary" rawProps={ { type: 'submit' } } />
                    </form>
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">The 6-digit code is shown by the host next to the QR code. You can also paste the scan link here.</Text>
                </div>
            </>
        );
    };

    return (
        <>
            {header}
            <div className="scan">
                <Panel background="surface-main" shadow cx="card">
                    <div className="card__body card__body--lg">
                        <div className="detail-grid">
                            <div className="summary">
                                <CalendarIcon />
                                <div>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Meeting time</Text>
                                    <Text size="none" fontSize="14" lineHeight="18">{formatDate(meeting.date)}</Text>
                                    <Text size="none" fontSize="14" lineHeight="18">{meeting.start} - {meeting.end}</Text>
                                </div>
                            </div>
                            <div className="summary">
                                <LocationIcon />
                                <div>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">Attendance method</Text>
                                    <Text size="none" fontSize="14" lineHeight="18">{meeting.attendanceMethod}</Text>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                                        {cfg?.requireLocation && building ? `Location checked: ${building.name}, within ${cfg.buildingRadius} m` : 'No location check'}
                                    </Text>
                                </div>
                            </div>
                        </div>

                        {stage === 'locating' && <SectionSpinner label="Checking your location..." />}
                        {stage === 'validating' && <SectionSpinner label="Validating attendance..." />}
                        {stage === 'result' && result && <Outcome res={ result } ctx={ ctx } byCode={ byCode } onRetry={ reset } onMeeting={ goMeeting } onDashboard={ () => navigate('/dashboard') } />}
                        {stage === 'failed' && (
                            <div className="scan__result" role="alert">
                                <ErrorAlertLine>{failure}</ErrorAlertLine>
                                <div className="scan__actions">
                                    <Button caption="Try again" color="primary" onClick={ reset } />
                                    <Button caption="Back to meeting" fill="outline" color="secondary" onClick={ goMeeting } />
                                </div>
                            </div>
                        )}
                        {stage === 'idle' && renderIdle()}
                    </div>
                </Panel>
            </div>
        </>
    );
}

/** Why scanning is not possible right now. Live: the page switches to the scanner as soon as the host opens a session. */
function Unavailable({ reason, ctx, hasEntry, onBack }: { reason: Extract<ScanAvailability, { ok: false }>['reason']; ctx: ScanContext; hasEntry: boolean; onBack: () => void }) {
    const { meeting } = ctx;
    const w = staticWindow(meeting);
    const min = meeting.attendanceConfig?.windowMinutes;
    const content: Record<typeof reason, { icon: typeof ClockIcon; title: string; description: string }> = {
        'not-participant': { icon: ErrorIcon, title: 'Access denied', description: 'Only invited participants can scan the QR code for this meeting.' },
        'no-attendance': { icon: ErrorIcon, title: 'Attendance is not tracked', description: 'The host did not turn on QR attendance for this meeting.' },
        inactive: { icon: ErrorIcon, title: 'Attendance is closed', description: `This meeting is ${meeting.status.toLowerCase()}, so attendance can no longer be recorded.` },
        'before-window': { icon: ClockIcon, title: w ? `Attendance opens at ${formatClock(w.opens.toISOString())}` : 'Attendance is not open yet', description: `You can scan from ${min} minutes before the meeting starts. This page updates by itself.` },
        'window-closed': { icon: ErrorIcon, title: 'The attendance window has closed', description: `${w ? `It closed at ${formatClock(w.closes.toISOString())}. ` : ''}You can only scan within ${min} minutes of the meeting start time. Ask the host to review your attendance if you were there.` },
        'no-session': hasEntry
            ? { icon: CheckIcon, title: 'Your entry is recorded', description: 'Wait for the host to open the exit QR session at the end of the meeting. This page updates by itself.' }
            : { icon: ClockIcon, title: 'Waiting for the host to open the QR code', description: 'As soon as the host starts the entry session you can scan. This page updates by itself.' },
    };
    const c = content[reason];
    return <EmptyState compact icon={ c.icon } title={ c.title } description={ c.description } actionLabel="Back to meeting" onAction={ onBack } />;
}

function Outcome({ res, ctx, byCode, onRetry, onMeeting, onDashboard }: { res: ScanResult; ctx: ScanContext; byCode: boolean; onRetry: () => void; onMeeting: () => void; onDashboard: () => void }) {
    const { meeting, building } = ctx;
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => { ref.current?.focus(); }, []);
    const at = formatClock(res.scannedAt);
    const radius = meeting.attendanceConfig?.buildingRadius;
    const dynamic = meeting.attendanceMethod === 'Dynamic QR';
    const live = res.outcome === 'entry-recorded' || res.outcome === 'exit-recorded' || res.outcome === 'present';

    const body = (() => {
        switch (res.outcome) {
            case 'entry-recorded':
                return (
                    <>
                        <SuccessAlertLine>Entry recorded at {at}</SuccessAlertLine>
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">Your entry has been recorded. Wait for the organizer to start the exit QR session at the end of the meeting.</Text>
                        <div className="scan__actions"><Button caption="Back to meeting" color="primary" onClick={ onMeeting } /></div>
                    </>
                );
            case 'exit-recorded':
                return (
                    <>
                        <SuccessAlertLine>Exit recorded at {at}</SuccessAlertLine>
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">Your exit has been recorded. The organizer will finalize attendance shortly.</Text>
                        <div className="scan__actions"><Button caption="Back to meeting" color="primary" onClick={ onMeeting } /></div>
                    </>
                );
            case 'present':
                return (
                    <div className="state state--compact" style={ { alignSelf: 'center' } }>
                        <div className="state__art"><CheckIcon /></div>
                        <Text size="none" fontSize="20" lineHeight="24" fontWeight="600">Attendance recorded</Text>
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">Your attendance has been marked as Present at {at}.</Text>
                        <Button caption="Back to dashboard" color="primary" onClick={ onDashboard } />
                    </div>
                );
            case 'needs-review':
                return (
                    <>
                        <WarningAlertLine>
                            {res.validationStatus === 'Different Location'
                                ? 'Location validation failed. You appear to be outside the meeting building, so your attendance has been flagged for host review.'
                                : res.validationStatus === 'Location Unavailable'
                                    ? 'Your location could not be determined, so your attendance has been flagged for host review.'
                                    : 'Your attendance requires host review.'}
                        </WarningAlertLine>
                        {res.validationStatus === 'Different Location' && res.distance !== null && (
                            <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                                You were about {res.distance} m from {building?.name ?? 'the building'}; the allowed radius is {radius} m.
                            </Text>
                        )}
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">Your scan was recorded at {at} but needs manual review by the meeting organizer. They can confirm your attendance.</Text>
                        <div className="scan__actions">
                            <Button caption="Back to meeting" color="primary" onClick={ onMeeting } />
                            <Button caption="Back to dashboard" fill="outline" color="secondary" onClick={ onDashboard } />
                        </div>
                    </>
                );
            case 'expired':
                return (
                    <>
                        <ErrorAlertLine>
                            {byCode
                                ? 'That code has expired. The code on the organizer\'s screen changes every 30 seconds, so enter the one shown now.'
                                : 'This QR code has expired. The code changes every few seconds, so scan the one currently on the organizer\'s screen or ask them to generate a new code.'}
                        </ErrorAlertLine>
                        <div className="scan__actions">
                            <Button caption="Try again" color="primary" onClick={ onRetry } />
                            <Button caption="Back to meeting" fill="outline" color="secondary" onClick={ onMeeting } />
                        </div>
                    </>
                );
            case 'invalid':
                return (
                    <>
                        <ErrorAlertLine>
                            {byCode ? 'That code is not correct. Check the 6-digit code on the organizer\'s screen and try again.' : 'Invalid QR code. Please scan the correct code displayed by the organizer for this meeting.'}
                        </ErrorAlertLine>
                        <div className="scan__actions">
                            <Button caption="Try again" color="primary" onClick={ onRetry } />
                            <Button caption="Back to meeting" fill="outline" color="secondary" onClick={ onMeeting } />
                        </div>
                    </>
                );
            case 'already-scanned':
                return (
                    <>
                        <WarningAlertLine>
                            {dynamic ? `You have already scanned for ${meeting.phase === 'Exit QR Active' ? 'exit' : 'entry'}. ${meeting.phase === 'Exit QR Active' ? 'Nothing more to do.' : 'Wait for the exit QR session to open.'}` : 'You have already marked your attendance for this meeting.'}
                        </WarningAlertLine>
                        <div className="scan__actions"><Button caption="Back to meeting" fill="outline" color="secondary" onClick={ onMeeting } /></div>
                    </>
                );
            case 'window-closed':
                return (
                    <>
                        <ErrorAlertLine>{dynamic ? 'The host has closed this QR session.' : 'The attendance window has closed.'}</ErrorAlertLine>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                            {dynamic ? 'Ask the host to open the session again, or to review your attendance.' : `You can only scan within ${meeting.attendanceConfig?.windowMinutes} minutes of the meeting start time.`}
                        </Text>
                        <div className="scan__actions"><Button caption="Back to meeting" fill="outline" color="secondary" onClick={ onMeeting } /></div>
                    </>
                );
            case 'location-denied':
                return (
                    <>
                        <ErrorAlertLine>Location permission denied. This meeting requires location validation, so we could not record your attendance.</ErrorAlertLine>
                        <Text size="none" fontSize="14" lineHeight="18" color="secondary">
                            Allow location access for this site in your browser settings (usually the icon next to the address bar), then try again.
                        </Text>
                        <div className="scan__actions">
                            <Button caption="Retry" color="primary" onClick={ onRetry } />
                            <Button caption="Cancel" fill="outline" color="secondary" onClick={ onMeeting } />
                        </div>
                    </>
                );
            default:
                return null;
        }
    })();

    return (
        <div ref={ ref } tabIndex={ -1 } className="scan__result" role={ live ? 'status' : 'alert' }>
            {body}
        </div>
    );
}
