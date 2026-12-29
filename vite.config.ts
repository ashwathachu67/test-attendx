import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { dataServerPlugin } from './server/dataServer';

// `--mode lan` (npm run dev:lan / npm run serve) is for opening the app from other devices, such as a phone on the same
// Wi-Fi: it serves over https with a self-signed certificate. Browsers only allow password hashing (WebCrypto) and the
// camera on https or localhost, so a phone cannot sign in or scan over plain http://<this-computer>:<port>.
export default defineConfig(({ mode }) => ({
    // dataServerPlugin hosts the shared database at /api/db (inspect it at /debug/db) in both `dev` and `preview`. It is
    // stored in the SQLite file data/attendx.db (override with the ATTENDX_DB environment variable), so it survives restarts.
    // Not in test mode: Vitest loads this config too, and must not open (or create) the real database file.
    plugins: [react(), svgr({ include: '**/*.svg?react' }), ...(mode === 'test' ? [] : [dataServerPlugin()]), ...(mode === 'lan' ? [basicSsl()] : [])],
    server: { port: 5173 },
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
    },
}));
