import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Badge, DropdownMenuBody, DropdownMenuButton, FlexSpacer, MainMenu, MainMenuAvatar, MainMenuButton, Burger, BurgerButton, Text } from '@epam/uui';
import { Dropdown } from '@epam/uui-components';
import type { AdaptiveItemProps } from '@epam/uui-components';
import { avatarUrl } from './avatar';
import { DevTools } from './DevTools';
import { Reminders } from './Reminders';
import { useCurrentUser } from '../state/CurrentUser';
import { PHONE_QUERY, useMediaQuery } from '../state/useMediaQuery';
import { CalendarIcon, LockIcon, PersonIcon, SettingsIcon } from '../icons';

interface NavLink { id: string; caption: string; path: string }

const links: NavLink[] = [
    { id: 'dashboard', caption: 'Dashboard', path: '/dashboard' },
    { id: 'meetings', caption: 'Meetings', path: '/meetings' },
    { id: 'rooms', caption: 'Rooms', path: '/rooms' },
    { id: 'people', caption: 'People', path: '/participants' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const { user, signOut } = useCurrentUser();
    const [devOpen, setDevOpen] = useState(false);
    // On a phone there is no room for the links next to the brand and the account menu, so they all live in the burger.
    // (Left to the adaptive menu, the account menu was the first thing to be squeezed out, which left no way to sign out.)
    const phone = useMediaQuery(PHONE_QUERY);

    const isActive = (l: NavLink) => pathname === l.path || pathname.startsWith(`${l.path}/`);

    const items: AdaptiveItemProps<{ caption?: string }>[] = [
        {
            id: 'burger',
            priority: 100,
            // On a phone the burger is always there and lists every link; elsewhere it only appears for the links that did not fit.
            collapsedContainer: !phone,
            render: (item, hidden = []) => (
                <Burger key={ item.id } renderBurgerContent={ (p) => (
                    <>
                        {(phone ? links.map((l) => ({ id: l.id, caption: l.caption })) : hidden.filter((h) => h.caption)).map((h) => (
                            <BurgerButton key={ h.id } caption={ h.caption } isActive={ isActive(links.find((l) => l.id === h.id)!) } onClick={ () => { navigate(links.find((l) => l.id === h.id)!.path); p.onClose?.(); } } />
                        ))}
                    </>
                ) } />
            ),
        },
        {
            id: 'brand',
            priority: 99,
            render: (p) => (
                <button key={ p.id } type="button" className="brand" onClick={ () => navigate('/dashboard') } aria-label="AttendX home">
                    <span className="brand__mark"><CalendarIcon /></span>
                    <Text size="none" fontSize="18" lineHeight="24" fontWeight="600" color="white">AttendX</Text>
                </button>
            ),
        },
        ...(phone ? [] : links).map((l, i): AdaptiveItemProps<{ caption?: string }> => ({
            id: l.id,
            priority: 10 - i,
            caption: l.caption,
            render: (p) => <MainMenuButton key={ p.id } caption={ l.caption } isActive={ isActive(l) } onClick={ () => navigate(l.path) } />,
        })),
        { id: 'spacer', priority: 100, render: (p) => <FlexSpacer key={ p.id } /> },
        {
            id: 'avatar',
            priority: 100, // never squeezed out: it holds Sign out
            render: (p) => (
                <Dropdown
                    key={ p.id }
                    renderTarget={ (props) => <MainMenuAvatar avatarUrl={ avatarUrl(user.name) } rawProps={ { 'aria-label': `${user.name} account menu` } } isDropdown { ...props } /> }
                    renderBody={ (props) => (
                        <DropdownMenuBody { ...props }>
                            <div className="usermenu">
                                <div className="usermenu__name">
                                    <PersonIcon />
                                    <Text size="none" fontSize="14" lineHeight="18" fontWeight="600">{user.name}</Text>
                                </div>
                                <Text size="none" fontSize="12" lineHeight="18" color="secondary">{user.email}</Text>
                                <Badge caption={ user.role } size="18" color={ user.role === 'Admin' ? 'warning' : 'info' } fill="outline" />
                            </div>
                            <DropdownMenuButton caption="Developer tools" icon={ SettingsIcon } onClick={ () => { setDevOpen(true); props.onClose?.(); } } />
                            <DropdownMenuButton caption="Sign out" icon={ LockIcon } onClick={ () => { props.onClose?.(); signOut(); } } />
                        </DropdownMenuBody>
                    ) }
                    placement="bottom-end"
                />
            ),
        },
    ];

    return (
        <div className="shell">
            <MainMenu items={ items } />
            <main className="page">{children}</main>
            <Reminders />
            {devOpen && <DevTools onClose={ () => setDevOpen(false) } />}
        </div>
    );
}
