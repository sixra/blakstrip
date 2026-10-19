import type { BrowserContext } from '@playwright/test';

/** Holds every request for `url` until released, so the work waiting on it stays in progress. */
export async function holdRequests(context: BrowserContext, url: string): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await context.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
