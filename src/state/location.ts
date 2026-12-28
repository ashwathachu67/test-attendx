import { getDevSettings } from '../api/devSettings';
import type { ScanLocation } from '../api/client';
import type { Building } from '../domain/types';

const TIMEOUT_MS = 10_000;

function browserLocation(): Promise<ScanLocation> {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve({ error: 'unavailable' });
    return new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null }),
            (err) => resolve({ error: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
            { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 0 },
        );
    });
}

/**
 * Where the device is, for location validation. Honours the developer override (Developer tools -> device location)
 * so every outcome can be reproduced from a desktop browser.
 */
export async function getDeviceLocation(building: Pick<Building, 'latitude' | 'longitude'> | null | undefined): Promise<ScanLocation> {
    switch (getDevSettings().location) {
        case 'at-building':
            return building ? { latitude: building.latitude, longitude: building.longitude, accuracy: 10 } : { error: 'unavailable' };
        case 'far-away':
            return building ? { latitude: building.latitude + 0.05, longitude: building.longitude + 0.05, accuracy: 10 } : { error: 'unavailable' };
        case 'denied':
            return { error: 'denied' };
        case 'unavailable':
            return { error: 'unavailable' };
        default:
            return browserLocation();
    }
}
