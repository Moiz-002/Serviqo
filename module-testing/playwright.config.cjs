const { defineConfig } = require('../fyp-demo/node_modules/@playwright/test');
const label = process.env.SERVIQO_RECHECK === '1' ? 'playwright-recheck' : 'playwright';

module.exports = defineConfig({
  testDir: '.', testMatch: 'web.spec.cjs', timeout: 180_000,
  fullyParallel: true, workers: 2, expect: { timeout: 16_000 },
  outputDir: '.runtime/playwright',
  reporter: [['list'], ['json', { outputFile: `output/reports/${label}.json` }],
    ['html', { outputFolder: `output/reports/${label}-html`, open: 'never' }]],
});
