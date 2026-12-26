// Playwright page instrumentation shared by E2E tests: console errors/warnings, uncaught page
// errors, CSP violations reported by the browser and every request the page makes.

import type { Page } from 'playwright';

export interface CspViolation {
  directive: string;
  blockedUri: string;
  sample: string;
}

export interface PageMonitor {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly requests: string[];
  readonly failedRequests: string[];
  cspViolations(): Promise<CspViolation[]>;
}

declare global {
  interface Window {
    __cspViolations?: CspViolation[];
  }
}

export async function monitorPage(page: Page): Promise<PageMonitor> {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const requests: string[] = [];
  const failedRequests: string[] = [];

  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations?.push({
        directive: event.effectiveDirective,
        blockedUri: event.blockedURI,
        sample: event.sample,
      });
    });
  });

  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleErrors.push(`[${message.type()}] ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => requests.push(request.url()));
  page.on('requestfailed', (request) => {
    failedRequests.push(`${request.url()} (${request.failure()?.errorText ?? 'failed'})`);
  });

  return {
    consoleErrors,
    pageErrors,
    requests,
    failedRequests,
    cspViolations: () => page.evaluate(() => window.__cspViolations ?? []),
  };
}
