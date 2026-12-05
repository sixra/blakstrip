import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { TOOLS } from '../../src/config/tools';
import { SAMPLE_PHOTO } from '../support/fixtures';
import { RedactorPage } from './pages/RedactorPage';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

test.describe('with reduced motion', () => {
  // The home's sample run then shows its final state at once, so axe never reads a colour halfway
  // through a row fading in.
  test.use({ reducedMotion: 'reduce' });

  // Derived from the registry, as the SEO suite already does, so a tool added
  // without a scan is impossible rather than merely unlikely.
  for (const path of ['/', ...TOOLS.map((tool) => tool.href), '/404']) {
    test(`no accessibility violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test('no accessibility violations with a tool opened in place on the home', async ({ page }) => {
    const redactor = new RedactorPage(page);
    await page.goto('/');
    await redactor.uploadTextFixture();
    await expect(page).toHaveURL('/pdf-redact');
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations).toEqual([]);
  });

  test('no accessibility violations with the photo question on the home', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
    await expect(
      page.getByRole('heading', { name: 'What do you want to do with this photo?' })
    ).toBeFocused();
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations).toEqual([]);
  });

  test('no accessibility violations with the Back dialog open on the home', async ({ page }) => {
    const redactor = new RedactorPage(page);
    await page.goto('/');
    await redactor.uploadTextFixture();
    await expect(page).toHaveURL('/pdf-redact');
    await redactor.drawBoxByKeyboard();
    await expect(page.getByText('1 box placed on page 1')).toBeVisible();
    await page.goBack();
    // By its name, which this axe run does not check: aria-dialog-name is a best-practice rule,
    // not a WCAG one, and it looks only at role="dialog", not at a native <dialog>.
    const dialog = page.getByRole('dialog', { name: 'Leave this PDF?' });
    await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused();
    const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(results.violations).toEqual([]);
  });
});

test('no accessibility violations with a document loaded', async ({ page }) => {
  // Scans the state the empty-page checks miss: the role="application" overlay,
  // the audit panel, the toolbar and thumbnails.
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations).toEqual([]);
});

test('no accessibility violations with a photo stripped', async ({ page }) => {
  // The state the empty-page scan misses: the findings list with its removed
  // values as bars, the verification verdict, and the preview.
  await page.goto('/media-strip');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);
  await page.getByRole('button', { name: /Remove all of it|Clean it anyway/ }).click();
  await expect(page.getByRole('button', { name: 'Download the clean file' })).toBeVisible();

  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations).toEqual([]);
});

test('no accessibility violations with an image compressed', async ({ page }) => {
  // The compression panel on its own page, where it is the whole content rather
  // than the tail of a strip. Same controls, different heading order around it.
  await page.goto('/image-compress');
  await page.locator('input[type=file]').setInputFiles(SAMPLE_PHOTO);

  // Waiting for the download button is waiting for a codec to have finished, so
  // the panel is scanned fully populated rather than mid-spinner.
  await expect(page.getByRole('button', { name: 'Download the smaller file' })).toBeVisible({
    timeout: 60_000,
  });

  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations).toEqual([]);
});

test('the verify dialog traps focus and restores it on close', async ({ page }) => {
  // axe cannot see either of these: a trap that leaks and focus that never comes
  // back are both invisible to a static scan, so they need a keyboard assertion.
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  await redactor.drawBoxByKeyboard();
  await redactor.export();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  // Returns a description of the focused element when it is a control *behind*
  // the modal, which is the actual failure mode. `document.body` is allowed: it is
  // where Chromium parks focus between the dialog and the browser's own chrome,
  // and no page control is reachable from there while the background is inert.
  const escapedControl = (): Promise<string | null> =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body || a.closest('dialog')) return null;
      return (a as HTMLElement).outerHTML.slice(0, 80);
    });

  // Backwards from the first control is where the previous hand-rolled trap
  // leaked, landing on the "Next" page button behind the dialog.
  await page.keyboard.press('Shift+Tab');
  expect(await escapedControl()).toBeNull();
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    expect(await escapedControl()).toBeNull();
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Verify before download' })).toBeFocused();
});

test('no accessibility violations with the verify dialog open', async ({ page }) => {
  const redactor = new RedactorPage(page);
  await redactor.goto();
  await redactor.uploadTextFixture();
  await redactor.drawBoxByKeyboard();
  await redactor.export();
  await expect(page.getByRole('dialog')).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(results.violations).toEqual([]);
});

// A contrast theme repaints backgrounds and text in system colours but leaves SVG fills alone, so
// an ink wordmark would sit on a black header there.
test('the wordmark stays readable in a dark contrast theme', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await page.goto('/');
  const ratios = await page.locator('header a[href="/"] svg').evaluate((svg) => {
    const luminance = (c: string): number => {
      const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
        const s = Number(v) / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string): number => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (light + 0.05) / (dark + 0.05);
    };
    let behind = '';
    for (let e: Element | null = svg; e && !behind; e = e.parentElement) {
      const bg = getComputedStyle(e).backgroundColor;
      if (!/^rgba\(.*, 0\)$/.test(bg)) behind = bg;
    }
    const fill = (selector: string): string => getComputedStyle(svg.querySelector(selector)!).fill;
    return { square: ratio(fill('rect'), behind), blak: ratio(fill('use'), behind) };
  });
  expect(ratios.square).toBeGreaterThan(3);
  expect(ratios.blak).toBeGreaterThan(4.5);
});
