/**
 * The home before a file: the mode tabs on the drop zone, the sample run inside it, and the table
 * of what each tool found in the sample files. Then a file opened in place, and Back and Forward.
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { toolFor, TOOLS } from '../../src/config/tools';
import { formatBytes, percentSaved, PRESETS } from '../../src/lib/media/compress';
import { SAMPLE_PHOTO, SECRETS_PDF } from '../support/fixtures';
import { holdRequests } from '../support/hold';
import { RedactorPage } from './pages/RedactorPage';

const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

const MODES = [
  {
    name: 'Pick by file type',
    line: 'Drop a PDF or a photo',
    hint: 'Photos as JPEG, PNG or WebP.',
    accept: 'application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp',
  },
  { name: 'Redact a PDF', line: 'Drop a PDF to redact', hint: '', accept: 'application/pdf' },
  {
    name: 'Remove image metadata',
    line: 'Drop a photo to remove its metadata',
    hint: 'JPEG, PNG or WebP.',
    accept: PHOTO_ACCEPT,
  },
  {
    name: 'Compress an image',
    line: 'Drop a photo to compress',
    hint: 'JPEG, PNG or WebP.',
    accept: PHOTO_ACCEPT,
  },
];

test.describe('the mode tabs', () => {
  test('are a tab list named "Mode" with "Pick by file type" selected', async ({ page }) => {
    await page.goto('/');
    const tablist = page.getByRole('tablist', { name: 'Mode' });
    await expect(tablist.getByRole('tab')).toHaveText(MODES.map((mode) => mode.name));
    await expect(tablist.getByRole('tab', { selected: true })).toHaveText('Pick by file type');
  });

  test('move the selection with the arrow keys, Home and End, and take one tab stop', async ({
    page,
  }) => {
    await page.goto('/');
    const selected = page.getByRole('tab', { selected: true });
    const press = async (key: string, name: string): Promise<void> => {
      await page.keyboard.press(key);
      await expect(selected).toHaveText(name);
      await expect(page.getByRole('tab', { name })).toBeFocused();
    };

    await page.getByRole('tab', { name: 'Pick by file type' }).focus();
    await press('ArrowRight', 'Redact a PDF');
    await press('ArrowLeft', 'Pick by file type');
    await press('ArrowLeft', 'Compress an image');
    await press('ArrowRight', 'Pick by file type');
    await press('End', 'Compress an image');
    await press('Home', 'Pick by file type');
    await press('ArrowRight', 'Redact a PDF');

    // Out of the row in one step, and back to the selected tab rather than the last one.
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Choose a file')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('tab', { name: 'Redact a PDF' })).toBeFocused();
  });

  test('change the line, the hint and what the input accepts, and not the address', async ({
    page,
  }) => {
    await page.goto('/');
    const address = page.url();
    const panel = page.getByRole('tabpanel');
    const input = page.getByLabel('Choose a file');

    for (const mode of [...MODES.slice(1), MODES[0]]) {
      await page.getByRole('tab', { name: mode.name }).click();
      await expect(panel).toHaveAccessibleName(mode.name);
      await expect(panel.getByText(/^Drop a /)).toHaveText(mode.line);
      await expect(input).toHaveAccessibleDescription(mode.hint);
      await expect(input).toHaveAttribute('accept', mode.accept);
      expect(page.url()).toBe(address);
    }
  });

  test('come back on "Pick by file type" after a reload', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Compress an image' }).click();
    await page.reload();
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Pick by file type');
  });
});

test('the tabs name every tool before the h1', async ({ page }) => {
  // Someone arriving from a search needs the jobs before the promise. The table also names every
  // tool, but below the h1, so a first mention after it means the tabs are missing.
  await page.goto('/');
  const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  const promise = text.indexOf('Nothing leaves your device.');
  expect(promise).toBeGreaterThan(-1);
  for (const tool of TOOLS) {
    expect(text.indexOf(tool.name), tool.name).toBeGreaterThan(-1);
    expect(text.indexOf(tool.name), tool.name).toBeLessThan(promise);
  }
});

test('the h1 marks "Nothing"', async ({ page }) => {
  await page.goto('/');
  const mark = page.getByRole('heading', { level: 1 }).getByText('Nothing', { exact: true });
  await expect(mark).toHaveCSS('background-color', 'rgb(255, 225, 128)');
});

const RUN_LIST = 'What the sample photo was carrying';

interface RunState {
  animations: { iterations: number; endTime: number }[];
  rows: { found: number; removed: number; value: string; barWidth: number; valueWidth: number }[];
  verify: number;
}

/** The sample run's animations, and what each row and the re-read line show right now. */
async function runState(page: Page, finish = false): Promise<RunState> {
  return page.evaluate(
    ([label, finishFirst]) => {
      const list = document.querySelector(`[aria-label="${label}"]`);
      const run = list?.parentElement;
      if (!list || !run) throw new Error('no sample run on the page');
      const inRun = document
        .getAnimations()
        .filter((a) => run.contains((a.effect as KeyframeEffect | null)?.target ?? null));
      if (finishFirst) for (const a of inRun) a.finish();

      const byText = (root: Element, text: string): Element => {
        const found = [...root.querySelectorAll('*')].find((e) => e.textContent?.trim() === text);
        if (!found) throw new Error(`no "${text}" in the sample run`);
        return found;
      };
      // The opacity a reader sees, which an ancestor's opacity also lowers.
      const seen = (el: Element): number => {
        let opacity = 1;
        for (let e: Element | null = el; e && e !== run.parentElement; e = e.parentElement) {
          opacity *= parseFloat(getComputedStyle(e).opacity);
        }
        return opacity;
      };

      return {
        animations: inRun.map((a) => {
          const timing = a.effect!.getComputedTiming();
          return { iterations: Number(timing.iterations), endTime: Number(timing.endTime) };
        }),
        rows: [...list.querySelectorAll('li')].map((row) => {
          const bar = row.querySelector('[aria-hidden="true"]:empty')!;
          const value = bar.parentElement!;
          return {
            found: seen(byText(row, 'found')),
            removed: seen(byText(row, 'removed')),
            value: getComputedStyle(value).backgroundColor,
            barWidth: bar.getBoundingClientRect().width,
            valueWidth: value.getBoundingClientRect().width,
          };
        }),
        verify: seen(byText(run, '0 remaining')),
      };
    },
    [RUN_LIST, finish] as const
  );
}

