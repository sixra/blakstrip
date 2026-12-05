import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');

/** Every `--color-*` in global.css, by name, as its red, green and blue. */
export const PALETTE = new Map(
  [...css.matchAll(/--color-([a-z-]+):\s*#([0-9a-f]{6});/gi)].map(([, name, hex]) => [
    name,
    [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  ])
);
