import React from 'react';
import { ErrorState } from './States';
import { ErrorIcon } from '../icons';

interface State { error: Error | null }

/** Last line of defence: a crash in one screen shows a recoverable message instead of a blank page. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error('Unhandled UI error', error, info.componentStack);
    }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <ErrorState
                icon={ ErrorIcon }
                title="This page ran into a problem"
                description="Your data is safe. Reload the page to continue."
                reference={ this.state.error.message.slice(0, 60) }
                onRetry={ () => { this.setState({ error: null }); window.location.reload(); } }
            />
        );
    }
}
