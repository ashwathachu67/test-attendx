import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { errorMessage } from '../api/errors';
import type { QRSessionType, Response } from '../domain/types';
import { useNotify } from './useNotify';

export type ActionKey = 'start' | 'end' | 'entry' | 'exit' | 'stop' | 'respond' | 'cancel';

/** Host and participant actions on one meeting, with pending state and error toasts handled in one place. */
export function useMeetingActions(meetingId: number) {
    const navigate = useNavigate();
    const notify = useNotify();
    const [busy, setBusy] = useState<ActionKey | null>(null);

    const run = useCallback(async (key: ActionKey, fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
        setBusy(key);
        try {
            await fn();
            if (success) notify.success(success);
            return true;
        } catch (e) {
            notify.error(errorMessage(e));
            return false;
        } finally {
            setBusy(null);
        }
    }, [notify]);

    return {
        busy,
        start: () => run('start', () => api.startMeeting(meetingId), 'Meeting started.'),
        end: () => run('end', () => api.endMeeting(meetingId), 'Meeting ended. You can now review attendance.'),
        /** Opens a session and jumps to the presenter so the code is on screen straight away. */
        startSession: async (type: QRSessionType) => {
            if (await run(type === 'Entry' ? 'entry' : 'exit', () => api.startQrSession(meetingId, type))) navigate(`/meetings/${meetingId}/qr/dynamic`);
        },
        stopSession: () => run('stop', () => api.stopQrSession(meetingId), 'QR session stopped.'),
        respond: (response: Response) => run('respond', () => api.respond(meetingId, response), response === 'Accepted' ? 'You accepted this meeting.' : 'You declined this meeting.'),
    };
}
