import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    testMatch: '**/*.spec.js',
    workers: 1,
    timeout: 45_000,
    use: {
        baseURL: 'http://127.0.0.1:4380',
        launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    },
    webServer: {
        command: 'PORT=4380 HOST=127.0.0.1 npm start',
        url: 'http://127.0.0.1:4380/',
    },
});
