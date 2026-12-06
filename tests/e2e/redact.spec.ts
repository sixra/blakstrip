import { expect, test } from '@playwright/test';
import { SECRETS_PDF } from '../support/fixtures';
import { holdRequests } from '../support/hold';
import { outputContains } from '../support/pdfbytes';
import { RedactorPage } from './pages/RedactorPage';

test('audits on load, redacts a box, and verifies a clean export', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  // Audit-on-load surfaces the fixture's metadata before any redaction.
  await expect(page.getByText(/hiding \d+ things/)).toBeVisible();

  // Draw a redaction box (the page-object waits for the page to render first).
  await redactor.drawBox();
  await expect(page.getByText('1 box placed on page 1')).toBeVisible();

  // Verify-on-export proves the output is clean.
  await redactor.export();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('No text, metadata, attachments, or scripts are recoverable');
});

test('shows only "Opening…" while a PDF opens', async ({ page, context }) => {
  // pdf.js reads the file in its worker, so holding the worker's script holds the opening.
  const release = await holdRequests(context, '**/pdf.worker.*');
  await page.goto('/pdf-redact');
  await page.locator('input[type=file]').setInputFiles(SECRETS_PDF);

  await expect(page.getByText('Opening…')).toBeVisible();
  await expect(page.getByText(/\d+ pages?,/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Verify before download' })).toHaveCount(0);

  release();
  await expect(page.getByText('2 pages, 1.6 KB')).toBeVisible();
});

test.describe('with service workers blocked', () => {
  test.use({ serviceWorkers: 'block' });

  test('says nothing is listed when the audit cannot run', async ({ page }) => {
    await page.route('**/audit.*.js', (route) => route.abort());
    const redactor = new RedactorPage(page);
    await redactor.goto();
    await redactor.uploadTextFixture();

    await expect(page.getByRole('alert')).toContainText(
      "Couldn't inspect this file for hidden data, so nothing is listed here."
    );
  });
});

test('keeps the two-finger hint to touch screens', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  await expect(page.getByText('Two fingers to zoom and move.')).toBeHidden();
});

test('opens the verify dialog with no redactions placed', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  await redactor.export();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('says what Verify before download does', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  await expect(
    page.getByRole('button', { name: 'Verify before download' })
  ).toHaveAccessibleDescription('Re-reads the output and lists anything still readable.');
});

test("counts a search's matches, then the boxes it placed on each page", async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  // Twice on page 1, once in page 2's footer.
  await redactor.search('Jane Author');
  await expect(page.getByText('3 matches for "Jane Author", not applied yet')).toBeVisible();

  await page.getByRole('button', { name: 'Redact all 3' }).click();
  await expect(page.getByText('2 boxes placed on page 1')).toBeVisible();
  await expect(page.getByText(/not applied yet/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('1 box placed on page 2')).toBeVisible();
});

test('the downloaded file no longer contains the redacted secret', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  // Search-redact-all, so the boxes provably sit on the secret rather than on
  // whatever happens to be at a hardcoded offset.
  await redactor.redactAllMatching('123-45-6789');
  await redactor.export();
  const bytes = await redactor.downloadFromDialog();

  // Positive controls first, so the absence assertions below cannot pass vacuously
  // on an empty or truncated download.
  expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-');
  expect(bytes.byteLength).toBeGreaterThan(10_000);
  expect(outputContains(bytes, '/Image')).toBe(true); // page 1 really was rasterized

  // Assert against the artifact itself, not against the app's own verdict: this
  // spec would still pass on a broken verifyExport, and that is the point.
  expect(outputContains(bytes, '123-45-6789')).toBe(false);
  // Same page, so rasterizing took it too.
  expect(outputContains(bytes, 'jane.author@example.com')).toBe(false);
});

test('re-fits the page when the viewport narrows', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  const canvas = page.locator('canvas');
  const size = (): Promise<{ w: number; h: number }> =>
    canvas.evaluate((c: HTMLCanvasElement) => ({
      w: parseInt(c.style.width, 10),
      h: parseInt(c.style.height, 10),
    }));
  const before = await size();

  // A phone: below 1280 the aside leaves the page's row, so a tablet width can widen the page.
  await page.setViewportSize({ width: 390, height: 800 });
  // Without a re-render the canvas keeps its old inline width and `max-w-full`
  // squashes it, so this poll is what actually distinguishes the two behaviours.
  await expect.poll(async () => (await size()).w).toBeLessThan(before.w);

  const after = await size();
  expect(after.w / after.h).toBeCloseTo(before.w / before.h, 2); // not distorted
});

