import React from 'react';
import { ErrorAlert, SuccessAlert, Text, WarningAlert } from '@epam/uui';

type Size = '36' | '48';
const line = (children: React.ReactNode) => <Text size="none" fontSize="14" lineHeight="18">{children}</Text>;

/** One-line alerts. The UUI alerts need a Text child; these keep call sites short. */
export const ErrorAlertLine = ({ children, size, actions, onClose }: { children: React.ReactNode; size?: Size; actions?: { name: string; action: () => void }[]; onClose?: () => void }) => (
    <ErrorAlert size={ size } actions={ actions } onClose={ onClose }>{line(children)}</ErrorAlert>
);
export const WarningAlertLine = ({ children, size, actions, onClose }: { children: React.ReactNode; size?: Size; actions?: { name: string; action: () => void }[]; onClose?: () => void }) => (
    <WarningAlert size={ size } actions={ actions } onClose={ onClose }>{line(children)}</WarningAlert>
);
export const SuccessAlertLine = ({ children, size, actions, onClose }: { children: React.ReactNode; size?: Size; actions?: { name: string; action: () => void }[]; onClose?: () => void }) => (
    <SuccessAlert size={ size } actions={ actions } onClose={ onClose }>{line(children)}</SuccessAlert>
);