/** Every row barred and "removed", and the re-read line showing. */
function expectFinalState(state: RunState): void {
  expect(state.rows).toHaveLength(4);
  for (const row of state.rows) {
    expect(row.found).toBe(0);
    expect(row.removed).toBe(1);
    expect(row.value).toBe('rgb(0, 0, 0)');
    expect(row.barWidth).toBeGreaterThan(0);
    expect(row.barWidth).toBeCloseTo(row.valueWidth, 0);
  }
  expect(state.verify).toBe(1);
}

test.describe('the sample run', () => {
  test('plays once, is over within 10 seconds and stays on its final state', async ({ page }) => {
    await page.goto('/');
    const { animations } = await runState(page);
    expect(animations.length).toBeGreaterThan(0);
    for (const animation of animations) {
      expect(animation.iterations).toBe(1);
      expect(animation.endTime).toBeLessThanOrEqual(10_000);
    }
    // Long enough to read each value before its bar lands.
    expect(Math.max(...animations.map((animation) => animation.endTime))).toBeGreaterThanOrEqual(
      6_000
    );
    expectFinalState(await runState(page, true));
  });

  test('gives a screen reader the final state only', async ({ page }) => {
    await page.goto('/');
    const snapshot = await page.getByRole('list', { name: RUN_LIST }).ariaSnapshot();
    expect(snapshot).not.toContain('found');
    expect(snapshot.match(/removed/g)).toHaveLength(4);
  });

  test.describe('under reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('shows its final state at once', async ({ page }) => {
      await page.goto('/');
      const state = await runState(page);
      expect(state.animations).toEqual([]);
      expectFinalState(state);
    });
  });
});

/** What `tests/browser/home-samples.test.ts` measured, as the home reads it. */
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
 * The last three cells of each row in a tool's part of the table: Found, Value, and Severity or
 * saving.
 */
const tableRows = (page: Page, tool: string): Promise<string[][]> =>
  page
    .locator('tbody', { has: page.getByRole('link', { name: tool }) })
    .getByRole('row')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...(row as HTMLTableRowElement).cells].slice(-3).map((cell) => cell.innerText.trim())
      )
    );

test.describe('the sample-results table', () => {
  test('has the five column headers', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('columnheader')).toHaveText([
      'Tool',
      'File',
      'Found',
      'Value',
      'Severity or saving',
    ]);
  });

  test("links each tool's name to its page", async ({ page }) => {
    await page.goto('/');
    for (const tool of TOOLS) {
      await expect(
        page.getByRole('table').getByRole('link', { name: tool.name, exact: true })
      ).toHaveAttribute('href', tool.href);
    }
  });

  test('lists every finding the redactor reports for the sample PDF, severity in words', async ({
    page,
  }) => {
    const redactor = new RedactorPage(page);
    await redactor.goto();
    await redactor.uploadTextFixture();
    const heading = page.getByRole('heading', { name: /^This file is hiding \d+ things:$/ });
    await expect(heading).toBeVisible();
    // Each row of the redactor's list opens with the title, the severity, then the value read from
    // the file, or the sentence where nothing was read.
    const reported = await heading
      .locator('xpath=../following-sibling::ul[1]/li')
      .evaluateAll((items) =>
        items.map((item) =>
          [...item.children].slice(0, 3).map((part) => (part as HTMLElement).innerText.trim())
        )
      );
    expect(reported.length).toBeGreaterThan(0);

    await page.goto('/');
    expect(await tableRows(page, 'Redact a PDF')).toEqual(
      reported.map(([title, severity, value]) => [title, value, severity])
    );
  });

  test('quotes the measured sizes in the compress rows, not something near them', async ({
    page,
  }) => {
    // The page says these numbers are real, and nothing else reads them, so swapping the
    // arguments to `percentSaved`, or quoting the source size where an output belongs, would ship
    // a confidently wrong row with every other test still green.
    const compressed = await measured();
    await page.goto('/');
    const group = page.locator('tbody', {
      has: page.getByRole('link', { name: 'Compress an image' }),
    });
    await expect(group).toContainText(
      `${compressed.source.width} × ${compressed.source.height}, ${formatBytes(compressed.source.bytes)}`
    );

    const expected = PRESETS.map(({ id, label }) => {
      const row = compressed.presets.find((entry) => entry.preset === id);
      expect(row, `no measured row for the ${id} preset`).toBeDefined();
      return [
        label,
        `${formatBytes(row!.bytes)} ${row!.format.toUpperCase()}`,
        `${percentSaved(compressed.source.bytes, row!.bytes)}% smaller`,
      ];
    });
    expect(await tableRows(page, 'Compress an image')).toEqual(expected);
  });
});

