import { expect, test, type APIRequestContext } from '@playwright/test';
import sharp from 'sharp';
import { PALETTE } from '../support/palette';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

const manifestIcons = async (request: APIRequestContext): Promise<ManifestIcon[]> =>
  ((await (await request.get('/manifest.webmanifest')).json()) as { icons: ManifestIcon[] }).icons;

// A launcher crops a maskable icon to its own shape. A cropped plain icon loses its rounded
// corners and the edge of the "b", so the maskable one is its own file.
test('the manifest lists two plain icons and a separate maskable one', async ({ request }) => {
  const icons = await manifestIcons(request);
  const any = icons.filter((icon) => (icon.purpose ?? 'any') === 'any');
  const maskable = icons.filter((icon) => icon.purpose === 'maskable');

  expect(any.map((icon) => icon.sizes)).toEqual(['192x192', '512x512']);
  expect(maskable.map((icon) => icon.sizes)).toEqual(['512x512']);
  expect(any.map((icon) => icon.src)).not.toContain(maskable[0].src);

  for (const { src, sizes, type } of icons) {
    const response = await request.get(src);
    expect(response.status(), src).toBe(200);
    const meta = await sharp(await response.body()).metadata();
    expect(`image/${meta.format}`, src).toBe(type);
    expect(`${meta.width}x${meta.height}`, src).toBe(sizes);
  }
});

test('the maskable icon is Sunflower to its edges, with the "b" inside the safe zone', async ({
  request,
}) => {
  const [r, g, b] = PALETTE.get('sun')!;

  const maskable = (await manifestIcons(request)).find((icon) => icon.purpose === 'maskable')!;
  const { data, info } = await sharp(await (await request.get(maskable.src)).body())
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // The safe zone is the circle of radius 40% of the icon at its centre (W3C Manifest, purpose
  // "maskable"). Outside it, every pixel is opaque Sunflower. Inside it, the "b" is drawn.
  const centre = info.width / 2;
  let outsideOff = 0;
  let inside = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4;
      const isSun = data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255;
      if (Math.hypot(x + 0.5 - centre, y + 0.5 - centre) > 0.4 * info.width) {
        if (!isSun) outsideOff++;
      } else if (!isSun) inside++;
    }
  }
  expect(outsideOff, 'pixels outside the safe zone that are not Sunflower').toBe(0);
  expect(inside, 'the "b" inside the safe zone').toBeGreaterThan(0);
});

// The offline promise is load-bearing marketing ("turn off your wifi and it still
// works"), and it hinges on one glob extension. pdf.js ships its worker as .mjs, so
// a globPatterns list without `mjs` produces a PWA that installs and renders but
// cannot open a PDF. That failure is invisible until someone actually goes offline,
// hence this assertion against the generated manifest.
test('the service worker precaches the pdf.js worker', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text();
  expect(sw).toContain('pdf.worker');
});

// Offline, a font missing from the precache leaves every page in the fallback face.
test('the service worker precaches every font file the home uses', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const fonts = [...new Set(html.match(/\/_astro\/fonts\/[\w-]+\.woff2/g))];
  expect(fonts, 'the home should use four font files').toHaveLength(4);

  const sw = await (await request.get('/sw.js')).text();
  // The worker is minified, so the quotes may be any kind, the same on both ends.
  for (const font of fonts) {
    expect(sw).toMatch(new RegExp(`url:([\`'"])${font.slice(1).replaceAll('.', '\\.')}\\1`));
  }
});

