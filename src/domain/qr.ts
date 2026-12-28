// QR payloads: MTG-{meetingId}-{ENTRY|EXIT|STATIC}-{timestamp}-{nonce}

export type QrKind = 'ENTRY' | 'EXIT' | 'STATIC';

const nonce = (): string => {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

export const makeQrCode = (meetingId: number, kind: QrKind, at: number = Date.now()): string => `MTG-${meetingId}-${kind}-${at}-${nonce()}`;

export function parseQrCode(raw: string): { meetingId: number; kind: QrKind } | null {
    const m = /^MTG-(\d+)-(ENTRY|EXIT|STATIC)-\d+(?:-[0-9a-f]+)?$/.exec(raw.trim());
    return m ? { meetingId: Number(m[1]), kind: m[2] as QrKind } : null;
}

/** Link encoded in the QR image: opens the scan page and submits the code. Works from a phone camera app. */
export function scanUrl(meetingId: number, code: string): string {
    const { origin, pathname } = window.location;
    return `${origin}${pathname}#/meetings/${meetingId}/scan?code=${encodeURIComponent(code)}`;
}

/** Accepts either a bare code or a scan URL and returns the code. */
export function extractCode(text: string): string {
    const trimmed = text.trim();
    const m = /[?&]code=([^&#]+)/.exec(trimmed);
    return m ? decodeURIComponent(m[1]) : trimmed;
}

/** Rotating codes are issued every 3 s and stay redeemable for 10 s (see er-diagram.md). */
export const QR_ROTATION_SECONDS = 3;
export const QR_TTL_MS = 10_000;
