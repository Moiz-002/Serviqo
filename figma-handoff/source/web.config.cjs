const { defineConfig } = require('../../fyp-demo/node_modules/@playwright/test');
module.exports = defineConfig({
  testDir: '.',
  testMatch: 'web.capture.cjs',
  timeout: 1_200_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  outputDir: '../.runtime/playwright',
});
