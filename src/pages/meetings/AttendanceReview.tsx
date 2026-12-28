import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { DataColumnProps, DataSourceState, useArrayDataSource } from '@epam/uui-core';
import { Badge, Button, DataTable, Dropdown, DropdownMenuBody, DropdownMenuButton, IconButton, Panel, RadioGroup, StatusIndicator, Text, TextArea } from '@epam/uui';
import { PageHeader } from '../../ui/PageHeader';
import { Dialog } from '../../ui/Dialog';
import { Field, SubmitButton } from '../../ui/FormKit';
import { EmptyState, SkeletonRows } from '../../ui/States';
import { PersonCell } from '../../ui/Bits';
import { ErrorAlertLine, SuccessAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { downloadCsv } from '../../ui/csv';
import { api } from '../../api/client';
import { errorMessage, isApiError } from '../../api/errors';
import { attendanceTone, summarize, validationTone } from '../../domain/attendance';
import { hasQr, meetingFlags } from '../../domain/meetingFlow';
import { formatClock, formatDate, formatDateTime } from '../../domain/time';
import type { AttendanceRecord, AttendanceScan, Person } from '../../domain/types';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';
import { useMeetingActions } from '../../state/useMeetingActions';
import { useNotify } from '../../state/useNotify';
import { useNow } from '../../state/useNow';
import { CheckIcon, CloseIcon, EditIcon, GroupIcon, MoreIcon } from '../../icons';
import { fileSlug, HostPage, NotApplicable } from './attendanceShared';
import './attendance.css';

type Data = Awaited<ReturnType<typeof api.getAttendance>>;
interface Row { record: AttendanceRecord; person: Person; isHost: boolean }
type Decision = 'Present' | 'Absent';

const scanTime = (s: AttendanceScan | null): string => (s ? formatClock(s.scannedAt) : '—');

export function AttendanceReview() {
    const { id } = useParams();
    const meetingId = Number(id);
    const { user } = useCurrentUser();
    const query = useLiveQuery(() => api.getAttendance(meetingId), [meetingId, user.id]);

    return (
        <HostPage
            query={ query }
            meetingId={ meetingId }
            deniedText="Only the meeting host can review and finalize attendance records."
            skeleton={ <><PageHeader title="Loading..." subtitle="Attendance review" /><Panel background="surface-main" shadow cx="card"><SkeletonRows rows={ 6 } cols={ 6 } /></Panel></> }
        >
            {(data) => <Review data={ data } />}
        </HostPage>
    );
}

function Review({ data }: { data: Data }) {
    const { meeting, records, people } = data;
    const notify = useNotify();
    const { user } = useCurrentUser();
    const now = useNow(30_000);
    const act = useMeetingActions(meeting.id);
    const flags = meetingFlags(meeting, user, now);

    const [tableState, setTableState] = useState<DataSourceState<Record<string, unknown>, number>>({});
    const [editing, setEditing] = useState<{ row: Row; status: Decision } | null>(null);
    const [confirmFinalize, setConfirmFinalize] = useState(false);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [finalizing, setFinalizing] = useState(false);

    const finalized = meeting.phase === 'Attendance Finalized';
    const ended = meeting.phase === 'Ended' || finalized;

    const rows: Row[] = useMemo(
        () => records
            .map((record) => ({ record, person: people.find((p) => p.id === record.participantId)!, isHost: record.participantId === meeting.host }))
            .filter((r) => !!r.person)
            .sort((a, b) => Number(b.isHost) - Number(a.isHost) || a.person.name.localeCompare(b.person.name)),
        [records, people, meeting.host],
    );
    const dataSource = useArrayDataSource<Row, number, Record<string, unknown>>({ items: rows, getId: (r) => r.record.participantId }, [rows]);
    const view = dataSource.useView(tableState, setTableState, {});

    const stats = summarize(records);
    const finalizedAt = records.find((r) => r.finalizedAt)?.finalizedAt ?? null;
    const header = <PageHeader title={ meeting.title } subtitle={ `Attendance review - ${formatDate(meeting.date)}, ${meeting.start} - ${meeting.end}` } backTo={ { label: 'Meeting details', path: `/meetings/${meeting.id}` } } />;

    const columns: DataColumnProps<Row>[] = useMemo(() => [
        { key: 'participant', caption: 'Participant', width: 240, grow: 1, fix: 'left', alignSelf: 'center', render: (r) => <PersonCell person={ r.person } showEmail={ false } note={ r.isHost ? 'Host' : undefined } /> },
        {
            key: 'entry', caption: 'Entry scan', width: 130, alignSelf: 'center',
            render: (r) => (
                <div className="cell-stack">
                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{scanTime(r.record.entryScan)}</Text>
                    {r.record.entryScan && <Text size="none" fontSize="12" lineHeight="18" color="secondary">{r.record.entryScan.validationStatus}</Text>}
                </div>
            ),
        },
        {
            key: 'exit', caption: 'Exit scan', width: 130, alignSelf: 'center',
            render: (r) => (
                <div className="cell-stack">
                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{scanTime(r.record.exitScan)}</Text>
                    {r.record.exitScan && <Text size="none" fontSize="12" lineHeight="18" color="secondary">{r.record.exitScan.validationStatus}</Text>}
                </div>
            ),
        },
        {
            key: 'validation', caption: 'Validation', width: 170, alignSelf: 'center',
            render: (r) => (r.record.validationStatus
                ? <StatusIndicator caption={ r.record.validationStatus } color={ validationTone[r.record.validationStatus] } size="24" fill="outline" />
                : <Text size="none" fontSize="14" lineHeight="18" color="tertiary">—</Text>),
        },
        {
            key: 'status', caption: 'Attendance', width: 220, alignSelf: 'center',
            render: (r) => (
                <div className="cell-stack cell-stack--wrap">
                    <StatusIndicator caption={ r.record.attendanceStatus } color={ attendanceTone[r.record.attendanceStatus] } size="24" fill={ r.record.attendanceStatus === 'Present' ? 'solid' : 'outline' } />
                    {r.record.manualOverride && (
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary" rawProps={ { title: r.record.overrideReason ?? '' } }>
                            Set manually: {r.record.overrideReason}
                        </Text>
                    )}
                </div>
            ),
        },
        {
            key: 'actions', width: 54, fix: 'right', alignSelf: 'center', allowResizing: false,
            render: (r) => (r.isHost ? null : (
                <Dropdown
                    placement="bottom-end"
                    renderTarget={ (p) => <IconButton icon={ MoreIcon } color="secondary" rawProps={ { 'aria-label': `Actions for ${r.person.name}` } } { ...p } /> }
                    renderBody={ (p) => (
                        <DropdownMenuBody { ...p }>
                            {!finalized && <DropdownMenuButton caption="Mark as present" icon={ CheckIcon } onClick={ () => setEditing({ row: r, status: 'Present' }) } />}
                            {!finalized && <DropdownMenuButton caption="Mark as absent" icon={ CloseIcon } onClick={ () => setEditing({ row: r, status: 'Absent' }) } />}
                            <DropdownMenuButton caption="View details" icon={ EditIcon } onClick={ () => setEditing({ row: r, status: r.record.attendanceStatus === 'Absent' ? 'Absent' : 'Present' }) } />
                        </DropdownMenuBody>
                    ) }
                />
            )),
        },
    ], [finalized]);

    if (!hasQr(meeting.attendanceMethod)) {
        return <>{header}<NotApplicable meetingId={ meeting.id } title="Attendance is not tracked" description="This meeting does not use QR attendance, so there is nothing to review." /></>;
    }

    const exportCsv = () => downloadCsv(
        `attendance-${fileSlug(meeting.title)}-${meeting.date}.csv`,
        ['Name', 'Email', 'Entry scan', 'Exit scan', 'Validation', 'Attendance', 'Override reason'],
        rows.map((r) => [r.person.name, r.person.email, r.record.entryScan ? formatDateTime(r.record.entryScan.scannedAt) : '', r.record.exitScan ? formatDateTime(r.record.exitScan.scannedAt) : '', r.record.validationStatus, r.record.attendanceStatus, r.record.overrideReason]),
    );

    const finalize = async () => {
        setFinalizing(true);
        try {
            await api.finalizeAttendance(meeting.id);
            notify.success('Attendance finalized.');
            setConfirmFinalize(false);
        } catch (e) {
            notify.error(errorMessage(e));
        } finally {
            setFinalizing(false);
        }
    };

    const blocker = finalized
        ? null
        : !ended
            ? 'You can finalize attendance after the meeting has ended.'
            : stats.needsReview > 0
                ? `Resolve the ${stats.needsReview} participant${stats.needsReview > 1 ? 's' : ''} marked Needs review before finalizing.`
                : null;

    return (
        <>
            {header}
            <div className="form-alerts">
                {meeting.status === 'Cancelled' && <ErrorAlertLine>This meeting was cancelled.</ErrorAlertLine>}
                {finalized && <SuccessAlertLine>Attendance finalized{finalizedAt ? ` on ${formatDateTime(finalizedAt)}` : ''}. {stats.present} of {stats.total} participants marked as Present.</SuccessAlertLine>}
                {!ended && (
                    <WarningAlertLine actions={ flags.canEnd ? [{ name: 'END MEETING', action: () => setConfirmEnd(true) }] : undefined }>
                        {meeting.status === 'In progress' ? 'The meeting is still in progress. This is a live view; you can finalize once it has ended.' : 'The meeting has not started yet. Scans will appear here as they arrive.'}
                    </WarningAlertLine>
                )}
                {!finalized && stats.needsReview > 0 && (
                    <WarningAlertLine>
                        {stats.needsReview} participant{stats.needsReview > 1 ? 's' : ''} need{stats.needsReview === 1 ? 's' : ''} review. Mark them as Present or Absent with a reason before finalizing.
                    </WarningAlertLine>
                )}
            </div>

            <Panel background="surface-main" shadow cx="card">
                <div className="card__head">
                    <Text size="none" fontSize="18" lineHeight="24" fontWeight="600">Attendance records</Text>
                    <Button caption="Export CSV" fill="outline" color="secondary" size="30" onClick={ exportCsv } isDisabled={ rows.length === 0 } />
                </div>
                <div className="chips chips--summary" aria-label="Attendance summary" role="group">
                    <Badge caption={ `${stats.present} present` } size="24" color="success" fill="outline" />
                    <Badge caption={ `${stats.absent} absent` } size="24" color="critical" fill="outline" />
                    <Badge caption={ `${stats.needsReview} needs review` } size="24" color="warning" fill="outline" />
                    <Badge caption={ `${stats.notMarked} not marked` } size="24" color="neutral" fill="outline" />
                </div>

                {rows.length === 0 ? (
                    <EmptyState icon={ GroupIcon } title="No participants" description="There is nobody to review for this meeting." compact />
                ) : (
                    <div className="table-wrap" style={ { height: rows.length * 48 + 60 } }>
                        <DataTable { ...view.getListProps() } getRows={ view.getVisibleRows } value={ tableState } onValueChange={ setTableState } columns={ columns } headerTextCase="upper" size="48" border={ false } showColumnsConfig={ false } />
                    </div>
                )}

                <div className="table-foot">
                    <Text size="none" fontSize="14" lineHeight="18" color="secondary">Showing {rows.length} of {rows.length}</Text>
                    {!finalized && (
                        <div className="review-foot">
                            <Button caption="Finalize attendance" color="primary" isDisabled={ !!blocker } onClick={ () => setConfirmFinalize(true) } rawProps={ { 'aria-describedby': blocker ? 'finalize-hint' : undefined } } />
                            {blocker && <Text size="none" fontSize="12" lineHeight="18" color="secondary" rawProps={ { id: 'finalize-hint' } }>{blocker}</Text>}
                        </div>
                    )}
                </div>
            </Panel>

            {editing && <OverrideDialog key={ editing.row.record.participantId } meetingId={ meeting.id } row={ editing.row } initial={ editing.status } readOnly={ finalized } onClose={ () => setEditing(null) } />}

            {confirmFinalize && (
                <Dialog
                    title="Finalize attendance?"
                    onClose={ finalizing ? () => undefined : () => setConfirmFinalize(false) }
                    footer={ (
                        <>
                            <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ finalizing } onClick={ () => setConfirmFinalize(false) } />
                            <SubmitButton caption="Finalize attendance" pendingCaption="Finalizing..." pending={ finalizing } onClick={ finalize } />
                        </>
                    ) }
                >
                    <div className="stack">
                        <Text size="none" fontSize="14" lineHeight="24">
                            {stats.present} of {stats.total} participants are marked Present.
                            {stats.notMarked > 0 && ` ${stats.notMarked} participant${stats.notMarked > 1 ? 's' : ''} who did not scan will be recorded as Absent.`}
                        </Text>
                        <Text size="none" fontSize="14" lineHeight="24" color="secondary">Once finalized, attendance can no longer be changed.</Text>
                    </div>
                </Dialog>
            )}

            {confirmEnd && (
                <Dialog
                    title="End this meeting?"
                    onClose={ () => setConfirmEnd(false) }
                    footer={ (
                        <>
                            <Button caption="Keep running" fill="outline" color="secondary" onClick={ () => setConfirmEnd(false) } />
                            <SubmitButton caption="End meeting" pendingCaption="Ending..." pending={ act.busy === 'end' } color="critical" onClick={ async () => { if (await act.end()) setConfirmEnd(false); } } />
                        </>
                    ) }
                >
                    <Text size="none" fontSize="14" lineHeight="24">Any open QR session is closed and participants can no longer scan. You can then finish the review and finalize attendance.</Text>
                </Dialog>
            )}
        </>
    );
}

