import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');
const tokens = new Map(
  [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/gi)].map(([, name, hex]) => [name, hex])
);

const hexOf = (token: string): string => {
  const hex = tokens.get(token);
  if (!hex) throw new Error(`global.css defines no --color-${token}`);
  return hex;
};

// WCAG 2 relative luminance, the formula the ratios below were measured with.
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const ratioOf = (pair: string): number => {
  const [a, , b] = pair.split(' ');
  const [lighter, darker] = [luminance(hexOf(a)), luminance(hexOf(b))].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
};

// Every pair the redesign's palette board (R6-Palette) prints, with the ratio it printed: "on" is
// text on a fill, "against" an edge, line or fill beside another.
const PAIRS: [string, number][] = [
  ['ink on panel', 19.57],
  ['muted on panel', 7.85],
  ['ink on inset', 18.13],
  ['muted on inset', 7.28],
  ['edge against inset', 2.9],
  ['ink on ground', 16.12],
  ['muted on ground', 6.47],
  ['ground against panel', 1.21],
  ['ink on well', 13.59],
  ['muted on well', 5.45],
  ['panel against well', 1.44],
  ['ink on mark', 15.22],
  ['ink against redact', 1.07],
  ['disabled on ground', 4.1],
  ['on-action on action', 13.44],
  ['on-action on action-hover', 19.57],
  ['line against panel', 1.61],
  ['line against ground', 1.33],
  ['edge against panel', 3.13],
  ['edge against ground', 2.58],
  ['edge against well', 2.17],
  ['focus against panel', 19.57],
  ['focus against ground', 16.12],
  ['focus against well', 13.59],
  ['muted on mark', 6.11],
  ['mark against panel', 1.29],
  ['ink on sun', 13.55],
  ['sun against panel', 1.44],
  ['sun against ground', 1.19],
  ['ink on sun-hover', 12.15],
  ['sun-hover against sun', 1.12],
  ['clean on panel', 5.95],
  ['clean on inset', 5.51],
  ['clean on ground', 4.9],
  ['high on panel', 6.47],
  ['high on inset', 5.99],
  ['high against medium', 1.18],
  ['medium on panel', 5.5],
  ['medium on inset', 5.09],
  ['kept on panel', 6.7],
  ['kept on inset', 6.21],
  ['action against ground', 11.07],
  ['action against panel', 13.44],
  ['action against redact', 1.56],
  ['action-hover against action', 1.46],
  ['panel on logo', 19.57],
  ['logo on sun', 13.55],
];

// WCAG 1.4.3 for text, 1.4.11 for everything else.
const FLOOR: Record<string, number> = { on: 4.5, against: 3 };

const BACKGROUND = 'backgrounds and rules, not the edge of anything you act on';
const HOVER = 'a hover colour: the control is already told apart at rest';
const EDGE = 'a control with an edge is filled with panel at rest, where the edge clears 3:1';
const SUN = 'a sun line or fill always comes with bold ink, which carries the state';

const BELOW_FLOOR: Record<string, string> = {
  'disabled on ground': 'text on a disabled control, which WCAG exempts',
  'edge against inset': EDGE,
  'edge against ground': EDGE,
  'edge against well': EDGE,
  'ground against panel': BACKGROUND,
  'panel against well': BACKGROUND,
  'line against panel': BACKGROUND,
  'line against ground': BACKGROUND,
  'mark against panel': 'a fill under ink text, which ink on mark measures',
  'sun against panel': SUN,
  'sun against ground': SUN,
  'high against medium': 'each sits beside its word or leads a status line',
  'sun-hover against sun': HOVER,
  'action-hover against action': HOVER,
  'ink against redact': 'not a boundary: it is why the main button is charcoal, not ink',
  'action against redact': 'not a boundary: how far the main button sits from a bar',
};

describe('the palette in global.css', () => {
  it.each(PAIRS)('%s measures %s:1, as designed', (pair, measured) => {
    expect(ratioOf(pair)).toBeCloseTo(measured, 2);
  });

  it.each(
    PAIRS.filter(([pair]) => !(pair in BELOW_FLOOR)).map(([pair]): [string, number] => [
      pair,
      FLOOR[pair.split(' ')[1]],
    ])
  )('%s clears %s:1', (pair, floor) => {
    expect(ratioOf(pair)).toBeGreaterThanOrEqual(floor);
  });
});
