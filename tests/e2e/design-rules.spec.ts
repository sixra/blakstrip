/**
 * The site's design rules, checked on the rendered pages.
 *
 * Each page state is measured at rest, then with one control of each kind hovered and then
 * focused from the keyboard, since hover and focus are where colours change. Four rules:
 *   - every painted colour is a `--color-*` value from global.css;
 *   - text on a redact background is redact, so a bar never carries readable text;
 *   - a mark or a bar has no radius, no box-shadow and no padding, so it sits exactly on its letters;
 *   - a control is at least 44px tall, and a main action at least 48.
 * Reduced motion is emulated so a colour is never read halfway through a transition. The tests
 * at the end break a page once per rule and expect the break reported, so a rule that has
 * quietly stopped measuring anything fails there.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { SAMPLE_PHOTO } from '../support/fixtures';
import { RedactorPage } from './pages/RedactorPage';

const css = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');
const rgbOf = (hex: string): string =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
const TOKENS = new Map(
  [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/gi)].map(([, name, hex]) => [
    name,
    rgbOf(hex),
  ])
);

// The one main action of each screen, by its words.
const MAIN_ACTIONS = [
  'Choose a file',
  'Choose a photo',
  'Remove all of it',
  'Clean it anyway',
  'Download the clean file',
  'Choose a picture',
  'Download the smaller file',
  'Choose a PDF file',
  'Verify before download',
  'Download redacted PDF',
];

// One control of each kind is hovered and focused per state; a kind the state does not show
// is skipped.
const CONTROL_KINDS = [
  'main .btn-main',
  'main .btn-secondary',
  'header .btn-secondary',
  '.nav-link',
  'header a[href="/"]',
  'main p a',
  'footer a',
  'main [aria-pressed="false"]',
  'main [aria-pressed="true"]',
  'main summary',
  'main select',
  'main input[type="range"]',
  'main .field',
  'main button.bg-sun',
  'nav[aria-label="Pages"] button:not([aria-current])',
  'main [aria-label="Remove redaction"]',
  'dialog .btn-main',
  'dialog .btn-secondary',
  'main [role="tab"][aria-selected="true"]',
  'main [role="tab"][aria-selected="false"]',
];

interface Breaches {
  palette: string[];
  textOnBar: string[];
  marksAndBars: string[];
  controlSize: string[];
}

interface Rules {
  palette: string[];
  mark: string;
  redact: string;
  mainActions: string[];
}

// Runs in the page, so it carries everything it uses.
function measure({ palette, mark, redact, mainActions }: Rules): Breaches {
  const out: Breaches = { palette: [], textOnBar: [], marksAndBars: [], controlSize: [] };
  const tokens = new Set(palette);

  const hidden = (el: Element): boolean => {
    let result = false;
    let opacity = 1;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden') {
        result = true;
        break;
      }
      opacity *= parseFloat(s.opacity);
    }
    // A screen-reader-only element is a 1px box: there, but never seen.
    const r = el.getBoundingClientRect();
    if (opacity < 0.05 || (r.width <= 1 && r.height <= 1)) result = true;
    return result;
  };
  const label = (el: Element): string => {
    const text = (el.getAttribute('aria-label') ?? el.textContent ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    const cls =
      typeof el.className === 'string' && el.className ? `.${el.className.split(' ')[0]}` : '';
    return `${el.tagName.toLowerCase()}${cls} "${text.slice(0, 32)}"`;
  };
  const ownText = (el: Element): boolean =>
    [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
  // Computed colours come back as rgb() or rgba(); anything else (oklab from color-mix, say)
  // returns undefined and so counts as off the palette.
  const parse = (c: string): { rgb: string; alpha: number } | undefined => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c);
    if (!m) return undefined;
    const [r, g, b, a = 1] = m[1]
      .split(/[\s,/]+/)
      .filter(Boolean)
      .map(Number);
    return { rgb: `${r}, ${g}, ${b}`, alpha: a };
  };
  const solid = (c: string, rgb: string): boolean => {
    const p = parse(c);
    return !!p && p.alpha >= 0.99 && p.rgb === rgb;
  };
  const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const;
  const CORNERS = ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'] as const;

  const elements = [...document.querySelectorAll('*')].filter((e) => !hidden(e));

  for (const e of elements) {
    const s = getComputedStyle(e);
    const paints: [string, string][] = [['background', s.backgroundColor]];
    if (ownText(e)) paints.push(['text', s.color]);
    for (const side of SIDES) {
      if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') {
        paints.push([`border-${side.toLowerCase()}`, s[`border${side}Color`]]);
      }
    }
    if (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) {
      paints.push(['outline', s.outlineColor]);
    }
    for (const c of s.boxShadow.match(/rgba?\([^)]+\)/g) ?? []) paints.push(['box-shadow', c]);
    if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') {
      for (const p of [s.fill, s.stroke]) if (p.startsWith('rgb')) paints.push(['svg paint', p]);
    }
    for (const [what, c] of paints) {
      const p = parse(c);
      if (p && (p.alpha === 0 || (p.alpha >= 0.99 && tokens.has(p.rgb)))) continue;
      out.palette.push(`${label(e)}: ${what} ${c} is not in the palette`);
    }

    if (solid(s.backgroundColor, mark) || solid(s.backgroundColor, redact)) {
      const kind = solid(s.backgroundColor, mark) ? 'mark' : 'bar';
      const radius = CORNERS.some((corner) => parseFloat(s[`border${corner}Radius`]) > 0);
      const padded = SIDES.some((side) => parseFloat(s[`padding${side}`]) > 0);
      if (radius) out.marksAndBars.push(`${kind} ${label(e)}: radius ${s.borderRadius}`);
      if (s.boxShadow !== 'none')
        out.marksAndBars.push(`${kind} ${label(e)}: box-shadow ${s.boxShadow}`);
      if (padded) out.marksAndBars.push(`${kind} ${label(e)}: padding ${s.padding}`);
    }

    if (ownText(e)) {
      for (let a: Element | null = e; a; a = a.parentElement) {
        const bg = parse(getComputedStyle(a).backgroundColor);
        if (!bg || bg.alpha < 0.99) continue;
        if (bg.rgb === redact && !solid(s.color, redact)) {
          out.textOnBar.push(`${label(e)}: ${s.color} on redact`);
        }
        break;
      }
    }
  }

  // An SVG paints its shapes in document order and has no backgrounds, so a bar there is a
  // redact shape, and anything painted over it must be redact too (the wordmark's "strip").
  const overlaps = (a: DOMRect, b: DOMRect): boolean =>
    Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
    Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
  for (const svg of elements.filter((e) => e.tagName.toLowerCase() === 'svg')) {
    // Only shapes paint: a group's fill is black by default and only passed down.
    const shapes = elements.filter(
      (e) => svg.contains(e) && e.matches('path, rect, circle, ellipse, polygon, polyline, use')
    );
    const bars = shapes.filter((e) => solid(getComputedStyle(e).fill, redact));
    for (const bar of bars) {
      for (const e of shapes.slice(shapes.indexOf(bar) + 1)) {
        const fill = getComputedStyle(e).fill;
        const p = parse(fill);
        if (!p || p.alpha === 0 || p.rgb === redact) continue;
        if (overlaps(bar.getBoundingClientRect(), e.getBoundingClientRect())) {
          out.textOnBar.push(`${label(e)}: svg paint ${fill} over redact`);
        }
      }
    }
  }

  // A link inside a sentence is sized by its line; every other link is a control.
  const inRunningText = (a: Element): boolean => !!a.parentElement && ownText(a.parentElement);
  const controls = elements.filter(
    (e) =>
      e.matches(
        'button, select, textarea, summary, [role=tab], input:not([type=hidden]), label:has(input)'
      ) ||
      (e.matches('a[href]') && !inRunningText(e))
  );
  for (const c of controls) {
    const height = c.getBoundingClientRect().height;
    const words = (c.textContent ?? '').trim().replace(/\s+/g, ' ');
    const least = mainActions.includes(words) ? 48 : 44;
    if (height < least - 0.5) {
      out.controlSize.push(`${label(c)} is ${height.toFixed(1)}px tall, under ${least}`);
    }
  }
  return out;
}

const RULES: Rules = {
  palette: [...TOKENS.values()],
  mark: TOKENS.get('mark')!,
  redact: TOKENS.get('redact')!,
  mainActions: MAIN_ACTIONS,
};

async function measured(page: Page): Promise<Breaches> {
  // Reduced motion still runs every change as a 0.01ms transition (global.css), so a colour
  // read in the frame it changed is the old one. Two frames later it has landed.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
  return page.evaluate(measure, RULES);
}

/** Every breach at rest, then with each kind of control hovered and keyboard-focused. */
async function breaches(page: Page): Promise<string[]> {
  const found: string[] = [];
  const record = (when: string, b: Breaches): void => {
    for (const [rule, list] of Object.entries(b)) {
      for (const item of list) found.push(`${when}, ${rule}: ${item}`);
    }
  };

  await page.mouse.move(0, 0);
  record('at rest', await measured(page));

  for (const kind of CONTROL_KINDS) {
    const control = page.locator(kind).visible().first();
    if ((await control.count()) === 0) continue;
    // Behind a modal dialog the page takes no pointer and no focus.
    const behindModal = await control.evaluate(
      (e) => !!document.querySelector('dialog:modal') && !e.closest('dialog')
    );
    if (behindModal) continue;

    // Remove redaction takes the pointer only once its redaction is hovered, so it is only
    // focused here.
    const takesPointer = await control.evaluate(
      (e) => getComputedStyle(e).pointerEvents !== 'none'
    );
    if (takesPointer) {
      await control.hover();
      record(`hovering ${kind}`, await measured(page));
      await page.mouse.move(0, 0);
    }

    // A label that wraps a file input takes focus through its input. Shift+Tab then Tab
    // lands on it from the keyboard, which is what :focus-visible answers to.
    const isLabel = await control.evaluate((e) => e.tagName === 'LABEL');
    const focusable = isLabel ? control.locator('input') : control;
    // A tab that is not selected is out of the tab order, so it is only hovered.
    if (kind.endsWith('[aria-selected="false"]')) continue;
    await focusable.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(focusable).toBeFocused();
    record(`focusing ${kind}`, await measured(page));
  }
  return [...new Set(found)];
}