function OverrideDialog({ meetingId, row, initial, readOnly, onClose }: { meetingId: number; row: Row; initial: Decision; readOnly: boolean; onClose: () => void }) {
    const notify = useNotify();
    const { record, person } = row;
    const [status, setStatus] = useState<Decision>(initial);
    const [reason, setReason] = useState('');
    const [touched, setTouched] = useState(false);
    const [pending, setPending] = useState(false);
    const [serverError, setServerError] = useState<string | null>(null);

    const reasonError = touched && !reason.trim() ? 'Reason is required for manual override' : undefined;

    const save = async () => {
        setTouched(true);
        if (!reason.trim()) return;
        setPending(true);
        setServerError(null);
        try {
            await api.overrideAttendance(meetingId, record.participantId, status, reason);
            notify.success(`${person.name} marked as ${status}.`);
            onClose();
        } catch (e) {
            setServerError(isApiError(e) && e.code === 'VALIDATION' ? 'Reason is required for manual override' : errorMessage(e));
            setPending(false);
        }
    };

    return (
        <Dialog
            title={ readOnly ? 'Attendance details' : 'Update attendance' }
            onClose={ pending ? () => undefined : onClose }
            footer={ readOnly ? (
                <Button caption="Close" color="primary" onClick={ onClose } />
            ) : (
                <>
                    <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ pending } onClick={ onClose } />
                    <SubmitButton caption="Save" pendingCaption="Saving..." pending={ pending } onClick={ save } />
                </>
            ) }
        >
            <div className="stack">
                <PersonCell person={ person } />
                {serverError && <ErrorAlertLine>{serverError}</ErrorAlertLine>}
                <div className="detail-grid">
                    <div>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Entry scan</Text>
                        <Text size="none" fontSize="14" lineHeight="18">{scanTime(record.entryScan)}</Text>
                    </div>
                    <div>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Exit scan</Text>
                        <Text size="none" fontSize="14" lineHeight="18">{scanTime(record.exitScan)}</Text>
                    </div>
                    <div>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">Current status</Text>
                        <StatusIndicator caption={ record.attendanceStatus } color={ attendanceTone[record.attendanceStatus] } size="24" fill="outline" />
                    </div>
                </div>
                {record.validationStatus && record.validationStatus !== 'Valid' && record.validationStatus !== 'Manual Override' && (
                    <WarningAlertLine>Validation issue: {record.validationStatus}</WarningAlertLine>
                )}
                {record.manualOverride && <Text size="none" fontSize="14" lineHeight="18" color="secondary">Set manually: {record.overrideReason}</Text>}

                {!readOnly && (
                    <>
                        <Field label="Attendance status" required>
                            <RadioGroup
                                items={ [
                                    { id: 'Present', name: 'Present - participant attended the meeting' },
                                    { id: 'Absent', name: 'Absent - participant did not attend' },
                                ] }
                                value={ status }
                                onValueChange={ (v) => setStatus(v as Decision) }
                                direction="vertical"
                            />
                        </Field>
                        <Field label="Reason" htmlFor="override-reason" required hint="Explain why you are overriding the automatic status." error={ reasonError }>
                            <TextArea
                                id="override-reason"
                                value={ reason }
                                onValueChange={ (v) => setReason(v ?? '') }
                                onBlur={ () => setTouched(true) }
                                rows={ 3 }
                                maxLength={ 300 }
                                placeholder="e.g. Left early due to an emergency"
                                isInvalid={ !!reasonError }
                                isDisabled={ pending }
                            />
                        </Field>
                    </>
                )}
            </div>
        </Dialog>
    );
}
