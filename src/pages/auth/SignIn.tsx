import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useArrayDataSource } from '@epam/uui-core';
import { Button, LinkButton, PickerInput, Text, TextInput } from '@epam/uui';
import { AuthLayout } from './AuthLayout';
import { ErrorAlertLine, WarningAlertLine } from '../../ui/Alerts';
import { Field, SubmitButton, htmlInput } from '../../ui/FormKit';
import { api } from '../../api/client';
import { DEMO_PASSWORD } from '../../api/demoCredentials';
import { errorMessage, isApiError } from '../../api/errors';
import { demoAccounts } from '../../api/seed';
import type { DemoAccount } from '../../api/seed';
import { EyeIcon, EyeOffIcon } from '../../icons';

type Fields = { username?: string; password?: string };

/** Where to go after signing in: back to the page that sent you here, but only ever somewhere inside the app. */
function destination(state: unknown): string {
    const from = (state as { from?: unknown } | null)?.from;
    return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/auth') ? from : '/dashboard';
}

export function SignIn() {
    const navigate = useNavigate();
    const location = useLocation();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [pending, setPending] = useState(false);
    const [fieldErrors, setFieldErrors] = useState<Fields>({});
    const [problem, setProblem] = useState<{ tone: 'error' | 'warning'; text: string } | null>(null);
    const [demo, setDemo] = useState<string | null>(null);

    const accounts = useMemo(() => demoAccounts().map((a) => ({ ...a, id: a.username })), []);
    const accountsDs = useArrayDataSource<DemoAccount & { id: string }, string, unknown>({ items: accounts }, [accounts]);

    const submit = async () => {
        if (pending) return;
        setPending(true);
        setProblem(null);
        setFieldErrors({});
        try {
            await api.signIn(username, password);
            navigate(destination(location.state), { replace: true });
        } catch (e) {
            setPending(false);
            if (isApiError(e) && e.code === 'VALIDATION') {
                setFieldErrors((e.details ?? {}) as Fields);
                return;
            }
            const wrong = isApiError(e) && e.code === 'UNAUTHENTICATED';
            setProblem({ tone: isApiError(e) && e.code === 'FORBIDDEN' ? 'warning' : 'error', text: errorMessage(e) });
            if (wrong) {
                setPassword('');
                setTimeout(() => document.getElementById('password')?.focus(), 0);
            }
        }
    };

    return (
        <AuthLayout title="Sign in" subtitle="Use the username and password for your account.">
            <form className="form" onSubmit={ (e) => { e.preventDefault(); void submit(); } } noValidate aria-describedby="signin-alert">
                <div id="signin-alert" className="form__alerts" role="alert">
                    {problem?.tone === 'error' && <ErrorAlertLine>{problem.text}</ErrorAlertLine>}
                    {problem?.tone === 'warning' && <WarningAlertLine>{problem.text}</WarningAlertLine>}
                </div>

                <Field label="Username or work email" htmlFor="username" required error={ fieldErrors.username }>
                    <TextInput
                        id="username"
                        size="42"
                        value={ username }
                        onValueChange={ (x) => { setUsername(x ?? ''); setDemo(null); setFieldErrors((f) => ({ ...f, username: undefined })); } }
                        placeholder="e.g. amirta.varshini"
                        isInvalid={ !!fieldErrors.username }
                        isDisabled={ pending }
                        renderInput={ htmlInput({ type: 'text', autoComplete: 'username', autoCapitalize: 'none', spellCheck: false, autoFocus: true }) }
                    />
                </Field>

                <Field label="Password" htmlFor="password" required error={ fieldErrors.password }>
                    <TextInput
                        id="password"
                        size="42"
                        value={ password }
                        onValueChange={ (x) => { setPassword(x ?? ''); setDemo(null); setFieldErrors((f) => ({ ...f, password: undefined })); } }
                        placeholder="Enter your password"
                        isInvalid={ !!fieldErrors.password }
                        isDisabled={ pending }
                        icon={ showPassword ? EyeOffIcon : EyeIcon }
                        iconPosition="right"
                        onIconClick={ () => setShowPassword((s) => !s) }
                        renderInput={ htmlInput({ type: showPassword ? 'text' : 'password', autoComplete: 'current-password' }) }
                    />
                </Field>

                <div className="form__row">
                    <span />
                    <LinkButton caption="Forgot password?" onClick={ () => navigate('/auth/forgot') } />
                </div>

                <SubmitButton pending={ pending } caption="Sign in" pendingCaption="Signing in..." width="100%" onClick={ () => void submit() } />

                <div className="divider-text"><span>or</span></div>
                <Button caption="Continue with EPAM SSO" fill="outline" color="secondary" size="42" isDisabled={ pending } onClick={ () => navigate('/auth/sso') } rawProps={ { style: { width: '100%' } } } />

                {/* Only here because this is a demo with sample people; a real deployment would not list its accounts. */}
                <div className="auth__demo">
                    <Field label="Demo accounts" htmlFor="demo-account" hint={ `Pick a person to fill in the form. Every demo account uses the password ${DEMO_PASSWORD}.` }>
                        <PickerInput<DemoAccount & { id: string }, string>
                            dataSource={ accountsDs }
                            value={ demo as string }
                            onValueChange={ (id) => {
                                if (!id) return;
                                setDemo(id);
                                setUsername(id);
                                setPassword(DEMO_PASSWORD);
                                setProblem(null);
                                setFieldErrors({});
                            } }
                            selectionMode="single"
                            valueType="id"
                            getName={ (a) => `${a.name} (${a.role})` }
                            entityName="account"
                            placeholder="Choose a demo account"
                            isDisabled={ pending }
                            disableClear
                            rawProps={ { input: { id: 'demo-account' } } }
                        />
                    </Field>
                </div>
                <Text size="none" fontSize="12" lineHeight="18" color="tertiary" cx="auth__legal">By signing in you agree to the acceptable use policy.</Text>
            </form>
        </AuthLayout>
    );
}
