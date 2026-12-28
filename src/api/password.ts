// Password hashing with the platform's PBKDF2 (WebCrypto): salted, deliberately slow, and never reversible. Passwords are
// compared by hash; the app never stores or logs one.
import type { LoginCredential } from '../domain/types';
import { ApiError } from './errors';

/** OWASP's current minimum for PBKDF2-HMAC-SHA256. Each credential records its own count, so this can be raised later. */
export const PBKDF2_ITERATIONS = 600_000;

const toHex = (buf: ArrayBuffer): string => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(Math.floor(hex.length / 2));
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes;
};

/** WebCrypto only exists on https pages and on localhost; anywhere else the browser hides `crypto.subtle`. */
function subtle(): SubtleCrypto {
    const s = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
    if (!s) throw new ApiError('UNAVAILABLE', 'Signing in needs a secure connection. Open the app on localhost or over https.');
    return s;
}

export async function hashPassword(password: string, saltHex: string, iterations: number): Promise<string> {
    const s = subtle();
    const key = await s.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    return toHex(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256));
}

/** Compares without stopping at the first difference, so the time taken does not hint at how much matched. */
const sameHex = (a: string, b: string): boolean => {
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
};

export async function verifyPassword(password: string, cred: Pick<LoginCredential, 'salt' | 'hash' | 'iterations'>): Promise<boolean> {
    return sameHex(await hashPassword(password, cred.salt, cred.iterations), cred.hash);
}

/** Stands in for a real account when the username is unknown, so a wrong username takes as long as a wrong password. */
export const NO_SUCH_ACCOUNT: Pick<LoginCredential, 'salt' | 'hash' | 'iterations'> = { salt: '00'.repeat(16), hash: '00'.repeat(32), iterations: PBKDF2_ITERATIONS };
