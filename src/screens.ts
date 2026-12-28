import type { DemoOption } from './ui/DemoBar';

const o = <T extends string>(id: T, caption: string): DemoOption<T> => ({ id, caption });

// State lists for the authentication screens that are still static mock-ups. Sign-in is real now and has no list.
export const FORGOT_STATES = [o('empty', 'Empty'), o('filled', 'Filled'), o('error', 'Invalid email'), o('sending', 'Sending'), o('sent', 'Link sent'), o('server', 'Server error')];
export const RESET_STATES = [o('empty', 'Empty'), o('weak', 'Weak password'), o('mismatch', 'Mismatch'), o('saving', 'Saving'), o('success', 'Success'), o('expired', 'Link expired')];
export const SSO_STATES = [o('redirecting', 'Redirecting'), o('failed', 'Failed'), o('denied', 'No access')];
