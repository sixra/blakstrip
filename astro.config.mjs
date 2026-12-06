// @ts-check
import process from 'node:process';
import { defineConfig, fontProviders } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { AstroPWAIntegration } from '@vite-pwa/astro';
import inlineBytes from './vite-plugin-inline-bytes.mjs';

// In production the CSP locks network egress to nothing; the dev branch below
// keeps a websocket open for Vite's HMR in case the policy is emitted there.
const isDev = process.argv.includes('dev');

// Google Fonts' latin-ext range, set on the latin-ext faces only to keep each page's head short.
// For these code points the browser tries those faces first, then the latin face for ı, Œ and œ.
/** @type {[string, ...string[]]} */
const latinExtRange = [
  'U+0100-02BA',
  'U+02BD-02C5',
  'U+02C7-02CC',
  'U+02CE-02D7',
  'U+02DD-02FF',
  'U+0304',
  'U+0308',
  'U+0329',
  'U+1D00-1DBF',
  'U+1E00-1E9F',
  'U+1EF2-1EFF',
  'U+2020',
  'U+20A0-20AB',
  'U+20AD-20C4',
  'U+2113',
  'U+2C60-2C7F',
  'U+A720-A7FF',
];

// https://astro.build/config
export default defineConfig({
  site: 'https://blakstrip.com',
  trailingSlash: 'never',
  build: { format: 'file', inlineStylesheets: 'always' },
  // No prefetch, and the reason is the product rather than the policy. Prefetching
  // would put page requests in the network panel this site invites people to open
  // and watch stay empty; a faster second navigation is not worth undermining the
  // one claim everything else rests on. (Astro prefetches with
  // `<link rel="prefetch">` where the browser supports it and only falls back to
  // `fetch()` in Safari, so `connect-src 'none'` would block it there and not
  // elsewhere. Either way it is requests we do not want.)
  // No markdown yet, and Shiki's inline styles violate the strict CSP.
  markdown: { syntaxHighlight: false },

  // Provable privacy: no network egress. Astro auto-hashes bundled script/style;
  // these directives are merged into the generated <meta> CSP on every static page.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        isDev ? "connect-src 'self' ws: wss:" : "connect-src 'none'",
        // No 'wasm-unsafe-eval', deliberately. Compiling wasm on the *page* is
        // blocked by this policy (measured: WebAssembly.compile throws), but the
        // codecs only ever run in a worker, and a worker loaded from a same-origin
        // URL does not inherit the document policy (measured: the same compile is
        // allowed there). Adding the directive would relax the page for nothing.
        // The trap is blob: workers, which do inherit: the codec worker has to stay
        // a real emitted file, never `?worker&inline`.
        "worker-src 'self' blob:", // service worker + pdf.js worker
        "img-src 'self' data: blob:", // canvas raster + icons
        "font-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
    },
  },

  // Committed files, not a remote provider: that one downloads at build time, so a
  // fork could no longer build from this repo alone, and an offline build would fail.
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Atkinson Hyperlegible Next',
      cssVariable: '--font-atkinson',
      options: {
        variants: [
          {
            weight: '200 800',
            style: 'normal',
            src: ['./src/assets/fonts/atkinson-hyperlegible-next-latin.woff2'],
          },
          {
            weight: '200 800',
            style: 'normal',
            unicodeRange: latinExtRange,
            src: ['./src/assets/fonts/atkinson-hyperlegible-next-latin-ext.woff2'],
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Atkinson Hyperlegible Mono',
      cssVariable: '--font-atkinson-mono',
      fallbacks: ['monospace'],
      options: {
        variants: [
          {
            weight: '200 800',
            style: 'normal',
            src: ['./src/assets/fonts/atkinson-hyperlegible-mono-latin.woff2'],
          },
          {
            weight: '200 800',
            style: 'normal',
            unicodeRange: latinExtRange,
            src: ['./src/assets/fonts/atkinson-hyperlegible-mono-latin-ext.woff2'],
          },
        ],
      },
    },
  ],

  integrations: [
    svelte(),
    sitemap({
      // Home ranks highest; each tool page is a primary surface. No lastmod,
      // which avoids false freshness signals on rarely-changing static pages.
      // The home entry is emitted without a trailing slash while its canonical
      // has one. Not worth chasing: an empty path and "/" are the same URL per
      // RFC 3986 §6.2.3, and the integration's trailingSlash handling rewrites
      // this after serialize runs, so setting item.url here would be dead code.
      serialize(item) {
        const isHome =
          item.url === 'https://blakstrip.com' || item.url === 'https://blakstrip.com/';
        item.priority = isHome ? 1.0 : 0.8;
        return item;
      },
    }),
    AstroPWAIntegration({
      registerType: 'prompt',
      // We register the SW from a bundled <script> in Base.astro so Astro hashes it
      // under the strict CSP (an injected inline script would be blocked).
      injectRegister: false,
      // globPatterns below already precaches every png. Listing the manifest icons
      // again gives one URL two entries, and Workbox then refuses to install the worker.
      includeManifestIcons: false,
      // The worker is ~1.3 MB and grows each release; workbox silently skips
      // anything over its 2 MiB default, so pin the ceiling rather than drift into it.
      maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      manifest: {
        name: 'blakstrip · private file tools',
        short_name: 'blakstrip',
        description:
          'Redact PDFs, strip photo metadata and compress images entirely in your browser. Nothing is uploaded.',
        theme_color: '#e8e9ec',
        background_color: '#e8e9ec',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
          // A launcher crops this one to its own shape. So it is its own file, which fills the
          // square and keeps the "b" inside the safe zone (scripts/gen-icons.mjs).
          {
            src: '/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      generateSW: {
        // Deletes the precache an older worker left behind. Workbox keeps it by default.
        cleanupOutdatedCaches: true,
        // No skipWaiting or clientsClaim, on purpose, and this is the half that was
        // previously wrong rather than merely absent. The old config paired a
        // worker that waits to be messaged with `registerType: 'autoUpdate'`,
        // whose client auto-reloads on activation: neither mode, and the result
        // was that no existing user ever received an update at all. The new worker
        // sat in `waiting` behind the old one indefinitely.
        //
        // In prompt mode the waiting worker is correct. `updateSW()` posts
        // SKIP_WAITING when the visitor accepts, so the old build stays whole and
        // consistent until then: no version skew between a page running old code
        // and a precache holding new chunks, which matters because this app lazy
        // loads pdf.js and the codecs. Base.astro applies it silently when the
        // page is idle, so nobody is left on a stale build either.
        // pdf.js ships its worker as .mjs; without that extension the app installs
        // but cannot open a PDF offline, which is the whole point of installing it.
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2,wasm}'],
        // The AVIF codec is deliberately not precached. It is 4.65 MB on its own,
        // more than the entire rest of the site, and most people never choose the
        // format. Precaching it would make every install pay for it, and workbox
        // refuses assets over the ceiling below anyway, which fails the build.
        //
        // The cost is stated in the UI rather than hidden: AVIF is the one format
        // that needs one online use before it works offline.
        //
        // `avif*` rather than `avif-*`: the pattern has to cover the codec glue
        // (avif_enc-*) and the multithreaded variant (avif_enc_mt-*) too. Those
        // are only 74 KB, but 55 KB of it is for a threads branch this site can
        // never take, and all of it belongs to the lazy path either way.
        globIgnores: ['**/avif*.js'],
      },
    }),
  ],

  vite: {
    plugins: [tailwindcss(), inlineBytes()],
    // jSquash's own README calls for this: pre-bundling rewrites the codec glue's
    // wasm resolution and it fails at runtime with "Invalid URL".
    optimizeDeps: {
      exclude: ['@jsquash/jpeg', '@jsquash/webp', '@jsquash/oxipng'],
    },
    worker: {
      // ES, not the 'iife' default, to match the `type: 'module'` the Worker is
      // constructed with. Measured: iife builds and runs here too, because
      // rolldown folds the codec glue's dynamic imports (webp's SIMD variant,
      // oxipng's threaded one) into the single bundle. That is incidental, and
      // depending on it would mean a worker declared one way and emitted another.
      format: 'es',
      // `plugins` above applies to workers in dev only; a build gives each worker
      // its own rolldown pass, which needs its own instances. Without this the
      // wasm imports resolve to nothing and the build fails with
      // UNLOADABLE_DEPENDENCY, which is at least loud.
      plugins: () => [inlineBytes()],
    },
  },
});