// How an update reaches someone who already has the site installed. This is the
// path that shipped broken: the worker waited to be told to activate while the
// registration expected it to activate on its own, so it sat in `waiting` behind
// the old worker indefinitely and no existing user ever received an update.
//
// The site now uses prompt mode deliberately, because nothing here is persisted
// and an unannounced reload discards the document someone is redacting. The two
// halves have to agree: the worker waits, and the page decides when to tell it.
//
// Note what this cannot check. A broken autoUpdate build and a correct prompt
// build produce nearly identical bundles, both containing SKIP_WAITING and
// messageSkipWaiting. What separates them is whether the page supplies a handler
// that actually applies the update, so that is what is asserted.
test('the worker waits to be told, and the page is able to tell it', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text();

  // Waiting is correct here: it keeps the old build whole and consistent until the
  // visitor accepts, which also avoids serving new chunks to a page running old
  // code. A top-level self.skipWaiting() would mean the other mode, so the only
  // call must be the one inside the SKIP_WAITING message handler.
  expect(sw).toContain('SKIP_WAITING');
  expect(sw.match(/skipWaiting\(\)/g)).toHaveLength(1);
  expect(sw).toMatch(/SKIP_WAITING[\s\S]{0,40}skipWaiting\(\)/);

  const html = await (await request.get('/')).text();
  const src = html.match(/src="(\/_astro\/Base\.astro[^"]*\.js)"/)?.[1];
  expect(src, 'the registration script should be a hashed module').toBeTruthy();
  const client = await (await request.get(src!)).text();

  // The page's own update handler. Its absence is what made the old pairing inert.
  expect(client).toContain('messageSkipWaiting');
  expect(client).toContain('A new version of blakstrip is ready');
});

// Still evicts the previous version's precache once activation does happen.
// The minified worker renames Workbox's cleanup function, so this checks what
// it does: a precache an older Workbox left under another name is gone once
// the worker has activated.
test('activating the worker deletes an outdated precache', async ({ page }) => {
  // robots.txt loads no registration script, so the stale cache exists first.
  await page.goto('/robots.txt');
  const stale = await page.evaluate(async () => {
    const name = `workbox-precache-v1-${location.origin}/`;
    await caches.open(name);
    return name;
  });
  await page.goto('/');
  await page.evaluate(async () => {
    const worker = (await navigator.serviceWorker.ready).active!;
    if (worker.state === 'activated') return;
    await new Promise<void>((resolve) => {
      worker.addEventListener('statechange', () => {
        if (worker.state === 'activated') resolve();
      });
    });
  });
  expect(await page.evaluate(() => caches.keys())).not.toContain(stale);
});

test('the precached HTML is revisioned so a new build replaces it', async ({ request }) => {
  const sw = await (await request.get('/sw.js')).text();

  // Hashed assets carry `revision: null` because the filename is the revision.
  // The HTML routes are not hashed, so they need a content revision or workbox
  // would serve the first version it ever cached, forever.
  // The worker is minified, so the quotes may be any kind, the same on both ends.
  for (const route of ['/', 'pdf-redact', 'media-strip', 'image-compress']) {
    expect(sw).toMatch(new RegExp(`url:([\`'"])${route}\\1,revision:([\`'"])[0-9a-f]{32}\\2`));
  }
});

test('the page and the tools share one record of unsaved work', async ({ request }) => {
  // The prompt behaviour rests entirely on the registration script and the island
  // seeing the *same* module instance of the unsaved-work registry. If the bundler
  // ever inlines it into each chunk instead of sharing one, hasUnsavedWork() in
  // the registration script always answers false, and the app silently goes back
  // to reloading without asking, discarding whatever was open.
  //
  // Nothing else would catch that. It is invisible in review, invisible in types,
  // and only reproducible with two builds and a file open.
  const html = await (await request.get('/media-strip')).text();
  const base = html.match(/src="(\/_astro\/Base\.astro[^"]*\.js)"/)?.[1];
  const island = html.match(/component-url="(\/_astro\/MediaStripper[^"]*\.js)"/)?.[1];
  expect(base, 'registration script').toBeTruthy();
  expect(island, 'media island').toBeTruthy();

  const registryChunk = async (url: string): Promise<string | undefined> =>
    (await (await request.get(url)).text()).match(/unsaved\.[A-Za-z0-9_-]+\.js/)?.[0];

  const fromPage = await registryChunk(base!);
  // Absent means it was inlined rather than shared, which is the broken case.
  expect(fromPage, 'the registry should be its own shared chunk').toBeTruthy();
  expect(await registryChunk(island!)).toBe(fromPage);
});