test('authors a redaction box with the keyboard', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  // No mouse: focus the overlay and drive it with Enter + arrow keys.
  await redactor.drawBoxByKeyboard();
  await expect(page.getByText('1 box placed on page 1')).toBeVisible();
});

test('a box dragged past the page edge stays on the page and verifies clean', async ({ page }) => {
  // Wide enough to leave room beside the page to release the pointer over.
  await page.setViewportSize({ width: 1600, height: 1000 });
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();

  // From the blank right of the first text line to well past the page's right edge.
  await redactor.dragAcross({ x: 0.6, y: 0.07 }, { x: 1.3, y: 0.13 });
  await expect(page.getByText('1 box placed on page 1')).toBeVisible();
  // The remove button renders inside the redaction it removes.
  const box = await page
    .getByRole('button', { name: 'Remove redaction' })
    .locator('..')
    .boundingBox();
  const overlay = await redactor.overlay.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(overlay!.x + overlay!.width + 1);

  await redactor.export();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("didn't fully cover");
});

test('Remove redaction shows above the redaction it removes, on hover and on keyboard focus', async ({
  page,
}) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  await redactor.drawBoxByKeyboard();

  const remove = page.getByRole('button', { name: 'Remove redaction' });
  const redaction = remove.locator('..');
  const expectAboveTheRedaction = async (): Promise<void> => {
    const r = (await remove.boundingBox())!;
    const b = (await redaction.boundingBox())!;
    expect(r.y + r.height).toBeLessThanOrEqual(b.y);
    expect(r.x + r.width).toBeCloseTo(b.x + b.width, 0);
  };
  await expect(remove).toHaveCSS('opacity', '0');

  // Instant, or the page's smooth scroll moves the redaction out from under the pointer.
  await redaction.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const b = (await redaction.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(remove).toHaveCSS('opacity', '1');
  await expectAboveTheRedaction();
  expect(await remove.boundingBox()).toMatchObject({ width: 44, height: 44 });
  // Hovered itself, off the redaction, it stays. A fade would still read 1 as it starts, so
  // let it end.
  await remove.hover();
  await remove.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  await expect(remove).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect(remove).toHaveCSS('opacity', '0');

  await page.keyboard.press('Tab');
  await expect(remove).toBeFocused();
  await expect(remove).toHaveCSS('opacity', '1');
  await expectAboveTheRedaction();

  // Shown by focus, it takes a click too.
  await remove.click();
  await expect(page.getByText('1 box placed on page 1')).toHaveCount(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  // A finger never hovers a redaction, so its button never shows and must take no tap.
  // Asserted on the style: Chromium's emulated tap lands on the overlay even when the button
  // takes the pointer, so a tap cannot tell the two apart.
  test('the hidden Remove redaction takes no pointer', async ({ page }) => {
    const redactor = new RedactorPage(page);
    await redactor.goto();
    await redactor.uploadTextFixture();
    await redactor.drawBoxByKeyboard();

    await expect(page.getByRole('button', { name: 'Remove redaction' })).toHaveCSS(
      'pointer-events',
      'none'
    );
  });

  test('two fingers zoom and move, one finger redacts, and the download has the bar there', async ({
    page,
  }) => {
    const redactor = new RedactorPage(page);
    await redactor.goto();
    await redactor.uploadTextFixture();

    const zoom = (): Promise<number> => page.evaluate(() => window.visualViewport!.scale);
    // Every frame through the pinch and the re-render after it, the page stays painted. The
    // middle of the canvas never reads transparent.
    const canvas = page.locator('canvas').first();
    await canvas.evaluate((c: HTMLCanvasElement) => {
      const w = window as unknown as { minAlpha: number; watching: boolean };
      w.minAlpha = 255;
      w.watching = true;
      const tick = (): void => {
        if (!w.watching) return;
        const a = c
          .getContext('2d')!
          .getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3];
        w.minAlpha = Math.min(w.minAlpha, a);
        requestAnimationFrame(tick);
      };
      tick();
    });
    await redactor.pinchZoom({ x: 0.5, y: 0.5 }, 3);
    await expect.poll(zoom).toBeGreaterThan(2.5);

    // Once the pinch settles the page re-renders sharp. Device pixels follow the zoom.
    await expect
      .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth))
      .toBeGreaterThan(2.5);
    const minAlpha = await page.evaluate(() => {
      const w = window as unknown as { minAlpha: number; watching: boolean };
      w.watching = false;
      return w.minAlpha;
    });
    expect(minAlpha).toBe(255);

    // Two fingers move the zoomed view and draw nothing.
    const offset = (): Promise<number[]> =>
      page.evaluate(() => [window.visualViewport!.offsetLeft, window.visualViewport!.offsetTop]);
    const before = await offset();
    await redactor.touchDrag({ x: 0.5, y: 0.55 }, { x: 0.45, y: 0.45 }, 2);
    await expect.poll(offset).not.toEqual(before);
    await expect(page.getByText(/boxes? placed on page 1/)).toHaveCount(0);
    // Nor does it leave the outline of a redaction the first finger started.
    await expect(redactor.overlay.locator('..').locator('div.border-redact')).toHaveCount(0);
    // A pan glides on after the fingers lift. Draw once the view has stopped, as a person does.
    let last = await offset();
    await expect
      .poll(async () => {
        const now = await offset();
        const still = now[0] === last[0] && now[1] === last[1];
        last = now;
        return still;
      })
      .toBe(true);

    // One finger draws a redaction over empty paper, at the zoomed level. The page records where the
    // finger went down and came up, as fractions of the page.
    await redactor.overlay.evaluate((el) => {
      const at = (e: PointerEvent): number[] => {
        const o = el.getBoundingClientRect();
        return [(e.clientX - o.left) / o.width, (e.clientY - o.top) / o.height];
      };
      const seen: number[][] = [];
      (window as unknown as { finger: number[][] }).finger = seen;
      (el as HTMLElement).addEventListener('pointerdown', (e) => seen.push(at(e)));
      (el as HTMLElement).addEventListener('pointerup', (e) => seen.push(at(e)));
    });
    const aimed = { x0: 0.45, y0: 0.5, x1: 0.55, y1: 0.56 };
    await redactor.touchDrag({ x: aimed.x0, y: aimed.y0 }, { x: aimed.x1, y: aimed.y1 });
    await expect(page.getByText('1 box placed on page 1')).toBeAttached();
    const [down, up] = await page.evaluate(
      () => (window as unknown as { finger: number[][] }).finger
    );
    const finger = [down[0], down[1], up[0], up[1]];
    // Chromium's emulated touch lands within a few CSS pixels of where it is sent.
    [aimed.x0, aimed.y0, aimed.x1, aimed.y1].forEach((f, i) => expect(finger[i]).toBeCloseTo(f, 1));

    // The redaction covers exactly the stretch the finger dragged across.
    const bar = page.getByTestId('redact-overlay').locator('..').locator('div.bg-redact');
    const placed = await bar.evaluate((b) => {
      const o = b.parentElement!.getBoundingClientRect();
      const r = b.getBoundingClientRect();
      return [
        (r.left - o.left) / o.width,
        (r.top - o.top) / o.height,
        (r.right - o.left) / o.width,
        (r.bottom - o.top) / o.height,
      ];
    });
    placed.forEach((f, i) => expect(f).toBeCloseTo(finger[i], 2));

    // Back out to the whole page, as a visitor does to reach Verify.
    await redactor.pinchAtScreenCentre(1 / 3);
    await expect.poll(zoom).toBeLessThan(1.1);

    // The download, opened again, is black where the redaction was drawn and white beside it.
    await redactor.export();
    const bytes = await redactor.downloadFromDialog();
    await page.getByRole('button', { name: 'New file' }).click();
    await page.locator('input[type=file]').setInputFiles({
      name: 'secrets-redacted.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(bytes),
    });
    await expect(redactor.overlay).toHaveAttribute('data-page-ready', 'true');
    const brightness = (at: { x: number; y: number }): Promise<number> =>
      canvas.evaluate((c: HTMLCanvasElement, f) => {
        const [r, g, b] = c
          .getContext('2d')!
          .getImageData(Math.floor(c.width * f.x), Math.floor(c.height * f.y), 1, 1).data;
        return r + g + b;
      }, at);
    const [x0, y0, x1, y1] = placed;
    expect(await brightness({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 })).toBeLessThan(60);
    expect(await brightness({ x: x0 - 0.05, y: (y0 + y1) / 2 })).toBeGreaterThan(700);
    expect(await brightness({ x: (x0 + x1) / 2, y: y1 + 0.04 })).toBeGreaterThan(700);

    // Told on a touch screen, where one finger draws and two zoom and move the page.
    await expect(page.getByText('Two fingers to zoom and move.')).toBeVisible();
  });

  test('a mouse hovering a redaction can still press its Remove redaction', async ({ page }) => {
    const redactor = new RedactorPage(page);
    await redactor.goto();
    await redactor.uploadTextFixture();
    await redactor.drawBoxByKeyboard();

    const remove = page.getByRole('button', { name: 'Remove redaction' });
    const redaction = remove.locator('..');
    await redaction.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const b = await redactor.stableBox(redaction);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await remove.click();
    await expect(page.getByText('1 box placed on page 1')).toHaveCount(0);
  });
});

