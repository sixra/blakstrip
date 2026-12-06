import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import { SECRETS_PDF } from '../../support/fixtures';

/** Page Object for /pdf-redact. */
export class RedactorPage {
  readonly page: Page;
  readonly overlay: Locator;

  constructor(page: Page) {
    this.page = page;
    this.overlay = page.getByTestId('redact-overlay');
  }

  async goto(): Promise<void> {
    await this.page.goto('/pdf-redact');
  }

  /** Load the text-secrets fixture and wait for the viewer to settle. */
  async uploadTextFixture(): Promise<void> {
    await this.page.locator('input[type=file]').setInputFiles(SECRETS_PDF);
    await expect(this.overlay).toHaveAttribute('data-page-ready', 'true');
    // Thumbnails are appended one at a time and re-lay-out the viewer, so waiting
    // on the page render alone leaves a later append free to shift the overlay
    // between measuring it and dragging on it. The fixture has two pages.
    await expect(
      this.page
        .getByRole('navigation', { name: 'Pages' })
        .getByRole('button', { name: /^Page \d+$/ })
    ).toHaveCount(2);
  }

  /** Draw a redaction rectangle inside the rendered page. */
  async drawBox(): Promise<void> {
    // The canvas is tall and can sit below the fold; raw mouse.move does not
    // auto-scroll, so bring the overlay's top into view and draw near it.
    // Instant, because the page scrolls smoothly and a long scroll outlasts stableBox.
    await this.overlay.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const box = await this.stableBox();
    const x = box.x + box.width * 0.25;
    // The fixture's first text line sits ~9% down the page; 12% lands the drag on
    // actual glyphs rather than the top margin, so the redaction lands on text.
    const y = box.y + box.height * 0.12;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + 140, y + 30, { steps: 6 });
    await this.page.mouse.up();
  }

  /** Drag between two points given as fractions of the page; either may lie beyond it. */
  async dragAcross(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
    await this.overlay.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const box = await this.stableBox();
    await this.page.mouse.move(box.x + box.width * from.x, box.y + box.height * from.y);
    await this.page.mouse.down();
    await this.page.mouse.move(box.x + box.width * to.x, box.y + box.height * to.y, { steps: 8 });
    await this.page.mouse.up();
  }

  /** A page fraction as touch input takes it, in CSS pixels from the top-left of the zoomed view. */
  private async screenPoint(at: { x: number; y: number }): Promise<{ x: number; y: number }> {
    return this.overlay.evaluate((el, f) => {
      const r = el.getBoundingClientRect();
      const vv = window.visualViewport!;
      return {
        x: r.left + r.width * f.x - vv.offsetLeft,
        y: r.top + r.height * f.y - vv.offsetTop,
      };
    }, at);
  }

  /** Pinch the browser's zoom by `scaleFactor` around a point given as screenPoint gives it. */
  private async pinchAt(point: { x: number; y: number }, scaleFactor: number): Promise<void> {
    // Chromium on Linux, as in CI, ignores a synthesized touch pinch, so the browser's zoom stays
    // at 1. It does carry out a touchpad pinch, which zooms the same way.
    const linux = await this.page.evaluate(() => navigator.platform.startsWith('Linux'));
    const cdp = await this.page.context().newCDPSession(this.page);
    await cdp.send('Input.synthesizePinchGesture', {
      x: point.x,
      y: point.y,
      scaleFactor,
      gestureSourceType: linux ? 'mouse' : 'touch',
    });
    await cdp.detach();
  }

  /** Pinch the browser's zoom by `scaleFactor` around a point of the page, as two fingers do. */
  async pinchZoom(at: { x: number; y: number }, scaleFactor: number): Promise<void> {
    await this.overlay.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await this.pinchAt(await this.screenPoint(at), scaleFactor);
  }

  /** Pinch the browser's zoom by `scaleFactor` around the middle of the screen. */
  async pinchAtScreenCentre(scaleFactor: number): Promise<void> {
    const centre = await this.page.evaluate(() => ({
      x: window.visualViewport!.width / 2,
      y: window.visualViewport!.height / 2,
    }));
    await this.pinchAt(centre, scaleFactor);
  }

  /**
   * Drag one or two fingers from one page fraction to another. With two, the fingers sit
   * 60 CSS pixels apart and move together, as a two-finger pan does.
   */
  async touchDrag(
    from: { x: number; y: number },
    to: { x: number; y: number },
    fingers: 1 | 2 = 1
  ): Promise<void> {
    const a = await this.screenPoint(from);
    const b = await this.screenPoint(to);
    const points = (p: { x: number; y: number }): { x: number; y: number; id: number }[] =>
      fingers === 1
        ? [{ x: p.x, y: p.y, id: 0 }]
        : [
            { x: p.x, y: p.y, id: 0 },
            { x: p.x + 60, y: p.y, id: 1 },
          ];
    const cdp = await this.page.context().newCDPSession(this.page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(a) });
    const steps = 8;
    for (let i = 1; i <= steps; i += 1) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(p) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }

  /** An element's box (the overlay's by default), re-read until two consecutive reads agree. */
  async stableBox(target: Locator = this.overlay): Promise<{
    x: number;
    y: number;
    width: number;
    height: number;
  }> {
    let previous = await target.boundingBox();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await this.page.waitForTimeout(50);
      const current = await target.boundingBox();
      if (previous && current && current.x === previous.x && current.y === previous.y) {
        return current;
      }
      previous = current;
    }
    throw new Error('geometry never settled');
  }

  /** Author a redaction box using only the keyboard (Enter, arrows, Enter). */
  async drawBoxByKeyboard(): Promise<void> {
    await this.overlay.focus();
    await this.page.keyboard.press('Enter'); // start a box at page center
    await this.page.keyboard.press('ArrowRight'); // move
    await this.page.keyboard.press('ArrowDown');
    await this.page.keyboard.press('Shift+ArrowRight'); // grow width
    await this.page.keyboard.press('Enter'); // place it
  }

  /**
   * Redact every occurrence of a term. Unlike drawBox this provably lands on the
   * text, so a downstream assertion about that text means something.
   */
  async redactAllMatching(term: string): Promise<void> {
    await this.search(term);
    await this.page.getByRole('button', { name: /^Redact all \d+$/ }).click();
  }

  async search(term: string): Promise<void> {
    await this.page.getByRole('searchbox', { name: 'Find text to redact' }).fill(term);
    await this.page.getByRole('button', { name: 'Find' }).click();
  }

  async export(): Promise<void> {
    await this.page.getByRole('button', { name: 'Verify before download' }).click();
  }

  /** Confirm the verify dialog and return the bytes the browser actually saved. */
  async downloadFromDialog(): Promise<Uint8Array> {
    const dialog = this.page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const [download] = await Promise.all([
      this.page.waitForEvent('download'),
      dialog.getByRole('button', { name: /^Download/ }).click(),
    ]);
    const path = await download.path();
    return new Uint8Array(await readFile(path));
  }
}
