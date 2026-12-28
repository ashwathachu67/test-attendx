import type { DemoOption } from './ui/DemoBar';

const o = <T extends string>(id: T, caption: string): DemoOption<T> => ({ id, caption });

// State lists for the authentication screens, which are still static mock-ups (authentication is not wired up yet).
export const SIGN_IN_STATES = [
    o('empty', 'Empty'), o('filled', 'Filled'), o('errors', 'Field errors'), o('wrong', 'Wrong credentials'),
    o('locked', 'Account locked'), o('submitting', 'Submitting'), o('server', 'Server error'),
];
export const FORGOT_STATES = [o('empty', 'Empty'), o('filled', 'Filled'), o('error', 'Invalid email'), o('sending', 'Sending'), o('sent', 'Link sent'), o('server', 'Server error')];
export const RESET_STATES = [o('empty', 'Empty'), o('weak', 'Weak password'), o('mismatch', 'Mismatch'), o('saving', 'Saving'), o('success', 'Success'), o('expired', 'Link expired')];
export const SSO_STATES = [o('redirecting', 'Redirecting'), o('failed', 'Failed'), o('denied', 'No access')];
