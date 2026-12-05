/**
 * Head metadata, asserted against the built HTML.
 *
 * This existed as a gap: the a11y suite scans every route and the no-egress suite
 * watches the network, but nothing looked at `<head>`. So when the site grew a
 * second tool, the social card kept describing it as a PDF redactor on every page
 * and every test stayed green.
 *
 * Fetched rather than rendered: these are static tags, so a browser adds nothing.
 */
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { TOOLS } from '../../src/config/tools';

const attr = (html: string, selector: string): string | undefined =>
  html.match(new RegExp(`<meta[^>]*${selector}[^>]*content="([^"]*)"`))?.[1];

const ROUTES = ['/', ...TOOLS.map((tool) => tool.href)];

/** Only the fields these tests assert on; `JSON.parse` is otherwise `any`. */
interface JsonLd {
  '@type'?: string;
  '@id'?: string;
  isPartOf?: { '@id'?: string };
  hasPart?: { '@id'?: string }[];
}

const jsonLd = (html: string): JsonLd =>
  JSON.parse(
    html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? '{}'
  ) as JsonLd;

for (const route of ROUTES) {
  test(`${route} describes itself without naming the wrong tool`, async ({ request }) => {
    const html = await (await request.get(route)).text();

    // The regression this file exists for. "PDF redactor" is true of one page and
    // was being asserted on all three, in the alt text of the shared social card.
    const imageAlt = attr(html, 'property="og:image:alt"');
    expect(imageAlt).toBeTruthy();
    if (route !== '/pdf-redact') {
      expect(imageAlt?.toLowerCase()).not.toContain('pdf');
    }
    expect(attr(html, 'name="twitter:image:alt"')).toBe(imageAlt);

    // Every page states its own description; none may fall back to the default.
    const description = attr(html, 'name="description"');
    expect(description).toBeTruthy();
    expect(attr(html, 'property="og:description"')).toBe(description);
    expect(attr(html, 'name="twitter:description"')).toBe(description);

    // `build.format: 'file'` serves /foo.html at /foo, so the canonical must carry
    // neither the suffix nor a trailing slash, or every page has two addresses.
    const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    expect(canonical).toBe(`https://blakstrip.com${route === '/' ? '/' : route}`);
    expect(canonical).not.toMatch(/\.html$/);
  });
}

test('each tool page declares its own application entity, not a shared one', async ({
  request,
}) => {
  // All three pages used to share `@id: /#app`, which asserted that the photo tool
  // and the PDF redactor were the same program.
  //
  // Uniqueness is checked against the registry rather than the rendered pages: a
  // duplicated `entityId` is a typo in one file, and pairing it with the per-page
  // assertion below covers the same ground without needing a fetch to notice.
  expect(new Set(TOOLS.map((tool) => tool.entityId)).size).toBe(TOOLS.length);

  for (const tool of TOOLS) {
    const schema = jsonLd(await (await request.get(tool.href)).text());
    expect(schema['@type']).toBe('WebApplication');
    expect(schema['@id']).toBe(tool.entityId);
    expect(schema.isPartOf?.['@id']).toBe('https://blakstrip.com/#website');
  }
});

test('the home declares the website and lists every tool as a part', async ({ request }) => {
  const schema = jsonLd(await (await request.get('/')).text());

  expect(schema['@type']).toBe('WebSite');
  // Built from the registry, so a tool added without a home entry fails here.
  expect(schema.hasPart?.map((part) => part['@id'])).toEqual(TOOLS.map((tool) => tool.entityId));
});

test('the theme colour on every page and in the manifest is the ground, #e8e9ec', async ({
  request,
}) => {
  for (const route of ROUTES) {
    expect(attr(await (await request.get(route)).text(), 'name="theme-color"')).toBe('#e8e9ec');
  }

  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    theme_color?: string;
    background_color?: string;
  };
  expect(manifest.theme_color).toBe('#e8e9ec');
  expect(manifest.background_color).toBe('#e8e9ec');
});

/** Each `<link>` in the page, as its attributes. */
const links = (html: string): Record<string, string>[] =>
  [...html.matchAll(/<link\s([^>]*)>/g)].map(([, attrs]) =>
    Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]))
  );

test('every page links the SVG icon beside its ICO, PNG and touch icons', async ({ request }) => {
  for (const route of ROUTES) {
    // Google Search lists no SVG among its favicon formats, so the ICO and PNGs stay.
    expect(links(await (await request.get(route)).text())).toEqual(
      expect.arrayContaining([
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32x32.png' },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16x16.png' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ])
    );
  }
});

test('every icon the head links is served at its size', async ({ request }) => {
  const icons = links(await (await request.get('/')).text()).filter((link) =>
    ['icon', 'apple-touch-icon'].includes(link.rel ?? '')
  );
  expect(icons).toHaveLength(5);

  for (const { href, sizes, type } of icons) {
    const response = await request.get(href);
    expect(response.status(), href).toBe(200);
    const body = await response.body();

    if (href.endsWith('.svg')) {
      expect(response.headers()['content-type']).toContain(type);
      expect(body.toString(), href).toMatch(/viewBox="0 0 (\d+) \1"/);
    } else if (href.endsWith('.ico')) {
      // The ICO's directory names the PNGs it holds, each of which has to decode at its size.
      expect(body.readUInt16LE(2), 'an icon resource').toBe(1);
      const held: string[] = [];
      for (let i = 0; i < body.readUInt16LE(4); i++) {
        const entry = 6 + i * 16;
        const size = body.readUInt32LE(entry + 8);
        const png = body.subarray(body.readUInt32LE(entry + 12)).subarray(0, size);
        const { format, width, height } = await sharp(png).metadata();
        expect(format).toBe('png');
        expect([width, height]).toEqual([body[entry] || 256, body[entry + 1] || 256]);
        held.push(`${width}x${height}`);
      }
      expect(held).toEqual(['16x16', '32x32']);
    } else {
      // The head gives the touch icon no size. 180 is the size Apple asks for.
      const meta = await sharp(body).metadata();
      expect(`${meta.width}x${meta.height}`, href).toBe(sizes ?? '180x180');
    }
  }
});

// iOS rounds the touch icon itself and paints a transparent corner black.
test('the touch icon is opaque', async ({ request }) => {
  const body = await (await request.get('/apple-touch-icon.png')).body();
  expect((await sharp(body).stats()).isOpaque).toBe(true);
});

test('an unknown address answers 404 with a page search engines skip', async ({ request }) => {
  const response = await request.get('/no-such-page');
  expect(response.status()).toBe(404);
  const html = await response.text();
  expect(html).toContain('This page does not exist');
  expect(attr(html, 'name="robots"')).toBe('noindex');
});
