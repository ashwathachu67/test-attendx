import React, { useState } from 'react';
import { Button, MultiSwitch, Tag, Text, TextArea } from '@epam/uui';
import { Dialog } from '../../ui/Dialog';
import { Field, SubmitButton } from '../../ui/FormKit';
import { ErrorAlertLine, SuccessAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { api } from '../../api/client';
import type { InviteResult } from '../../api/client';
import { errorMessage } from '../../api/errors';
import type { UserRole } from '../../domain/types';
import { EMAIL_RE } from '../../domain/validation';

interface Props {
    onClose: () => void;
    /** Called once when the dialog closes after at least one invitation was created. */
    onDone?: (added: InviteResult[]) => void;
}

/** Addresses separated by commas, semicolons, spaces or new lines; lower-cased and de-duplicated. */
export const parseEmails = (raw: string): string[] => Array.from(new Set(raw.split(/[,\s;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)));

// Failures that re-sending the same address cannot fix.
const PERMANENT = ['Already a participant', 'Not a valid email address'];

const roleItems: { id: UserRole; caption: string }[] = [{ id: 'Employee', caption: 'Employee' }, { id: 'Admin', caption: 'Admin' }];

export function InviteDialog({ onClose, onDone }: Props) {
    const [raw, setRaw] = useState('');
    const [role, setRole] = useState<UserRole>('Employee');
    const [phase, setPhase] = useState<'edit' | 'sending' | 'results'>('edit');
    const [results, setResults] = useState<InviteResult[]>([]);
    const [error, setError] = useState<string | null>(null);

    const emails = parseEmails(raw);
    const invalid = emails.filter((e) => !EMAIL_RE.test(e));
    const valid = emails.filter((e) => EMAIL_RE.test(e));
    const sending = phase === 'sending';

    const added = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const retryable = failed.filter((r) => !PERMANENT.includes(r.reason ?? ''));

    const send = async (list: string[]) => {
        setPhase('sending');
        setError(null);
        try {
            const out = await api.invitePeople(list, role);
            // Keep earlier successes when retrying only the failed ones.
            setResults((prev) => [...prev.filter((r) => r.ok && !list.includes(r.email)), ...out]);
            setPhase('results');
        } catch (e) {
            setError(errorMessage(e));
            setPhase(results.length ? 'results' : 'edit');
        }
    };

    const finish = () => {
        if (phase === 'sending') return;
        if (added.length) onDone?.(added);
        onClose();
    };

    const editFailed = () => {
        setRaw(failed.map((r) => r.email).join('\n'));
        setResults((prev) => prev.filter((r) => r.ok));
        setPhase('edit');
    };

    const footer = phase === 'results' ? (
        <>
            {failed.length > 0 && <Button caption="Edit addresses" fill="outline" color="secondary" onClick={ editFailed } />}
            {retryable.length > 0 && <Button caption={ `Retry ${retryable.length} failed` } fill="outline" color="primary" onClick={ () => send(retryable.map((r) => r.email)) } />}
            <Button caption="Done" color="primary" onClick={ finish } />
        </>
    ) : (
        <>
            <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ sending } onClick={ finish } />
            <SubmitButton
                pending={ sending }
                caption={ valid.length ? `Send ${valid.length} ${valid.length === 1 ? 'invitation' : 'invitations'}` : 'Send invitations' }
                pendingCaption="Sending..."
                isDisabled={ invalid.length > 0 || valid.length === 0 }
                onClick={ () => send(valid) }
            />
        </>
    );

    return (
        <Dialog title="Invite people" onClose={ finish } footer={ footer } width={ 520 }>
            <div className="stack" aria-live="polite">
                {error && <ErrorAlertLine size="36">{error}</ErrorAlertLine>}

                {phase === 'results' ? (
                    <>
                        {failed.length === 0 && <SuccessAlertLine size="36">{added.length} {added.length === 1 ? 'person was' : 'people were'} added to the directory.</SuccessAlertLine>}
                        {failed.length > 0 && added.length > 0 && <WarningAlertLine size="36">{added.length} of {added.length + failed.length} added. {failed.length} failed.</WarningAlertLine>}
                        {failed.length > 0 && added.length === 0 && <ErrorAlertLine size="36">None of the {failed.length} {failed.length === 1 ? 'address' : 'addresses'} could be added.</ErrorAlertLine>}
                        <ul className="rows" aria-label="Invitation results">
                            {results.map((r) => (
                                <li key={ r.email } className="rows__item">
                                    <div className="rows__main">
                                        <Text size="none" fontSize="14" lineHeight="18">{r.email}</Text>
                                        {!r.ok && <Text size="none" fontSize="12" lineHeight="18" color="critical">{r.reason}</Text>}
                                    </div>
                                    <Tag caption={ r.ok ? 'Added' : 'Failed' } size="24" color={ r.ok ? 'success' : 'critical' } />
                                </li>
                            ))}
                        </ul>
                    </>
                ) : (
                    <>
                        {invalid.length > 0 && (
                            <ErrorAlertLine size="36">{invalid.length} {invalid.length === 1 ? 'address is' : 'addresses are'} not valid. Fix or remove {invalid.length === 1 ? 'it' : 'them'} to continue.</ErrorAlertLine>
                        )}
                        <Field
                            label="Email addresses"
                            htmlFor="invite-emails"
                            required
                            hint="Separate addresses with commas, spaces or new lines."
                            error={ invalid.length ? `Check: ${invalid.join(', ')}` : undefined }
                        >
                            <TextArea id="invite-emails" value={ raw } onValueChange={ (x) => setRaw(x ?? '') } rows={ 3 } placeholder="name@epam.com, name2@epam.com" isInvalid={ invalid.length > 0 } isDisabled={ sending } />
                        </Field>
                        {emails.length > 0 && (
                            <div className="tags" role="list" aria-label="Parsed addresses">
                                {emails.map((e) => {
                                    const ok = EMAIL_RE.test(e);
                                    return <Tag key={ e } caption={ ok ? e : `${e} (invalid)` } size="24" color={ ok ? 'neutral' : 'critical' } fill={ ok ? 'solid' : 'outline' } rawProps={ { role: 'listitem' } } />;
                                })}
                            </div>
                        )}
                        <Field label="Role" info="Employees create and run meetings. Admins manage rooms and people.">
                            <MultiSwitch<UserRole> size="30" value={ role } onValueChange={ setRole } items={ roleItems.map((r) => ({ ...r, isDisabled: sending })) } />
                        </Field>
                        <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                            No emails are sent in this build. Invited people are added to the directory with the status Invited so they can be added to meetings.
                        </Text>
                    </>
                )}
            </div>
        </Dialog>
    );
}
