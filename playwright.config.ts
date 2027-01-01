import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // One Electron app at a time: tests share the user data directory.
  workers: 1,
  reporter: 'list'
})
