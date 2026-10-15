/**
 * The compressor, end to end, against the production build.
 *
 * The unit tests drive the `Compressor` directly and the panel has been scanned
 * for accessibility, but nothing had put a file through this page and read what
 * came out of the download. That is the only place the whole chain is visible at
 * once: the drop zone identifies the bytes, the worker compiles its inlined wasm
 * under the strict CSP, and the browser saves a file.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { formatBytes, percentSaved, PRESETS } from '../../src/lib/media/compress';
import { SAMPLE_PHOTO } from '../support/fixtures';

/** What `tests/browser/hub-samples.test.ts` measured, as the hub reads it. */
interface Measured {
  source: { bytes: number; width: number; height: number };
  presets: { preset: string; bytes: number; format: string }[];
}

// Read rather than imported: Playwright runs this through Node's loader, which
// wants an import attribute for JSON, while the page imports the same file
// through Vite, which does not.
const measured = async (): Promise<Measured> =>
  JSON.parse(
    await readFile(
      fileURLToPath(
        new URL('../../src/assets/samples/sample-photo.compressed.json', import.meta.url)
      ),
      'utf8'
    )
  ) as Measured;

/**
 * Opens the sample photo and waits for its first compression to finish. Compression starts on its
 * own, and the download button appears with the first result.
 */
async function openSample(page: Page): Promise<void> {
  await page.goto('/image-compress');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);
  await expect(page.getByRole('button', { name: 'Download the smaller file' })).toBeVisible({
    timeout: 60_000,
  });
}

/** Holds every request for `url` until released, so the work waiting on it stays in progress. */
async function holdRequests(context: BrowserContext, url: string): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await context.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

// The AVIF encoder, fetched the first time a compression asks for AVIF.
const AVIF_ENCODER = '**/avif-*.js';

test('compresses a dropped photo and downloads something smaller', async ({ page }) => {
  const source = await readFile(SAMPLE_PHOTO);
  await openSample(page);
  const download = page.getByRole('button', { name: 'Download the smaller file' });

  // The panel re-reads its own output. Nothing survived, because encoding from
  // raw pixels leaves nowhere for the source's GPS and camera data to go.
  await expect(page.getByText('Re-read the compressed file')).toBeVisible();

  const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);

  // The balanced preset keeps the source format, so this should still be a JPEG
  // and it should be named for one: a WebP body behind a .jpg name is a file
  // some applications refuse to open.
  expect(saved.suggestedFilename()).toBe('sample-photo-small.jpg');

  const path = await saved.path();
  const bytes = await readFile(path);
  expect(bytes.length).toBeLessThan(source.length);
  // Start and end markers: a length comparison accepts an empty file, and a
  // truncated JPEG still begins with SOI.
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  expect([bytes.at(-2), bytes.at(-1)]).toEqual([0xff, 0xd9]);
});

test('is reachable from the metadata tool once a photo is clean', async ({ page }) => {
  // This link is the only route between the two tools, so losing it silently
  // strands anyone who wants both things done to one picture.
  await page.goto('/media-strip');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);
  await page.getByRole('button', { name: /Remove all of it|Clean it anyway/ }).click();

  await page.getByRole('link', { name: 'Compress an image' }).click();
  await expect(page).toHaveURL(/\/image-compress$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compress an image');
});

test('the preview opens fitted, showing the whole picture', async ({ page }) => {
  await openSample(page);
  await expect(page.getByRole('button', { name: 'Show at full size' })).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  await expect(page.getByText('The whole picture, fitted to the space.')).toBeVisible();

  const picture = page.getByRole('img', { name: 'The compressed picture' });
  await expect(picture).toHaveJSProperty('complete', true);
  const { natural, drawn, well } = await picture.evaluate((img: HTMLImageElement) => {
    const r = img.getBoundingClientRect();
    const w = img.closest('figure')!.getBoundingClientRect();
    return {
      natural: { width: img.naturalWidth, height: img.naturalHeight },
      drawn: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width },
      well: { left: w.left, top: w.top, right: w.right, bottom: w.bottom },
    };
  });
  // Drawn smaller than its own pixels, in proportion, and with no edge past the well.
  expect(drawn.width).toBeLessThan(natural.width);
  expect(drawn.width / (drawn.bottom - drawn.top)).toBeCloseTo(natural.width / natural.height, 1);
  expect(drawn.left).toBeGreaterThanOrEqual(well.left);
  expect(drawn.top).toBeGreaterThanOrEqual(well.top);
  expect(drawn.right).toBeLessThanOrEqual(well.right);
  expect(drawn.bottom).toBeLessThanOrEqual(well.bottom);
});

