import React, { useSyncExternalStore } from 'react';
import { ErrorAlertLine, WarningAlertLine } from './Alerts';
import { getDbMode, isServerReachable, subscribeConnection } from '../api/db';

/**
 * Says so when this screen is not sharing data with the other devices, because that is otherwise invisible: a meeting
 * hosted on a laptop would simply "not exist" on a phone.
 *  - "browser" mode: the host has no data server, so this device keeps its own private copy.
 *  - server mode but unreachable: what is shown is the last data received and nothing can be saved until it is back.
 */
export function ConnectionBanner() {
    const reachable = useSyncExternalStore(subscribeConnection, isServerReachable);
    if (getDbMode() === 'browser') {
        return (
            <div className="conn-banner" role="status">
                <WarningAlertLine>
                    This device is not connected to a data server, so meetings and changes stay on this device only. Other devices will not see them.
                </WarningAlertLine>
            </div>
        );
    }
    if (!reachable) {
        return (
            <div className="conn-banner" role="alert">
                <ErrorAlertLine>
                    Can&apos;t reach the data server. You are seeing the last data it sent, and changes cannot be saved until it is back. Retrying...
                </ErrorAlertLine>
            </div>
        );
    }
    return null;
}
