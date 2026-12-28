import React, { useMemo } from 'react';
import { ErrorNotification, SuccessNotification, WarningNotification, HintNotification, Text } from '@epam/uui';
import { useUuiContext } from '@epam/uui-core';
import type { INotification } from '@epam/uui-core';

export interface NotifyAction { name: string; action: () => void }

type Variant = 'success' | 'error' | 'warning' | 'info';
const Card = { success: SuccessNotification, error: ErrorNotification, warning: WarningNotification, info: HintNotification };

/** Toast notifications. Render <Snackbar /> once near the app root for these to appear. */
export function useNotify() {
    const { uuiNotifications } = useUuiContext();
    return useMemo(() => {
        const show = (variant: Variant, message: string, actions?: NotifyAction[]) => {
            const Component = Card[variant];
            uuiNotifications
                .show((props: INotification) => (
                    <Component { ...props } actions={ actions }>
                        <Text size="none" fontSize="14" lineHeight="18">{message}</Text>
                    </Component>
                ), { duration: variant === 'error' ? 8 : 4 })
                .catch(() => undefined);
        };
        return {
            success: (message: string, actions?: NotifyAction[]) => show('success', message, actions),
            error: (message: string) => show('error', message),
            warning: (message: string) => show('warning', message),
            info: (message: string) => show('info', message),
        };
    }, [uuiNotifications]);
}
