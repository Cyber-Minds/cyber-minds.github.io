// tests/base-test.js
const { test: baseTest, expect } = require('@playwright/test');
const { attachErrorMonitor } = require('./helpers/error-monitor');

// Extend Playwright's test fixture to automatically include the error monitor
const test = baseTest.extend({
  page: async ({ page }, use) => {
    const monitor = attachErrorMonitor(page);
    
    // Run the test
    await use(page);
    
    // Automatically check for any unhandled errors after the test completes
    monitor.assertNoErrors();
  },
});

module.exports = { test, expect };