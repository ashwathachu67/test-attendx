import React, { useState } from 'react';
import { Button, RadioGroup, Text } from '@epam/uui';
import { Dialog } from '../../ui/Dialog';
import { Field, SubmitButton } from '../../ui/FormKit';
import { ErrorAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { api } from '../../api/client';
import type { MeetingSummary } from '../../api/client';
import { errorMessage, isApiError } from '../../api/errors';
import { formatDate } from '../../domain/time';
import type { Person, UserRole } from '../../domain/types';

const names = (people: Person[]) => (people.length <= 3 ? people.map((p) => p.name).join(', ') : `${people.slice(0, 3).map((p) => p.name).join(', ')} and ${people.length - 3} more`);

const roleItems = [
    { id: 'Employee', name: 'Employee: creates and runs meetings, scans attendance' },
    { id: 'Admin', name: 'Admin: manages rooms and people, views all meetings read-only' },
];

interface RoleProps {
    people: Person[];
    onClose: () => void;
    onDone: (message: string) => void;
}

export function ChangeRoleDialog({ people, onClose, onDone }: RoleProps) {
    const same = people.every((p) => p.role === people[0].role);
    const [role, setRole] = useState<UserRole>(same ? people[0].role : 'Employee');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = async () => {
        setPending(true);
        setError(null);
        try {
            await api.setPersonRole(people.map((p) => p.id), role);
            onDone(people.length === 1 ? `${people[0].name} is now ${role === 'Admin' ? 'an Admin' : 'an Employee'}.` : `${people.length} people are now ${role === 'Admin' ? 'Admins' : 'Employees'}.`);
        } catch (e) {
            setError(errorMessage(e));
            setPending(false);
        }
    };

    return (
        <Dialog
            title="Change role"
            onClose={ pending ? () => undefined : onClose }
            footer={ (
                <>
                    <Button caption="Cancel" fill="outline" color="secondary" isDisabled={ pending } onClick={ onClose } />
                    <SubmitButton pending={ pending } caption="Save role" pendingCaption="Saving..." onClick={ save } />
                </>
            ) }
        >
            <div className="stack">
                {error && <ErrorAlertLine size="36">{error}</ErrorAlertLine>}
                <Text size="none" fontSize="14" lineHeight="24">Choose the role for {names(people)}.</Text>
                <Field label="Role" required>
                    <RadioGroup items={ roleItems } value={ role } onValueChange={ (v) => setRole(v as UserRole) } direction="vertical" isDisabled={ pending } />
                </Field>
            </div>
        </Dialog>
    );
}

interface RemoveProps {
    people: Person[];
    onClose: () => void;
    onDone: (message: string) => void;
}

export function RemoveDialog({ people, onClose, onDone }: RemoveProps) {
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [hosting, setHosting] = useState<MeetingSummary[]>([]);

    const remove = async () => {
        setPending(true);
        setError(null);
        setHosting([]);
        try {
            await api.removePeople(people.map((p) => p.id));
            onDone(people.length === 1 ? `${people[0].name} was removed.` : `${people.length} people were removed.`);
        } catch (e) {
            if (isApiError(e) && e.code === 'CONFLICT') setHosting((e.details ?? []) as MeetingSummary[]);
            setError(errorMessage(e));
            setPending(false);
        }
    };

    return (
        <Dialog
            title={ people.length === 1 ? `Remove ${people[0].name}?` : `Remove ${people.length} people?` }
            onClose={ pending ? () => undefined : onClose }
            footer={ (
                <>
                    <Button caption="Keep" fill="outline" color="secondary" isDisabled={ pending } onClick={ onClose } />
                    <SubmitButton pending={ pending } caption="Remove" pendingCaption="Removing..." color="critical" onClick={ remove } />
                </>
            ) }
        >
            <div className="stack">
                {error && (hosting.length > 0
                    ? <WarningAlertLine size="36">{error}</WarningAlertLine>
                    : <ErrorAlertLine size="36">{error}</ErrorAlertLine>)}
                {hosting.length > 0 && (
                    <ul className="rows" aria-label="Meetings that block removal">
                        {hosting.map((m) => (
                            <li key={ m.id } className="rows__item">
                                <div className="rows__main">
                                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{m.title}</Text>
                                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">{formatDate(m.date)}, {m.start}-{m.end}</Text>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
                <Text size="none" fontSize="14" lineHeight="24">
                    {names(people)} will be removed from the directory and from meetings that have not started. Past attendance records are kept.
                </Text>
            </div>
        </Dialog>
    );
}