const homeIdle = async (page: Page): Promise<void> => {
  await page.goto('/');
  await expect(page.getByText('Choose a file')).toBeVisible();
};

// The home's loaded state is the photo question, asked about the sample photo.
const homeQuestion = async (page: Page): Promise<void> => {
  await homeIdle(page);
  await page.getByLabel('Choose a file').setInputFiles(SAMPLE_PHOTO);
  await expect(
    page.getByRole('heading', { name: 'What do you want to do with this photo?' })
  ).toBeFocused();
};

const stripIdle = async (page: Page): Promise<void> => {
  await page.goto('/media-strip');
  await expect(page.getByText('Choose a photo')).toBeVisible();
};

const stripLoaded = async (page: Page): Promise<void> => {
  await stripIdle(page);
  await page.getByLabel('Choose a photo').setInputFiles(SAMPLE_PHOTO);
  await expect(page.getByRole('button', { name: 'Remove all of it' })).toBeVisible();
};

const stripRemoved = async (page: Page): Promise<void> => {
  await stripLoaded(page);
  await page.getByRole('button', { name: 'Remove all of it' }).click();
  await expect(page.getByRole('button', { name: 'Download the clean file' })).toBeVisible();
};

const compressIdle = async (page: Page): Promise<void> => {
  await page.goto('/image-compress');
  await expect(page.getByText('Choose a picture')).toBeVisible();
};

