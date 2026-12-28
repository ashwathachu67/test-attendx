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

// ---- short check-in codes ---------------------------------------------------------------------------------------
// The second way to check in: 6 digits shown next to the QR code that people type instead of scanning. A rotating QR
// that changes every 3 s is no use to someone reading digits off a screen, so a dynamic session's short code changes
// every 30 s and stays redeemable for 60 s after it was issued (30 s on screen, then 30 s of grace).

export const SHORT_CODE_LENGTH = 6;
export const SHORT_CODE_ROTATION_SECONDS = 30;
export const SHORT_CODE_TTL_MS = 60_000;

/** A random 6-digit code that is not in `avoid`. Rejection sampling keeps every code equally likely. */
export function makeShortCode(avoid: string[] = []): string {
    const space = 10 ** SHORT_CODE_LENGTH;
    const limit = Math.floor(2 ** 32 / space) * space;
    const buf = new Uint32Array(1);
    for (;;) {
        crypto.getRandomValues(buf);
        if (buf[0] >= limit) continue;
        const code = String(buf[0] % space).padStart(SHORT_CODE_LENGTH, '0');
        if (!avoid.includes(code)) return code;
    }
}

/** The 6 digits in what someone typed ("482913", "482 913" or "482-913"), or null when it is not a short code. */
export function parseShortCode(raw: string): string | null {
    const m = /^(\d{3})[\s-]?(\d{3})$/.exec(raw.trim());
    return m ? `${m[1]}${m[2]}` : null;
}

/** "482913" -> "482 913", the way it is shown. */
export const formatShortCode = (code: string): string => `${code.slice(0, 3)} ${code.slice(3)}`;
