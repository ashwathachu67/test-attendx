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
import { initDb } from './api/db';

const root = createRoot(document.getElementById('root')!);

// Connect to the data store first so every screen can read the data synchronously. Never rejects: with no data
// server it falls back to this browser's storage.
void initDb().then(() => {
    root.render(
        <HashRouter future={ { v7_startTransition: true, v7_relativeSplatPath: true } }>
            <ContextProvider onInitCompleted={ () => {} }>
                <App />
                <Snackbar />
            </ContextProvider>
        </HashRouter>,
    );
});