for (const width of [1440, 390]) {
  test(`cuts off no value in the table or the sample run at ${width}px`, async ({ page }) => {
    // The page calls these real results, and a value never wraps, so one cut off by its cell or by
    // a panel's edge would undercut the claim.
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const cut = await page.locator('main').evaluate((main) =>
      [...main.querySelectorAll('*')]
        .filter((e) => {
          const s = getComputedStyle(e);
          const boxed = e.matches('td, li > *') || s.overflowX !== 'visible';
          return boxed && e.clientWidth > 1 && e.scrollWidth > e.clientWidth + 1;
        })
        .map((e) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40))
    );
    expect(cut).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("the heading outline is one h1, then the rail's and the table's h2s", async ({ page }) => {
  await page.goto('/');
  const outline = await page
    .getByRole('heading')
    .evaluateAll((headings) =>
      headings.map(
        (h) => `${h.tagName.toLowerCase()} ${(h as HTMLElement).innerText.replace(/\s+/g, ' ')}`
      )
    );
  expect(outline).toEqual([
    'h1 Nothing leaves your device.',
    'h2 Nothing is uploaded',
    'h2 Every result is checked',
    'h2 Works with the wifi off',
    'h2 What each tool found in the sample files',
  ]);
});

const HOME_H1 = 'Nothing leaves your device.';
const INK = 'rgb(11, 12, 14)';
const MUTED = 'rgb(77, 82, 91)';

/** Loads the home, selects `mode`, then chooses `file`. */
async function chooseOnHome(
  page: Page,
  file: Parameters<Page['setInputFiles']>[1],
  mode = 'Pick by file type'
): Promise<void> {
  await page.goto('/');
  await page.getByRole('tab', { name: mode }).click();
  await page.getByLabel('Choose a file').setInputFiles(file);
}

/** The header's tool links: on the home all ink and none current, on a tool's page muted but its own. */
async function expectNav(page: Page, current?: string): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Tools' });
  for (const tool of TOOLS) {
    const link = nav.getByRole('link', { name: tool.nav, exact: true });
    if (tool.nav === current) {
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(link).toHaveCSS('color', INK);
      await expect(link).toHaveCSS('font-weight', '700');
    } else {
      await expect(link).not.toHaveAttribute('aria-current');
      await expect(link).toHaveCSS('color', current ? MUTED : INK);
    }
  }
}

interface Dropped {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** Drops `files` on `zone` as one real `drop` event, the way a file dragged from the desktop lands. */
async function dropOn(zone: Locator, files: Dropped[]): Promise<void> {
  const encoded = files.map(({ name, mimeType, buffer }) => ({
    name,
    type: mimeType,
    base64: buffer.toString('base64'),
  }));
  await zone.evaluate((element, files) => {
    const transfer = new DataTransfer();
    for (const { name, type, base64 } of files) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], name, { type }));
    }
    element.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })
    );
  }, encoded);
}

/**
 * Opens the redactor in place, goes Back and reloads `/`. Forward then stays in the same document,
 * which has to fetch the tool's code again.
 */
async function reloadBeforeForward(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
  await expect(page).toHaveURL('/pdf-redact');
  await page.goBack();
  await page.reload();
}

/** Counts the object URLs the page has made and not revoked. Call before the page loads. */
async function trackObjectUrls(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const live = new Set<string>();
    const createObjectURL = URL.createObjectURL.bind(URL);
    const revokeObjectURL = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (object) => {
      const url = createObjectURL(object);
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      live.delete(url);
      revokeObjectURL(url);
    };
    Object.assign(window, { liveObjectUrls: live });
  });
  return () =>
    page.evaluate(() => (window as unknown as { liveObjectUrls: Set<string> }).liveObjectUrls.size);
}