for (const width of [1280, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('"Show at full size" shows the picture 1:1 in a scroll box the keyboard reaches', async ({
      page,
    }) => {
      await openSample(page);
      const toggle = page.getByRole('button', { name: 'Show at full size' });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByText('Shown at full size, so scroll to judge the detail.')
      ).toBeVisible();

      const box = page.getByRole('group', {
        name: 'The compressed picture, at full size. Scroll to pan.',
      });
      // The box sits just before the toggles, so one Shift+Tab from the toggle lands on it.
      await page.keyboard.press('Shift+Tab');
      await expect(box).toBeFocused();
      // Chromium puts a scroll box in the tab order by itself, so the step above passes even
      // without the attribute.
      await expect(box).toHaveAttribute('tabindex', '0');

      const picture = box.getByRole('img', { name: 'The compressed picture' });
      await expect(picture).toHaveJSProperty('complete', true);
      const { natural, drawn, overflows, pageWidth } = await picture.evaluate(
        (img: HTMLImageElement) => ({
          natural: img.naturalWidth,
          drawn: img.getBoundingClientRect().width,
          overflows: img.parentElement!.scrollWidth > img.parentElement!.clientWidth,
          pageWidth: document.documentElement.scrollWidth,
        })
      );
      expect(drawn).toBe(natural);
      // The box scrolls inside the well; the page itself stays as wide as the window.
      expect(overflows).toBe(true);
      expect(pageWidth).toBeLessThanOrEqual(width);
    });
  });
}

test('"Download the smaller file" keeps the disabled look while compressing, hovered or not', async ({
  page,
  context,
}) => {
  await openSample(page);
  const release = await holdRequests(context, AVIF_ENCODER);
  await page.getByText('Settings').click();
  await page.getByLabel('Save as').selectOption('avif');

  const download = page.getByRole('button', { name: 'Download the smaller file' });
  await expect(download).toBeDisabled();
  const look = (): Promise<string[]> =>
    download.evaluate((b) => {
      const s = getComputedStyle(b);
      return [s.backgroundColor, s.borderTopColor, s.color];
    });
  // Ground fill and edge, disabled text.
  const disabled = ['rgb(232, 233, 236)', 'rgb(232, 233, 236)', 'rgb(107, 112, 121)'];
  expect(await look()).toEqual(disabled);

  await download.hover();
  // A hover lands on the next frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
  expect(await look()).toEqual(disabled);
  await expect(download).toBeDisabled();
  release();
});

test('the last result turns grey while a new compression runs', async ({ page, context }) => {
  await openSample(page);
  const saved = page.locator('dl > div', { hasText: 'Saved' }).locator('dd');
  const reread = page.getByText('Re-read the compressed file: still nothing identifying in it.');
  await expect(saved).toHaveCSS('color', 'rgb(11, 12, 14)');
  await expect(reread).toHaveCSS('color', 'rgb(13, 115, 57)');

  const release = await holdRequests(context, AVIF_ENCODER);
  await page.getByText('Settings').click();
  await page.getByLabel('Save as').selectOption('avif');
  await expect(page.getByText('Compressing…')).toBeVisible();
  // The disabled grey: these numbers and this line describe the JPEG, not the AVIF on its way.
  await expect(saved).toHaveCSS('color', 'rgb(107, 112, 121)');
  await expect(reread).toHaveCSS('color', 'rgb(107, 112, 121)');

  release();
  await expect(page.getByText('Compressing…')).toBeHidden({ timeout: 60_000 });
  await expect(saved).toHaveCSS('color', 'rgb(11, 12, 14)');
  await expect(page.getByText('Encoded from raw pixels')).toHaveCSS('color', 'rgb(11, 12, 14)');
});

