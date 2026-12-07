const { defineConfig } = require('@playwright/test');

const recording = process.env.FYP_MODE === 'record';
const reports = recording ? 'output/reports/recording' : 'output/reports/functional';

module.exports = defineConfig({
  testDir: './tests',
  timeout: recording ? 105_000 : 45_000,
  expect: { timeout: recording ? 28_000 : 12_000 },
  workers: 1,
  retries: 0,
  outputDir: '.runtime/playwright',
  reporter: [
    ['list'],
    ['html', { outputFolder: reports + '/html', open: 'never' }],
    ['json', { outputFile: reports + '/results.json' }],
  ],
  use: {
    baseURL: process.env.FYP_WEB,
    viewport: recording ? { width: 1920, height: 1080 } : { width: 1440, height: 960 },
    locale: 'en-US',
    serviceWorkers: 'block',
    timezoneId: 'Asia/Karachi',
  },
});
