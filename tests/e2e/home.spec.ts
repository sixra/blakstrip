/**
 * The home before a file: the mode tabs on the drop zone, the sample run inside it, and the table
 * of what each tool found in the sample files.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { TOOLS } from '../../src/config/tools';
import { formatBytes, percentSaved, PRESETS } from '../../src/lib/media/compress';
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
