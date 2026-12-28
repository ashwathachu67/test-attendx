/** UNAUTHENTICATED: nobody is signed in (or the session is no longer valid), or the sign-in details were wrong. */
export type ApiErrorCode = 'UNAUTHENTICATED' | 'NOT_FOUND' | 'FORBIDDEN' | 'VALIDATION' | 'CONFLICT' | 'INVALID_STATE' | 'UNAVAILABLE';

/** Shape of every failure the API can raise. UI code switches on `code`, never on the message. */
export class ApiError<D = unknown> extends Error {
    readonly code: ApiErrorCode;
    readonly details?: D;
    readonly reference: string;

    constructor(code: ApiErrorCode, message: string, details?: D) {
        super(message);
        this.name = 'ApiError';
        this.code = code;
        this.details = details;
        this.reference = `${code.slice(0, 3)}-${Math.random().toString(16).slice(2, 6).toUpperCase()}`;
    }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** Message safe to show to people for any thrown value. */
export const errorMessage = (e: unknown): string => (isApiError(e) ? e.message : 'Something went wrong. Please try again.');
