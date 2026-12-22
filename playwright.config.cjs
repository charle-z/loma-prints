const { defineConfig } = require('@playwright/test')
module.exports = defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  reporter: 'line',
  timeout: 35000,
  use: {
    baseURL: 'http://127.0.0.1:3137',
    viewport: { width: 375, height: 667 },
    trace: 'off',
    video: 'off',
  },
  projects: ['chromium', 'webkit', 'firefox'].map((browserName) => ({
    name: browserName,
    use: { browserName },
  })),
  webServer: {
    command: 'node tests/browser/server.cjs',
    url: 'http://127.0.0.1:3137/api/products',
    timeout: 30000,
  },
})