const compressDone = async (page: Page): Promise<void> => {
  await compressIdle(page);
  await page.getByLabel('Choose a picture').setInputFiles(SAMPLE_PHOTO);
  await expect(page.getByRole('button', { name: 'Download the smaller file' })).toBeVisible({
    timeout: 60_000,
  });
  // Opened so the fields inside Settings are measured too.
  await page.getByText('Settings').click();
  await expect(page.getByLabel('Save as')).toBeVisible();
};

const redactIdle = async (page: Page): Promise<void> => {
  await page.goto('/pdf-redact');
  await expect(page.getByText('Choose a PDF file')).toBeVisible();
};

const redactPlaced = async (page: Page): Promise<RedactorPage> => {
  const redactor = new RedactorPage(page);
  await redactIdle(page);
  await redactor.uploadTextFixture();
  await redactor.redactAllMatching('123-45-6789');
  await expect(page.getByText('1 box placed on page 1')).toBeVisible();
  return redactor;
};

// A redaction, one being drawn from the keyboard and the matches of a search not applied yet:
// everything that can sit on the page at once. The one being drawn comes before the search,
// whose match count would take its place in the live region.
const redactMarked = async (page: Page): Promise<void> => {
  const redactor = await redactPlaced(page);
  await redactor.overlay.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^Redaction box at/)).toBeAttached();
  await redactor.search('Jane Author');
  await expect(page.getByRole('button', { name: 'Redact all 3' })).toBeVisible();
};

const redactVerifying = async (page: Page): Promise<void> => {
  const redactor = await redactPlaced(page);
  await redactor.export();
  await expect(page.getByRole('dialog')).toBeVisible();
};

