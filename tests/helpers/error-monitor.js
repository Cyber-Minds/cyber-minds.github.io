// tests/helpers/error-monitor.js

// Allowed console noise or expected error patterns with documented reasons
const ALLOWED_CONSOLE_EXCEPTIONS = [
  {
    pattern: /favicon\.ico/i,
    reason: 'Missing favicon in test runner environment is non-critical.'
  },
  {
    pattern: /compute-pressure is not allowed in this document/i,
    reason: 'Browser policy blocks compute-pressure in local test environment.'
  },
  {
    pattern: /upgrade-insecure-requests/i,
    reason: 'Benign CSP report-only directive warning.'
  },
  {
    pattern: /Content-Security-Policy-Report-Only/i,
    reason: 'Report-only CSP policy messages are non-fatal.'
  },
  {
    pattern: /intentional getter error/i,
    reason: 'Deliberate error triggered by analytics safety tests.'
  },
  {
    pattern: /No available adapters/i,
    reason: 'Analytics adapter configuration is optional in local test environment.'
  },
  {
    pattern: /ERR_FAILED/i,
    reason: 'Expected network edge state failure in proxy/terminal tests.'
  },
  {
    pattern: /status of 429|Too Many Requests/i,
    reason: 'Expected rate-limit error handled gracefully by build sandbox error tests.'
  },
  {
    pattern: /status of 503|Service Unavailable/i,
    reason: 'Expected "sandbox is starting" replies exercised by the build sandbox retry tests.'
  }
];

// Allowed page-level error patterns (e.g. transient DOM timing races)
const ALLOWED_PAGE_EXCEPTIONS = [];

// Allowed request failures (same-origin responses) with documented reasons
const ALLOWED_REQUEST_EXCEPTIONS = [
  {
    urlPattern: /analytics\.js/i,
    reason: 'Analytics telemetry is disabled in local test environments.'
  },
  {
    urlPattern: /\/v1\/exec$/,
    reason: 'Mock execution sandbox rate-limits under test load.'
  },
  {
    urlPattern: /\/proxy(?:[/?]|$)/,
    reason: 'Terminal proxy test intentionally validates network edge states.'
  }
];

function attachErrorMonitor(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];

  // 1. Capture uncaught page exceptions (window.onerror / unhandled exceptions)
  page.on('pageerror', (error) => {
    const text = error.message;
    const isAllowed = ALLOWED_PAGE_EXCEPTIONS.some((ex) => ex.pattern.test(text));
    if (!isAllowed) {
      pageErrors.push(text);
    }
  });

  // 2. Capture console error logs
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') {
      const text = msg.text();
      const isAllowed = ALLOWED_CONSOLE_EXCEPTIONS.some((ex) => ex.pattern.test(text));
      if (!isAllowed) {
        consoleErrors.push(text);
      }
    }
  });

  // 3. Capture failed same-origin responses (status >= 400)
  page.on('response', (response) => {
    const url = response.url();
    const status = response.status();
    
    if (status >= 400) {
      // Ensure we only monitor same-origin / local resources
      if (url.includes('localhost') || url.includes('127.0.0.1') || url.startsWith('file:') || !url.startsWith('http')) {
        const isAllowed = ALLOWED_REQUEST_EXCEPTIONS.some((ex) => ex.urlPattern.test(url));
        if (!isAllowed) {
          failedRequests.push(`${url} (Status: ${status})`);
        }
      }
    }
  });

  // Helper function to assert no errors occurred on the current route
  const assertNoErrors = (routeDescription = page.url()) => {
    const errorsSummary = [];

    if (pageErrors.length > 0) {
      errorsSummary.push(`Uncaught Page Errors:\n  - ${pageErrors.join('\n  - ')}`);
    }
    if (consoleErrors.length > 0) {
      errorsSummary.push(`Console Error Logs:\n  - ${consoleErrors.join('\n  - ')}`);
    }
    if (failedRequests.length > 0) {
      errorsSummary.push(`Failed Same-Origin Requests:\n  - ${failedRequests.join('\n  - ')}`);
    }

    if (errorsSummary.length > 0) {
      throw new Error(`[Error Monitor] Failures detected on route [${routeDescription}]:\n\n${errorsSummary.join('\n\n')}`);
    }
  };

  return {
    assertNoErrors,
  };
}

module.exports = { attachErrorMonitor };
