import React, { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { CurrentUserProvider } from './state/CurrentUser';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { SectionSpinner } from './ui/States';
import { ConnectionBanner } from './ui/ConnectionBanner';

// Each screen is its own chunk so the first paint only loads what the route needs.
const SignIn = lazy(() => import('./pages/auth/SignIn').then((m) => ({ default: m.SignIn })));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword').then((m) => ({ default: m.ResetPassword })));
const Sso = lazy(() => import('./pages/auth/Sso').then((m) => ({ default: m.Sso })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const MeetingList = lazy(() => import('./pages/meetings/MeetingList').then((m) => ({ default: m.MeetingList })));
const MeetingForm = lazy(() => import('./pages/meetings/MeetingForm').then((m) => ({ default: m.MeetingForm })));
const MeetingDetails = lazy(() => import('./pages/meetings/MeetingDetails').then((m) => ({ default: m.MeetingDetails })));
const StaticQRPreview = lazy(() => import('./pages/meetings/StaticQRPreview').then((m) => ({ default: m.StaticQRPreview })));
const DynamicQRPresentation = lazy(() => import('./pages/meetings/DynamicQRPresentation').then((m) => ({ default: m.DynamicQRPresentation })));
const ScanQR = lazy(() => import('./pages/meetings/ScanQR').then((m) => ({ default: m.ScanQR })));
const AttendanceReview = lazy(() => import('./pages/meetings/AttendanceReview').then((m) => ({ default: m.AttendanceReview })));
const RoomList = lazy(() => import('./pages/rooms/RoomList').then((m) => ({ default: m.RoomList })));
const RoomForm = lazy(() => import('./pages/rooms/RoomForm').then((m) => ({ default: m.RoomForm })));
const ParticipantList = lazy(() => import('./pages/participants/ParticipantList').then((m) => ({ default: m.ParticipantList })));

function ScrollToTop() {
    const { pathname } = useLocation();
    useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
    return null;
}

export function App() {
    return (
        <ErrorBoundary>
            <ScrollToTop />
            <ConnectionBanner />
            <Suspense fallback={ <SectionSpinner label="Loading..." /> }>
            <Routes>
                {/* Authentication screens are not wired up yet; the app runs as the user chosen in the account menu. */}
                <Route path="/auth/sign-in" element={ <SignIn /> } />
                <Route path="/auth/forgot" element={ <ForgotPassword /> } />
                <Route path="/auth/reset" element={ <ResetPassword /> } />
                <Route path="/auth/sso" element={ <Sso /> } />
                <Route
                    path="*"
                    element={ (
                        <CurrentUserProvider>
                            <Routes>
                                <Route path="/" element={ <Navigate to="/dashboard" replace /> } />
                                <Route path="/dashboard" element={ <Dashboard /> } />
                                <Route path="/meetings" element={ <MeetingList /> } />
                                <Route path="/meetings/new" element={ <MeetingForm /> } />
                                <Route path="/meetings/:id/edit" element={ <MeetingForm /> } />
                                <Route path="/meetings/:id/qr/static" element={ <StaticQRPreview /> } />
                                <Route path="/meetings/:id/qr/dynamic" element={ <DynamicQRPresentation /> } />
                                <Route path="/meetings/:id/scan" element={ <ScanQR /> } />
                                <Route path="/meetings/:id/attendance/review" element={ <AttendanceReview /> } />
                                <Route path="/meetings/:id" element={ <MeetingDetails /> } />
                                <Route path="/rooms" element={ <RoomList /> } />
                                <Route path="/rooms/new" element={ <RoomForm /> } />
                                <Route path="/rooms/:id/edit" element={ <RoomForm /> } />
                                <Route path="/participants" element={ <ParticipantList /> } />
                                <Route path="*" element={ <Navigate to="/dashboard" replace /> } />
                            </Routes>
                        </CurrentUserProvider>
                    ) }
                />
            </Routes>
            </Suspense>
        </ErrorBoundary>
    );
}
