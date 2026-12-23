/** Starts the built app and opens it in the Google Chrome already installed. */
import { spawn } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright-core';

export interface App {
  browser: Browser;
  page: Page;
  url: string;
  /** Errors the page logged or threw. */
  errors: string[];
  close(): Promise<void>;
}

export async function startApp(port: number): Promise<App> {
  const server = spawn('node', ['scripts/serve.mjs'], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout.once('data', () => resolve());
    server.once('exit', () => reject(new Error(`could not start a server on port ${port}`)));
  });
  const browser = await chromium.launch({ channel: 'chrome' }).catch((error: unknown) => {
    server.kill();
    throw error;
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // A failed request that a test forces is logged by the browser on its own.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text());
    }
  });
  return {
    browser,
    page,
    url: `http://127.0.0.1:${port}/`,
    errors,
    async close() {
      await browser.close();
      server.kill();
    },
  };
}