test.describe('a file opened in place', () => {
  test('a PDF in "Pick by file type" opens the redactor in place', async ({ page }) => {
    const tool = toolFor('/pdf-redact');
    await chooseOnHome(page, SECRETS_PDF);
    await expect(page).toHaveURL(tool.href);
    await expect(page).toHaveTitle(tool.title);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toBeFocused();
    await expectNav(page, 'PDF');
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Why it is safe' })).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'How it works' })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /^This file is hiding \d+ things:$/ })
    ).toBeVisible();
    // No crawler drops a file, so the head still describes the home.
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://blakstrip.com/'
    );
  });

  test('a photo in "Remove image metadata" mode opens that tool, with no question', async ({
    page,
  }) => {
    const tool = toolFor('/media-strip');
    await chooseOnHome(page, SAMPLE_PHOTO, tool.name);
    await expect(page).toHaveURL(tool.href);
    await expect(page).toHaveTitle(tool.title);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toBeFocused();
    await expectNav(page, 'Metadata');
    await expect(page.getByRole('button', { name: 'Remove all of it' })).toBeVisible();

    // "Open another" goes back to the tool's own zone, as on its page.
    await page.getByRole('button', { name: 'Open another' }).click();
    await expect(page.getByText('Drop a photo', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(tool.href);
  });

  const NOT_A_PHOTO = 'unsupported file: expected one of jpeg, png, webp';
  const TEXT = { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Dear Jane,\n') };
  const EMPTY = { name: 'blank.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(0) };
  const REFUSALS = [
    {
      mode: 'Pick by file type',
      file: TEXT,
      reason: 'notes.txt is not a PDF or a JPEG, PNG or WebP photo.',
    },
    { mode: 'Redact a PDF', file: SAMPLE_PHOTO, reason: 'sample-photo.jpg is not a PDF.' },
    { mode: 'Redact a PDF', file: TEXT, reason: 'notes.txt is not a PDF.' },
    { mode: 'Remove image metadata', file: TEXT, reason: NOT_A_PHOTO },
    { mode: 'Compress an image', file: SECRETS_PDF, reason: NOT_A_PHOTO },
    { mode: 'Remove image metadata', file: SECRETS_PDF, reason: NOT_A_PHOTO },
    { mode: 'Compress an image', file: TEXT, reason: NOT_A_PHOTO },
    { mode: 'Compress an image', file: EMPTY, reason: 'blank.jpg is empty.' },
  ];

  for (const { mode, file, reason } of REFUSALS) {
    const fileName = typeof file === 'string' ? basename(file) : file.name;
    test(`in "${mode}", refuses ${fileName} with "${reason}" under the zone and stays at /`, async ({
      page,
    }) => {
      await chooseOnHome(page, file, mode);
      const alert = page.getByRole('alert');
      await expect(alert).toHaveText(`Could not open that file: ${reason}`);
      await expect(alert).toHaveCSS('color', 'rgb(185, 28, 28)');
      const zone = await page.getByRole('region', { name: HOME_H1 }).boundingBox();
      const line = await alert.boundingBox();
      expect(line!.y).toBeGreaterThanOrEqual(zone!.y + zone!.height);
      await expect(page.getByRole('tablist', { name: 'Mode' })).toBeVisible();
      await expect(page).toHaveURL('/');
    });
  }

  test('a refusal goes when the mode changes', async ({ page }) => {
    await chooseOnHome(page, SAMPLE_PHOTO, 'Redact a PDF');
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('tab', { name: 'Compress an image' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('a refusal naming a file with no break in its name stays inside a phone screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const name = `${'QuarterlyFiguresForTheBoard'.repeat(4)}.txt`;
    await chooseOnHome(page, { ...TEXT, name });
    await expect(page.getByRole('alert')).toHaveText(
      `Could not open that file: ${name} is not a PDF or a JPEG, PNG or WebP photo.`
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test('Back returns to the idle home in its mode, Forward to the tool without the file, a reload to the tool page', async ({
    page,
  }) => {
    const tool = toolFor('/pdf-redact');
    await page.goto('/');
    const homeTitle = await page.title();
    await page.getByRole('tab', { name: 'Redact a PDF' }).click();
    await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
    await expect(page.getByText('text-secrets.pdf')).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page).toHaveTitle(homeTitle);
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Redact a PDF');
    await expect(page.getByText('Drop a PDF to redact')).toBeVisible();
    await expectNav(page);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toHaveCount(0);
    await expect(page.getByText('text-secrets.pdf')).toHaveCount(0);

    await page.goForward();
    await expect(page).toHaveURL(tool.href);
    await expect(page).toHaveTitle(tool.title);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toBeFocused();
    await expectNav(page, 'PDF');
    await expect(page.getByText('Choose a PDF file')).toBeVisible();
    await expect(page.getByText('text-secrets.pdf')).toHaveCount(0);

    await page.reload();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://blakstrip.com/pdf-redact'
    );
    await expect(page.getByText('Choose a PDF file')).toBeVisible();
    await expectNav(page, 'PDF');
  });

  test('a refusal made before Forward is gone when Back shows the home again', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
    await expect(page).toHaveURL('/pdf-redact');
    await page.goBack();
    await page.getByLabel('Choose a file').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Dear Jane,\n'),
    });
    await expect(page.getByRole('alert')).toContainText('notes.txt');

    await page.goForward();
    await expect(page.getByText('Choose a PDF file')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByText('Could not open that file')).toHaveCount(0);
  });

  test('Back from the skip link leaves the home as it was', async ({ page }) => {
    await page.goto('/');
    const title = await page.title();
    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/#main');
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('tablist', { name: 'Mode' })).toBeVisible();
  });

  test('Back shows the sample run as it ended, without playing it again', async ({ page }) => {
    await page.goto('/');
    await runState(page, true);
    await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
    await expect(page).toHaveURL('/pdf-redact');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    expectFinalState(await runState(page));
  });

  test('Back from a photo tool asks nothing and lets go of the photo: every object URL is revoked', async ({
    page,
  }) => {
    const liveUrls = await trackObjectUrls(page);

    for (const { mode, done } of [
      { mode: 'Remove image metadata', done: 'Download the clean file' },
      { mode: 'Compress an image', done: 'Download the smaller file' },
    ]) {
      await chooseOnHome(page, SAMPLE_PHOTO, mode);
      if (mode === 'Remove image metadata') {
        await page.getByRole('button', { name: 'Remove all of it' }).click();
      }
      await expect(page.getByRole('button', { name: done })).toBeVisible({ timeout: 60_000 });
      expect(await liveUrls(), mode).toBeGreaterThan(0);
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
      await expect(page.getByRole('dialog', { name: 'Leave this PDF?' })).toHaveCount(0);
      expect(await liveUrls(), mode).toBe(0);
    }
  });

  const OPENED = [
    { href: '/pdf-redact', mode: 'Pick by file type', file: SECRETS_PDF, how: 'How it works' },
    {
      href: '/media-strip',
      mode: 'Remove image metadata',
      file: SAMPLE_PHOTO,
      how: 'What this removes',
    },
    {
      href: '/image-compress',
      mode: 'Compress an image',
      file: SAMPLE_PHOTO,
      how: 'How this works',
    },
  ];

  /** The words a tool's page shows around the tool: its h1, the intro beside it, the panels under. */
  async function pageCopy(page: Page, how: string): Promise<Record<string, string>> {
    const h1 = page.getByRole('heading', { level: 1 });
    return {
      h1: await h1.innerText(),
      intro: await h1.locator('xpath=following-sibling::p[1]').innerText(),
      how: await page.getByRole('region', { name: how }).innerText(),
    };
  }

  for (const { href, mode, file, how } of OPENED) {
    test(`after a drop, ${href} in place shows the words of its own page`, async ({ page }) => {
      await page.goto(href);
      const own = await pageCopy(page, how);
      await chooseOnHome(page, file, mode);
      await expect(page).toHaveURL(href);
      expect(await pageCopy(page, how)).toEqual(own);
    });
  }

  test('two files dropped at once open the first', async ({ page }) => {
    await page.goto('/');
    await dropOn(page.getByRole('region', { name: HOME_H1 }), [
      {
        name: basename(SECRETS_PDF),
        mimeType: 'application/pdf',
        buffer: await readFile(SECRETS_PDF),
      },
      {
        name: basename(SAMPLE_PHOTO),
        mimeType: 'image/jpeg',
        buffer: await readFile(SAMPLE_PHOTO),
      },
    ]);
    await expect(page).toHaveURL('/pdf-redact');
    await expect(page.getByText('text-secrets.pdf')).toBeVisible();
  });

  test.describe('with service workers blocked', () => {
    // A service worker answers from its cache, where neither the page nor a route sees a request.
    test.use({ serviceWorkers: 'block' });

    test('the first load fetches no tool code, and a chosen PDF fetches the redactor', async ({
      page,
    }) => {
      const fetched: string[] = [];
      page.on('request', (request) => fetched.push(new URL(request.url()).pathname));
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      const first = [...fetched];

      const toolChunk = /\/(Redactor|MediaStripper|ImageCompressor|\w+Copy)\.[\w-]+\.js$/;
      expect(first.filter((path) => toolChunk.test(path) || path.includes('pdf.worker'))).toEqual(
        []
      );
      // The engines' chunks take the name of whichever module the bundler put first, so look
      // inside: pdf.js names its CSS classes "pdfjs-…", and the photo engine has its refusal.
      for (const path of first.filter((p) => p.endsWith('.js'))) {
        const code = await (await page.request.get(path)).text();
        expect(code, path).not.toContain('pdfjs');
        expect(code, path).not.toContain('expected one of');
      }

      await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
      await expect(page).toHaveURL('/pdf-redact');
      expect(
        fetched.slice(first.length).filter((path) => /\/Redactor\.[\w-]+\.js$/.test(path))
      ).toHaveLength(1);
    });

    test('a file chosen while the tool for an earlier one is loading takes its place', async ({
      page,
      context,
    }) => {
      const release = await holdRequests(context, '**/Redactor.*.js');
      await page.goto('/');
      const redactorChunk = page.waitForRequest(/\/Redactor\.[\w-]+\.js$/);
      await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
      const chunk = (await redactorChunk).url();
      await page.getByLabel('Choose a file').setInputFiles(TEXT);
      const alert = page.getByRole('alert');
      await expect(alert).toHaveText(
        'Could not open that file: notes.txt is not a PDF or a JPEG, PNG or WebP photo.'
      );

      release();
      // Once the page has the redactor's code too, the PDF has had every chance to open.
      await page.evaluate(async (url) => {
        await import(url);
        await new Promise((done) => setTimeout(done, 100));
      }, chunk);
      await expect(page).toHaveURL('/');
      await expect(alert).toBeVisible();
    });

    test("says so when the tool's code cannot load", async ({ page, context }) => {
      await context.route('**/Redactor.*.js', (route) => route.abort());
      await page.goto('/');
      await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
      await expect(page.getByRole('alert')).toContainText('Could not open that file: ');
      await expect(page).toHaveURL('/');
    });

    test('a file replaced before it was decided never shows its refusal', async ({
      page,
      context,
    }) => {
      // A photo mode decides with the photo engine, which loads on the first file.
      const release = await holdRequests(context, '**/media.*.js');
      await page.goto('/');
      await page.getByRole('tab', { name: 'Compress an image' }).click();
      const engine = page.waitForRequest(/\/media\.[\w-]+\.js$/);
      await page.getByLabel('Choose a file').setInputFiles(TEXT);
      await engine;
      await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
      release();
      await expect(page).toHaveURL('/image-compress');
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('Back while the PDF is still opening leaves no pdf.js worker running', async ({
      page,
      context,
    }) => {
      const release = await holdRequests(context, '**/pdf.worker.min.*');
      await page.goto('/');
      const closed = page
        .waitForEvent('worker')
        .then((worker) => new Promise((done) => worker.once('close', done)));
      await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
      await expect(page.getByText('Opening…')).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
      release();
      await closed;
    });

    test('the skip link pressed while the tool loads does not stop it opening', async ({
      page,
      context,
    }) => {
      const release = await holdRequests(context, '**/Redactor.*.js');
      await page.goto('/');
      const chunk = page.waitForRequest(/\/Redactor\.[\w-]+\.js$/);
      await page.getByLabel('Choose a file').setInputFiles(SECRETS_PDF);
      await chunk;
      await page.getByRole('link', { name: 'Skip to content' }).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/#main');
      release();
      await expect(page).toHaveURL('/pdf-redact');
      await expect(page.getByRole('heading', { level: 1, name: 'Redact a PDF' })).toBeFocused();
    });

    /** Opens a PDF in place, goes Back and reloads, so Forward has to fetch the tool's code. */
    test('Forward hides the home until the tool has loaded, so nothing is dropped on it', async ({
      page,
      context,
    }) => {
      await reloadBeforeForward(page);
      const release = await holdRequests(context, '**/Redactor.*.js');
      await page.goForward();
      await expect(page).toHaveURL('/pdf-redact');
      await expect(page.getByLabel('Choose a file')).toBeHidden();
      release();
      await expect(page.getByText('Choose a PDF file')).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    });

    test("Forward loads the tool's own page when its code cannot load", async ({
      page,
      context,
    }) => {
      await reloadBeforeForward(page);
      await context.route('**/Redactor.*.js', (route) => route.abort());
      await page.goForward();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        'href',
        'https://blakstrip.com/pdf-redact'
      );
    });
  });
});

test.describe('Back with boxes not downloaded', () => {
  const LEAVE = 'Leave this PDF?';
  const PLACED = '1 box placed on page 1';

  /** Opens the sample PDF on the home and places one box, which is not downloaded. */
  async function placeBox(page: Page): Promise<RedactorPage> {
    const redactor = new RedactorPage(page);
    await page.goto('/');
    await redactor.uploadTextFixture();
    await expect(page).toHaveURL('/pdf-redact');
    await redactor.drawBoxByKeyboard();
    await expect(page.getByText(PLACED)).toBeVisible();
    return redactor;
  }

  test('asks "Leave this PDF?" with focus on Stay, and the tool stays in view', async ({
    page,
  }) => {
    await placeBox(page);
    await page.goBack();

    const dialog = page.getByRole('dialog', { name: LEAVE });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText(
        'The boxes you placed have not been downloaded. Leaving drops the PDF and the boxes.'
      )
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused();
    await expect(dialog.getByRole('button', { name: 'Leave' })).toBeVisible();
    // Behind the modal dialog, so read as text rather than by role.
    await expect(page.getByText('text-secrets.pdf')).toBeVisible();
    await expect(page.getByText(PLACED)).toBeVisible();
    await expect(page.getByText(HOME_H1)).toBeHidden();
  });

  for (const { how, stay } of [
    {
      how: 'Stay',
      stay: (page: Page) =>
        page.getByRole('dialog', { name: LEAVE }).getByRole('button', { name: 'Stay' }).click(),
    },
    { how: 'Escape', stay: (page: Page) => page.keyboard.press('Escape') },
    { how: 'Forward', stay: (page: Page) => page.goForward() },
  ]) {
    test(`${how} keeps /pdf-redact with the box, without adding a history entry`, async ({
      page,
    }) => {
      const tool = toolFor('/pdf-redact');
      await placeBox(page);
      const entries = await page.evaluate(() => history.length);
      await page.goBack();
      await expect(page.getByRole('dialog', { name: LEAVE })).toBeVisible();

      await stay(page);
      await expect(page.getByRole('dialog', { name: LEAVE })).toHaveCount(0);
      await expect(page).toHaveURL(tool.href);
      await expect(page).toHaveTitle(tool.title);
      await expectNav(page, 'PDF');
      await expect(page.getByText('text-secrets.pdf')).toBeVisible();
      await expect(page.getByText(PLACED)).toBeVisible();
      expect(await page.evaluate(() => history.length)).toBe(entries);

      // The entry put back is the tool's: Back asks again.
      await page.goBack();
      await expect(page.getByRole('dialog', { name: LEAVE })).toBeVisible();
    });
  }

  test('Back to a fragment entry focuses Stay, a second Back keeps asking, and Stay keeps the PDF', async ({
    page,
  }) => {
    const redactor = new RedactorPage(page);
    // The skip link adds a second entry on the home, so a second Back stays in the document.
    await page.goto('/');
    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/#main');
    await redactor.uploadTextFixture();
    await expect(page).toHaveURL('/pdf-redact');
    await redactor.drawBoxByKeyboard();
    await expect(page.getByText(PLACED)).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL('/#main');
    // The fragment entry moves focus to the page after popstate, and Stay still ends up with it.
    await expect(
      page.getByRole('dialog', { name: LEAVE }).getByRole('button', { name: 'Stay' })
    ).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('dialog', { name: LEAVE })).toBeVisible();

    await page.getByRole('dialog', { name: LEAVE }).getByRole('button', { name: 'Stay' }).click();
    await expect(page).toHaveURL('/pdf-redact');
    await expect(page.getByText(PLACED)).toBeVisible();
  });

  test('Leave returns to the idle home and drops the PDF', async ({ page }) => {
    const tool = toolFor('/pdf-redact');
    await page.goto('/');
    const homeTitle = await page.title();
    await placeBox(page);
    await page.goBack();

    await page.getByRole('dialog', { name: LEAVE }).getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByRole('dialog', { name: LEAVE })).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expect(page).toHaveTitle(homeTitle);
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expectNav(page);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toHaveCount(0);
    await expect(page.getByText('text-secrets.pdf')).toHaveCount(0);

    // Forward opens the tool without the file, so it has nothing to ask about.
    await page.goForward();
    await expect(page.getByText('Choose a PDF file')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('dialog', { name: LEAVE })).toHaveCount(0);
  });

  test('after downloading the boxes placed, Back goes home without asking', async ({ page }) => {
    const redactor = await placeBox(page);
    await redactor.export();
    await redactor.downloadFromDialog();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('dialog', { name: LEAVE })).toHaveCount(0);
  });
});

