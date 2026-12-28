import React, { useState, useSyncExternalStore } from 'react';
import { useArrayDataSource } from '@epam/uui-core';
import { Button, NumericInput, PickerInput, RadioGroup, Switch, Text } from '@epam/uui';
import { Dialog } from './Dialog';
import { Field } from './FormKit';
import { api } from '../api/client';
import { getDbMode } from '../api/db';
import { getDevSettings, setDevSettings, subscribeDevSettings } from '../api/devSettings';
import type { LocationMode } from '../api/devSettings';
import { errorMessage } from '../api/errors';
import type { Person } from '../domain/types';
import { useCurrentUser } from '../state/CurrentUser';
import { useNotify } from '../state/useNotify';

const locationItems: { id: LocationMode; name: string }[] = [
    { id: 'real', name: 'Use this device\'s real location' },
    { id: 'at-building', name: 'Pretend to be at the meeting building' },
    { id: 'far-away', name: 'Pretend to be far from the building' },
    { id: 'denied', name: 'Pretend location permission is denied' },
    { id: 'unavailable', name: 'Pretend location is unavailable' },
];

/**
 * Stand-in for sign-in until authentication exists, plus switches for reproducing hard-to-reach states.
 * "Acting as" is per tab, so open two tabs to see a host and a participant at the same time.
 */
export function DevTools({ onClose }: { onClose: () => void }) {
    const { user, people, switchUser } = useCurrentUser();
    const dev = useSyncExternalStore(subscribeDevSettings, getDevSettings);
    const notify = useNotify();
    const [resetting, setResetting] = useState(false);
    const ds = useArrayDataSource<Person, number, unknown>({ items: people.filter((p) => p.status !== 'Suspended') }, [people]);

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
                <Field label="Acting as" htmlFor="dev-user" hint="Until sign-in exists, pick who you are. This applies to this browser tab only.">
                    <PickerInput<Person, number>
                        dataSource={ ds }
                        value={ user.id }
                        onValueChange={ (id) => { if (id) { switchUser(id); onClose(); } } }
                        selectionMode="single"
                        valueType="id"
                        getName={ (p) => `${p.name} (${p.role})` }
                        entityName="person"
                        disableClear
                        rawProps={ { input: { id: 'dev-user' } } }
                    />
                </Field>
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
                            ? 'Data is held in memory by the data server (the dev or preview server): shared by every browser that opens the app, and cleared when the server stops. '
                            : 'No data server was found, so data is stored in this browser and shared by all its tabs. '}
                        Resetting replaces it with fresh sample meetings dated around today.
                    </Text>
                    {getDbMode() === 'server' && <a href="/debug/db" target="_blank" rel="noreferrer">Inspect the database (/debug/db)</a>}
                    <div className="mt-12"><Button caption={ resetting ? 'Resetting...' : 'Reset demo data' } fill="outline" color="critical" isDisabled={ resetting } onClick={ reset } /></div>
                </div>
            </div>
        </Dialog>
    );
}
