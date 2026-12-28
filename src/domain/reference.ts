import type { Building } from './types';

/** Reference data that is not edited in the app. Coordinates are what location validation compares against. */
export const buildings: Building[] = [
    { id: 'hq-north', name: 'HQ North', address: '123 Main St', latitude: 40.758, longitude: -73.9855 },
    { id: 'hq-south', name: 'HQ South', address: '456 Elm St', latitude: 40.7489, longitude: -73.968 },
    { id: 'annex', name: 'Annex', address: '789 Oak Ave', latitude: 40.7614, longitude: -73.9776 },
];

export const equipmentOptions = ['Display', 'Projector', 'Video conferencing', 'Microphones', 'Whiteboard', 'Accessibility loop'];

export const buildingById = (id: string | null | undefined): Building | undefined => buildings.find((b) => b.id === id);
export const buildingByName = (name: string | null | undefined): Building | undefined => buildings.find((b) => b.name === name);

/** Working hours shown on room timelines. */
export const DAY_START_HOUR = 8;
export const DAY_END_HOUR = 18;
