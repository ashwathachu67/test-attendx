import { useCallback, useSyncExternalStore } from 'react';

/** Phones and small tablets in portrait. Keep in step with the 700px breakpoints in app.css and meetings.css. */
export const PHONE_QUERY = '(max-width: 700px)';

/** Below this the meetings table (about 810px of columns) no longer fits without scrolling sideways, so the list uses cards. */
export const COMPACT_LIST_QUERY = '(max-width: 900px)';

const supported = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';

/** True while the screen matches a CSS media query, and updates when it stops (rotating a phone, resizing a window). */
export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback((onChange: () => void) => {
        if (!supported()) return () => undefined;
        const mq = window.matchMedia(query);
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [query]);
    return useSyncExternalStore(subscribe, () => (supported() ? window.matchMedia(query).matches : false), () => false);
}
