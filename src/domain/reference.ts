import type { Building } from './types';

/** Reference data that is not edited in the app. Coordinates are what location validation compares against. */
export const buildings: Building[] = [
    // Addresses and coordinates are approximate: replace them with surveyed values before relying on location validation.
    { id: 'sattva-knowledge-city', name: 'Salarpuria Sattva Knowledge City', address: 'Raidurg, Hyderabad', latitude: 17.4355, longitude: 78.3795 },
    { id: 'gowra-palladium', name: 'Gowra Palladium', address: 'HITEC City, Hyderabad', latitude: 17.443, longitude: 78.383 },
];

export const equipmentOptions = ['Display', 'Projector', 'Video conferencing', 'Microphones', 'Whiteboard', 'Accessibility loop'];

export const buildingById = (id: string | null | undefined): Building | undefined => buildings.find((b) => b.id === id);
export const buildingByName = (name: string | null | undefined): Building | undefined => buildings.find((b) => b.name === name);

/** Working hours shown on room timelines. */
export const DAY_START_HOUR = 8;
export const DAY_END_HOUR = 18;
