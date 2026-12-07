const { defineConfig } = require('../../fyp-demo/node_modules/@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: 'capture.web.cjs',
  timeout: 360_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: 'list',
  outputDir: '../../fyp-demo/.runtime/section-4.5',
  use: { viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2 },
});