test.describe('the photo question', () => {
  const QUESTION = 'What do you want to do with this photo?';
  const CHOICES = [
    {
      href: '/media-strip',
      line: 'Removes any location, camera or time stored in it. The picture is untouched.',
    },
    {
      href: '/image-compress',
      line: 'Makes the file smaller. What you download carries no metadata either.',
    },
  ] as const;

  test('a photo in "Pick by file type" shows the photo question in the zone, with no history entry', async ({
    page,
  }) => {
    await page.goto('/');
    const entries = await page.evaluate(() => history.length);
    await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);

    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();
    await expect(page).toHaveURL('/');
    expect(await page.evaluate(() => history.length)).toBe(entries);
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Pick by file type');
    await expect(page.getByRole('region', { name: 'Why it is safe' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('heading', { name: HOME_H1 })).toBeHidden();
    await expect(page.getByRole('list', { name: RUN_LIST })).toBeHidden();

    const zone = page.getByRole('region', { name: QUESTION });
    await expect(zone.getByText('sample-photo.jpg', { exact: true })).toBeVisible();
    await expect(zone.getByText('JPEG, 506.6 KB, never uploaded', { exact: true })).toBeVisible();
    // The thumbnail is the photo itself, so it has nothing to say that the name does not.
    const thumbnail = zone.locator('img');
    await expect(thumbnail).toHaveAttribute('alt', '');
    await expect(thumbnail).toHaveAttribute('src', /^blob:/);
    expect(await thumbnail.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);
    for (const { href, line } of CHOICES) {
      const link = zone.getByRole('link', { name: toolFor(href).name });
      await expect(link).toHaveAttribute('href', href);
      await expect(link).toHaveText(`${toolFor(href).name} ${line}`);
    }
  });

  test('the bytes decide, so a PDF named notes.txt opens the redactor and a JPEG named photo.pdf asks', async ({
    page,
  }) => {
    const pdf = await readFile(SECRETS_PDF);
    await chooseOnHome(page, { name: 'notes.txt', mimeType: 'text/plain', buffer: pdf });
    await expect(page).toHaveURL('/pdf-redact');
    await expect(page.getByText('notes.txt')).toBeVisible();

    const jpeg = await readFile(SAMPLE_PHOTO);
    await chooseOnHome(page, { name: 'photo.pdf', mimeType: 'application/pdf', buffer: jpeg });
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();
    await expect(page.getByText('photo.pdf', { exact: true })).toBeVisible();
    await expect(page).toHaveURL('/');
  });

  test('"Compress an image" opens the compressor in place with the photo, and Back goes to the idle home', async ({
    page,
  }) => {
    const tool = toolFor('/image-compress');
    await page.goto('/');
    const entries = await page.evaluate(() => history.length);
    await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
    // In the zone, since the table under it links each tool by the same name.
    await page
      .getByRole('region', { name: QUESTION })
      .getByRole('link', { name: tool.name })
      .click();

    await expect(page).toHaveURL(tool.href);
    await expect(page).toHaveTitle(tool.title);
    await expect(page.getByRole('heading', { level: 1, name: tool.name })).toBeFocused();
    await expectNav(page, 'Compress');
    await expect(page.getByText('sample-photo.jpg', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(entries + 1);

    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
    await expect(page.getByText('Drop a PDF or a photo')).toBeVisible();
  });

  test('a choice opened in a new tab goes to the tool page, without the photo', async ({
    page,
    context,
  }) => {
    const tool = toolFor('/media-strip');
    await chooseOnHome(page, SAMPLE_PHOTO);
    const opened = context.waitForEvent('page');
    await page
      .getByRole('region', { name: QUESTION })
      .getByRole('link', { name: tool.name })
      .click({ modifiers: ['ControlOrMeta'] });
    const tab = await opened;

    await expect(tab).toHaveURL(tool.href);
    await expect(tab.getByText('Choose a photo')).toBeVisible();
    await expect(tab.getByText('sample-photo.jpg')).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible();
  });

  test('"Open another" returns to the idle zone, lets go of the photo and focuses the h1', async ({
    page,
  }) => {
    const liveUrls = await trackObjectUrls(page);
    await chooseOnHome(page, SAMPLE_PHOTO);
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();
    expect(await liveUrls()).toBe(1);

    await page.getByRole('button', { name: 'Open another' }).click();
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
    await expect(page.getByText('Drop a PDF or a photo')).toBeVisible();
    await expect(page).toHaveURL('/');
    expect(await liveUrls()).toBe(0);
    // Hidden while the question asked, the sample run comes back as it ended, not replayed.
    expectFinalState(await runState(page));
  });

  test("another tab drops the photo and shows that mode's idle zone", async ({ page }) => {
    const liveUrls = await trackObjectUrls(page);
    await chooseOnHome(page, SAMPLE_PHOTO);
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();

    await page.getByRole('tab', { name: 'Redact a PDF' }).click();
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
    await expect(page.getByText('Drop a PDF to redact')).toBeVisible();
    expect(await liveUrls()).toBe(0);
  });

  test('an arrow key on the tabs drops the photo and keeps focus on the tab row', async ({
    page,
  }) => {
    await chooseOnHome(page, SAMPLE_PHOTO);
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();

    await page.getByRole('tab', { name: 'Pick by file type' }).focus();
    await page.keyboard.press('ArrowRight');
    // The tabs pattern moves focus with the selection, so the home's h1 does not take it here.
    await expect(page.getByRole('tab', { name: 'Redact a PDF' })).toBeFocused();
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
    await expect(page.getByText('Drop a PDF to redact')).toBeVisible();
    expectFinalState(await runState(page));
  });

  test('a new drop on the question replaces the photo and decides again', async ({ page }) => {
    const liveUrls = await trackObjectUrls(page);
    await chooseOnHome(page, SAMPLE_PHOTO);
    const zone = page.getByRole('region', { name: QUESTION });
    await expect(zone).toBeVisible();

    const photo = await readFile(SAMPLE_PHOTO);
    await dropOn(zone, [{ name: 'beach.jpg', mimeType: 'image/jpeg', buffer: photo }]);
    await expect(zone.getByText('beach.jpg', { exact: true })).toBeVisible();
    await expect(zone.getByText('sample-photo.jpg', { exact: true })).toHaveCount(0);
    expect(await liveUrls()).toBe(1);

    const text = Buffer.from('Dear Jane,\n');
    await dropOn(zone, [{ name: 'notes.txt', mimeType: 'text/plain', buffer: text }]);
    await expect(page.getByRole('alert')).toHaveText(
      'Could not open that file: notes.txt is not a PDF or a JPEG, PNG or WebP photo.'
    );
    await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
    await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
    expect(await liveUrls()).toBe(0);

    await dropOn(page.getByRole('region', { name: HOME_H1 }), [
      { name: 'report.pdf', mimeType: 'application/pdf', buffer: await readFile(SECRETS_PDF) },
    ]);
    await expect(page).toHaveURL('/pdf-redact');
  });

  test.describe('with service workers blocked', () => {
    // A service worker answers from its cache, where no route sees the request.
    test.use({ serviceWorkers: 'block' });

    /** Waits for the photo engine, held until now, and a little longer for what it decides. */
    async function releaseEngine(page: Page, release: () => void): Promise<void> {
      const loaded = page.waitForResponse(/\/media\.[\w-]+\.js$/);
      release();
      await loaded;
      await page.waitForTimeout(500);
    }

    test('a photo still being checked when the mode changes never asks', async ({
      page,
      context,
    }) => {
      const release = await holdRequests(context, '**/media.*.js');
      await page.goto('/');
      const engine = page.waitForRequest(/\/media\.[\w-]+\.js$/);
      await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
      await engine;
      await page.getByRole('tab', { name: 'Compress an image' }).click();
      await releaseEngine(page, release);
      await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
      await expect(page.getByText('Drop a photo to compress')).toBeVisible();
    });

    test('a refusal for a mode the visitor has left never shows', async ({ page, context }) => {
      const release = await holdRequests(context, '**/media.*.js');
      await page.goto('/');
      await page.getByRole('tab', { name: 'Compress an image' }).click();
      const engine = page.waitForRequest(/\/media\.[\w-]+\.js$/);
      await page
        .getByLabel('Choose a file')
        .setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Hi\n') });
      await engine;
      await page.getByRole('tab', { name: 'Pick by file type' }).click();
      await releaseEngine(page, release);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('"Open another" after a choice failed to load clears its refusal', async ({
      page,
      context,
    }) => {
      await context.route('**/ImageCompressor.*.js', (route) => route.abort());
      await chooseOnHome(page, SAMPLE_PHOTO);
      const zone = page.getByRole('region', { name: QUESTION });
      await zone.getByRole('link', { name: 'Compress an image' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      // The question stays, so the other choice can still be made.
      await expect(zone).toBeVisible();

      await page.getByRole('button', { name: 'Open another' }).click();
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('Back right after Forward from the question shows the idle home', async ({
      page,
      context,
    }) => {
      await reloadBeforeForward(page);
      await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
      await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toBeFocused();

      const release = await holdRequests(context, '**/Redactor.*.js');
      await page.goForward();
      await expect(page).toHaveURL('/pdf-redact');
      await page.goBack();
      await expect(page).toHaveURL('/');
      await expect(page.getByRole('heading', { level: 1, name: HOME_H1 })).toBeFocused();
      await expect(page.getByRole('heading', { level: 1, name: QUESTION })).toHaveCount(0);
      release();
    });
  });
});