test('a match is marked in yellow with its words still black on it', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  await redactor.search('Jane Author');
  await expect(page.getByRole('button', { name: 'Redact all 3' })).toBeVisible();

  const mark = [255, 225, 128]; // --color-mark
  // On the page, beside the overlay, a box in the mark colour is a match.
  const match = await redactor.overlay
    .locator('..')
    .evaluateHandle(
      (onPage, rgb) =>
        [...onPage.querySelectorAll('div')].find(
          (e) => getComputedStyle(e).backgroundColor === `rgb(${rgb.join(', ')})`
        ),
      mark
    );
  const png = await match.asElement()!.screenshot();
  // Decoded in the page, which has an image decoder; the darkest and lightest pixel by sum.
  const { darkest, lightest } = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let dark = [255, 255, 255];
    let light = [0, 0, 0];
    const sum = (p: number[]): number => p[0] + p[1] + p[2];
    for (let i = 0; i < data.length; i += 4) {
      const p = [data[i], data[i + 1], data[i + 2]];
      if (sum(p) < sum(dark)) dark = p;
      if (sum(p) > sum(light)) light = p;
    }
    return { darkest: dark, lightest: light };
  }, png.toString('base64'));

  expect(lightest).toEqual(mark); // the mark on white paper
  expect(Math.max(...darkest)).toBeLessThan(40); // a glyph, black through the mark
});

