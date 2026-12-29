import React, { useState, useSyncExternalStore } from 'react';
import { Button, NumericInput, RadioGroup, Switch, Text } from '@epam/uui';
import { Dialog } from './Dialog';
import { Field } from './FormKit';
import { api } from '../api/client';
import { getDbMode } from '../api/db';
import { getDevSettings, setDevSettings, subscribeDevSettings } from '../api/devSettings';
import type { LocationMode } from '../api/devSettings';
import { errorMessage } from '../api/errors';
import { useNotify } from '../state/useNotify';

const locationItems: { id: LocationMode; name: string }[] = [
    { id: 'real', name: 'Use this device\'s real location' },
    { id: 'at-building', name: 'Pretend to be at the meeting building' },
    { id: 'far-away', name: 'Pretend to be far from the building' },
    { id: 'denied', name: 'Pretend location permission is denied' },
    { id: 'unavailable', name: 'Pretend location is unavailable' },
];

/** Switches for reproducing hard-to-reach states (device location, slow or failing requests) and resetting the demo data. */
export function DevTools({ onClose }: { onClose: () => void }) {
    const dev = useSyncExternalStore(subscribeDevSettings, getDevSettings);
    const notify = useNotify();
    const [resetting, setResetting] = useState(false);

    const reset = async () => {
        setResetting(true);
        try {
            await api.resetDemoData();
            notify.success('Demo data was reset.');
            onClose();
        } catch (e) {
            notify.error(errorMessage(e));
            setResetting(false);
        }
    };

    return (
        <Dialog title="Developer tools" onClose={ onClose } width={ 520 } footer={ <Button caption="Done" color="primary" onClick={ onClose } /> }>
            <div className="stack">
                <Field label="Device location used when scanning">
                    <RadioGroup items={ locationItems } value={ dev.location } onValueChange={ (v) => setDevSettings({ location: v as LocationMode }) } direction="vertical" />
                </Field>
                <div className="form-grid">
                    <Field label="Network delay (ms)" htmlFor="dev-latency">
                        <NumericInput id="dev-latency" value={ dev.latency } onValueChange={ (v) => setDevSettings({ latency: v ?? 0 }) } min={ 0 } max={ 5000 } />
                    </Field>
                    <Field label="Failures">
                        <Switch label="Make requests fail" value={ dev.failRequests } onValueChange={ (v) => setDevSettings({ failRequests: v }) } />
                    </Field>
                </div>
                <div>
                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">Demo data</Text>
                    <Text size="none" fontSize="12" lineHeight="18" color="secondary">
                        {getDbMode() === 'server'
                            ? 'Data is stored by the data server (a SQLite file on the computer that runs it): shared by every browser and device that opens the app, and kept when the server restarts. '
                            : 'No data server was found, so data is stored in this browser only and is not shared with other devices. '}
                        Resetting replaces everything with fresh sample meetings dated around today{getDbMode() === 'server' ? ' (the previous data is kept as a backup in the database file)' : ''}.
                    </Text>
                    {getDbMode() === 'server' && <a href="/debug/db" target="_blank" rel="noreferrer">Inspect the database (/debug/db)</a>}
                    <div className="mt-12"><Button caption={ resetting ? 'Resetting...' : 'Reset demo data' } fill="outline" color="critical" isDisabled={ resetting } onClick={ reset } /></div>
                </div>
            </div>
        </Dialog>
    );
}