const STATES: [string, (page: Page) => Promise<void>][] = [
  ['/ idle', homeIdle],
  ['/ asking the photo question about the sample photo', homeQuestion],
  ['/media-strip idle', stripIdle],
  ['/media-strip with the sample photo', stripLoaded],
  ['/media-strip after "Remove all of it"', stripRemoved],
  ['/image-compress idle', compressIdle],
  ['/image-compress with the sample photo compressed', compressDone],
  ['/pdf-redact idle', redactIdle],
  ['/pdf-redact with a redaction, one being drawn and matches', redactMarked],
  ['/pdf-redact with the verify dialog open', redactVerifying],
];

for (const width of [1440, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });

    for (const [name, open] of STATES) {
      test(`${name} keeps the design rules`, async ({ page }) => {
        await open(page);
        expect(await breaches(page)).toEqual([]);
      });
    }
  });
}

test.describe('each rule reports a break', () => {
  test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

  // What a break adds to the report, so a page that already breaks a rule still proves the
  // rule can see this break.
  const added = async (
    page: Page,
    rule: keyof Breaches,
    breakPage: () => Promise<void>
  ): Promise<string[]> => {
    const before = (await measured(page))[rule];
    await breakPage();
    return (await measured(page))[rule].filter((item) => !before.includes(item));
  };

  test('a #123456 fill is off the palette', async ({ page }) => {
    await stripLoaded(page);
    const report = await added(page, 'palette', () =>
      page.locator('main h1').evaluate((e: HTMLElement) => {
        e.style.backgroundColor = '#123456';
      })
    );
    expect(report).toEqual([expect.stringContaining('background rgb(18, 52, 86)')]);
  });

  test('white text on a bar is readable text on redact', async ({ page }) => {
    await stripRemoved(page);
    const report = await added(page, 'textOnBar', () =>
      page.evaluate((redact) => {
        // A bar that keeps the rule now: black on black, with words under it.
        const bar = [...document.querySelectorAll<HTMLElement>('main *')].find((e) => {
          const s = getComputedStyle(e);
          return (
            s.backgroundColor === `rgb(${redact})` &&
            s.color === `rgb(${redact})` &&
            e.textContent?.trim()
          );
        });
        if (!bar) throw new Error('no bar on the page');
        bar.style.color = '#ffffff';
      }, RULES.redact)
    );
    expect(report).toEqual([expect.stringContaining('rgb(255, 255, 255) on redact')]);
  });

  test('white letters on the wordmark bar are readable text on redact', async ({ page }) => {
    await homeIdle(page);
    await page.locator('header a[href="/"]').hover();
    const report = await added(page, 'textOnBar', () =>
      page.locator('header use[href$="#strip"]').evaluate((e: SVGElement) => {
        e.style.fill = '#ffffff';
      })
    );
    expect(report).toEqual([expect.stringContaining('rgb(255, 255, 255) over redact')]);
  });

  test('a mark with a 4px radius is not square', async ({ page }) => {
    await stripLoaded(page);
    const report = await added(page, 'marksAndBars', () =>
      page.evaluate((mark) => {
        const found = [...document.querySelectorAll<HTMLElement>('main *')].find(
          (e) => getComputedStyle(e).backgroundColor === `rgb(${mark})`
        );
        if (!found) throw new Error('no mark on the page');
        found.style.borderRadius = '4px';
      }, RULES.mark)
    );
    expect(report).toEqual([expect.stringMatching(/^mark .*: radius 4px$/)]);
  });

  test('a 40px button is under 44', async ({ page }) => {
    await stripLoaded(page);
    const report = await added(page, 'controlSize', () =>
      page.getByRole('button', { name: 'Open another' }).evaluate((e: HTMLElement) => {
        e.style.minHeight = '40px';
        e.style.height = '40px';
        e.style.paddingBlock = '0';
      })
    );
    expect(report).toEqual([expect.stringContaining('"Open another" is 40.0px tall, under 44')]);
  });

  test('a 46px main action is under 48', async ({ page }) => {
    await stripLoaded(page);
    const report = await added(page, 'controlSize', () =>
      page.getByRole('button', { name: 'Remove all of it' }).evaluate((e: HTMLElement) => {
        e.style.minHeight = '46px';
        e.style.height = '46px';
        e.style.paddingBlock = '0';
      })
    );
    expect(report).toEqual([
      expect.stringContaining('"Remove all of it" is 46.0px tall, under 48'),
    ]);
  });
});