test('the verify dialog shows a clean verdict in bold green, its caveat in grey and its text near-black', async ({
  page,
}) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  await redactor.export();

  const dialog = page.getByRole('dialog');
  const verdict = dialog.getByText(/^✓ No text, metadata, attachments, or scripts/);
  await expect(verdict).toHaveCSS('color', 'rgb(13, 115, 57)'); // --color-clean
  await expect(verdict).toHaveCSS('font-weight', '700');
  await expect(dialog.getByText(/^This re-reads the exported file/)).toHaveCSS(
    'color',
    'rgb(77, 82, 91)' // --color-muted
  );
  // The browser's own dialog text is #000, the redaction black.
  await expect(dialog).toHaveCSS('color', 'rgb(11, 12, 14)'); // --color-ink
});

test('the verify dialog scrolls a long recoverable text instead of squeezing its lines', async ({
  page,
}) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  // With nothing redacted, every line of the sample is still recoverable.
  await redactor.export();

  const list = page.getByRole('dialog').getByRole('list');
  const { overflows, squeezed } = await list.evaluate((ul) => ({
    overflows: ul.scrollHeight > ul.clientHeight,
    squeezed: [...ul.children].filter((li) => li.clientHeight < li.scrollHeight).length,
  }));
  expect(overflows).toBe(true);
  expect(squeezed).toBe(0);
});

test('the verify dialog leads a line still readable on a page you did not redact in bold amber', async ({
  page,
}) => {
  // Tall enough to keep page 1's footer in view while drawing over it.
  await page.setViewportSize({ width: 1280, height: 1000 });
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  // Page 1's footer line is page 2's too, so a box over it on page 1 leaves it readable there.
  await redactor.dragAcross({ x: 0.08, y: 0.93 }, { x: 0.6, y: 0.965 });
  await redactor.export();

  const lead = page.getByRole('dialog').getByText("Also on a page you didn't redact:");
  await expect(lead).toHaveCSS('color', 'rgb(164, 83, 9)'); // --color-medium
  await expect(lead).toHaveCSS('font-weight', '700');
  await expect(lead.locator('..')).toHaveCSS('color', 'rgb(11, 12, 14)'); // --color-ink
});
