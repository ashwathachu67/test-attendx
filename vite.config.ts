import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { memoryDbPlugin } from './server/memoryDb';

export default defineConfig({
    // memoryDbPlugin hosts the in-memory database at /api/db (inspect it at /debug/db) in both `dev` and `preview`.
    plugins: [react(), svgr({ include: '**/*.svg?react' }), memoryDbPlugin()],
    server: { port: 5173 },
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts'],
    },
});
