import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { ContextProvider } from '@epam/uui-core';
import { Snackbar } from '@epam/uui';
import '@epam/uui-components/styles.css';
import '@epam/uui/styles.css';
import '@epam/assets/css/theme/theme_promo.css';
import './app.css';
import { App } from './App';
import { Boot } from './ui/Boot';

// Boot connects to the data store first, so every screen can read the data synchronously. With no data server on the
// host it falls back to this browser's storage; with one that cannot be reached it says so and keeps trying.
createRoot(document.getElementById('root')!).render(
    <HashRouter future={ { v7_startTransition: true, v7_relativeSplatPath: true } }>
        <ContextProvider onInitCompleted={ () => {} }>
            {/* Inside the provider because the start-up screens are UUI components too. */}
            <Boot>
                <App />
            </Boot>
            <Snackbar />
        </ContextProvider>
    </HashRouter>,
);
