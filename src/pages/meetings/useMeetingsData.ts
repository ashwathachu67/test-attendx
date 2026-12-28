import { api } from '../../api/client';
import type { Meeting, Person, Room } from '../../domain/types';
import { useCurrentUser } from '../../state/CurrentUser';
import { useLiveQuery } from '../../state/useLiveQuery';

export interface MeetingsData {
    meetings: Meeting[];
    rooms: Room[];
    people: Person[];
    roomOf: (m: Pick<Meeting, 'roomId'>) => Room | null;
    personOf: (id: number) => Person | undefined;
    participantsOf: (m: Pick<Meeting, 'participantIds'>) => Person[];
}

/** Meetings visible to the current user together with the rooms and people needed to display them. */
export function useMeetingsData() {
    const { user } = useCurrentUser();
    return useLiveQuery(async (): Promise<MeetingsData> => {
        const [meetings, rooms, people] = await Promise.all([api.listMeetings(), api.listRooms(), api.listPeople()]);
        const roomMap = new Map(rooms.map((r) => [r.id, r]));
        const personMap = new Map(people.map((p) => [p.id, p]));
        return {
            meetings,
            rooms,
            people,
            roomOf: (m) => (m.roomId === null ? null : roomMap.get(m.roomId) ?? null),
            personOf: (id) => personMap.get(id),
            participantsOf: (m) => m.participantIds.map((id) => personMap.get(id)).filter((p): p is Person => !!p),
        };
    }, [user.id]);
}
