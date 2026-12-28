import React, { useState } from 'react';
import { Button, Text, TextArea } from '@epam/uui';
import { Dialog } from './Dialog';
import { Field, SubmitButton } from './FormKit';
import { api } from '../api/client';
import { errorMessage } from '../api/errors';
import { ErrorAlertLine } from './Alerts';
import type { Meeting, Room } from '../domain/types';

interface Props {
    meeting: Pick<Meeting, 'id' | 'title' | 'status' | 'participantIds'>;
    room?: Pick<Room, 'name'> | null;
    onClose: () => void;
    onDone: () => void;
}

/** Cancels a scheduled meeting (or discards a draft). The note is shown to participants on the meeting page. */
export function CancelMeetingDialog({ meeting, room, onClose, onDone }: Props) {
    const draft = meeting.status === 'Draft';
    const [note, setNote] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async () => {
        setPending(true);
        setError(null);
        try {
            await api.cancelMeeting(meeting.id, note);
            onDone();
        } catch (e) {
            setError(errorMessage(e));
            setPending(false);
        }
    };

    return (
        <Dialog
            title={ draft ? 'Discard this draft?' : 'Cancel this meeting?' }
            onClose={ pending ? () => undefined : onClose }
            footer={ (
                <>
                    <Button caption={ draft ? 'Keep draft' : 'Keep meeting' } fill="outline" color="secondary" isDisabled={ pending } onClick={ onClose } />
                    <SubmitButton pending={ pending } caption={ draft ? 'Discard draft' : 'Cancel meeting' } pendingCaption="Cancelling..." color="critical" onClick={ submit } />
                </>
            ) }
        >
            <div className="stack">
                {error && <ErrorAlertLine>{error}</ErrorAlertLine>}
                <Text size="none" fontSize="14" lineHeight="24">
                    {draft
                        ? `"${meeting.title || 'Untitled draft'}" will be deleted. This cannot be undone.`
                        : `"${meeting.title}" will be cancelled for all ${meeting.participantIds.length} participants${room ? ` and ${room.name} will be released` : ''}. This cannot be undone.`}
                </Text>
                {!draft && (
                    <Field label="Note to participants" optional htmlFor="cancel-note" hint="Shown on the meeting page.">
                        <TextArea id="cancel-note" value={ note } onValueChange={ (x) => setNote(x ?? '') } placeholder="Explain why the meeting is cancelled" rows={ 3 } maxLength={ 300 } isDisabled={ pending } />
                    </Field>
                )}
            </div>
        </Dialog>
    );
}