test('before the first result, the well shows the original and "Compare with original" is disabled', async ({
  page,
  context,
}) => {
  // The compression worker's script, so the first compression waits until released.
  const release = await holdRequests(context, '**/compress.worker-*.js');
  await page.goto('/image-compress');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);

  const compare = page.getByRole('button', { name: 'Compare with original' });
  await expect(page.getByRole('img', { name: 'The picture before compressing' })).toBeVisible();
  await expect(compare).toBeDisabled();

  release();
  await expect(page.getByRole('img', { name: 'The compressed picture' })).toBeVisible({
    timeout: 60_000,
  });
  await expect(compare).toBeEnabled();
});

test('"Compare with original" swaps the picture in both views and keeps its name', async ({
  page,
}) => {
  await openSample(page);
  // A cap under the sample's 1200px width, so the two pictures differ in width.
  await page.getByText('Settings').click();
  await page.getByLabel('Longest side').selectOption('1024');
  await expect(page.getByText('1024 × 768')).toBeVisible({ timeout: 60_000 });

  const compare = page.getByRole('button', { name: 'Compare with original' });
  const fullSize = page.getByRole('button', { name: 'Show at full size' });
  const compressed = page.getByRole('img', { name: 'The compressed picture' });
  const original = page.getByRole('img', { name: 'The picture before compressing' });
  await expect(compressed).toHaveJSProperty('naturalWidth', 1024);

  await compare.click();
  await expect(compare).toHaveAttribute('aria-pressed', 'true');
  await expect(original).toHaveJSProperty('naturalWidth', 1200);
  await expect(compressed).toHaveCount(0);

  await fullSize.click();
  await expect(
    page
      .getByRole('group', { name: 'The picture before compressing, at full size. Scroll to pan.' })
      .getByRole('img', { name: 'The picture before compressing' })
  ).toHaveJSProperty('naturalWidth', 1200);

  await compare.click();
  await expect(compare).toHaveAttribute('aria-pressed', 'false');
  await expect(
    page
      .getByRole('group', { name: 'The compressed picture, at full size. Scroll to pan.' })
      .getByRole('img', { name: 'The compressed picture' })
  ).toHaveJSProperty('naturalWidth', 1024);
});

test('the hub card quotes the measured sizes, not something near them', async ({ page }) => {
  // The card is the headline claim of this tool and the page says the numbers
  // are real. Nothing else reads them, so swapping the arguments to
  // `percentSaved`, or rendering the source size where an output belongs, would
  // ship a confidently wrong card with every other test still green.
  const compressed = await measured();
  await page.goto('/');
  // Scoped to main: the header nav links to the same route.
  const card = page.locator('main a[href="/image-compress"]');

  await expect(card).toContainText(
    `${compressed.source.width} × ${compressed.source.height} · ${formatBytes(compressed.source.bytes)}`
  );

  for (const { id, label } of PRESETS) {
    const row = compressed.presets.find((entry) => entry.preset === id);
    expect(row, `no measured row for the ${id} preset`).toBeDefined();
    const saved = percentSaved(compressed.source.bytes, row!.bytes);
    await expect(card).toContainText(
      `${label}${formatBytes(row!.bytes)} ${row!.format.toUpperCase()} · ${saved}% smaller`
    );
  }
});

test('refuses a file that is not an image it can decode', async ({ page }) => {
  await page.goto('/image-compress');
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('this is not a picture'),
  });

  // The refusal names the formats rather than failing silently or handing the
  // bytes to a decoder that would throw somewhere less legible.
  await expect(page.getByText(/unsupported file/i)).toBeVisible();
});

test('a failed re-encode keeps the previous result named for its own format', async ({
  page,
  context,
}) => {
  await page.goto('/image-compress');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);
  const download = page.getByRole('button', { name: 'Download the smaller file' });
  await expect(download).toBeVisible({ timeout: 60_000 });

  // AVIF is the one codec fetched on demand, so going offline makes it fail.
  await context.setOffline(true);
  await page.getByText('Settings').click();
  await page.getByLabel('Save as').selectOption('avif');
  await expect(page.getByText('Compressing…')).toBeHidden({ timeout: 60_000 });

  const [saved] = await Promise.all([page.waitForEvent('download'), download.click()]);
  expect(saved.suggestedFilename()).toBe('sample-photo-small.jpg');
  const bytes = await readFile(await saved.path());
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  await expect(page.getByRole('alert')).toContainText('The AVIF encoder could not be loaded');
});
