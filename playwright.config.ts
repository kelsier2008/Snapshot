import { defineConfig, devices } from '@playwright/test'

// Runs against the Vite dev server and a local Supabase stack (see README → Testing).
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'off',
    permissions: ['camera', 'clipboard-read', 'clipboard-write'],
    launchOptions: {
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], permissions: ['camera', 'clipboard-read', 'clipboard-write'] } }],
})
