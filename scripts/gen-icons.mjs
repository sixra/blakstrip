// Draw every icon and the social card into public/, with sharp. The icon is one drawing, the ink
// "b" on a Sunflower square, written at every size the head and the manifest link.
//
// The card's wordmark and copy are paths outlined from Atkinson (src/assets/wordmark.svg and
// scripts/og-card-text.svg), so the card looks the same whatever fonts the machine has. Changing
// the copy means outlining it again.
// Run: pnpm gen:icons
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFile(`${root}${path}`, 'utf8');

const css = await read('src/styles/global.css');
const color = (name) => {
  const hex = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`, 'i'))?.[1];
  if (!hex) throw new Error(`global.css defines no --color-${name}`);
  return hex;
};

// The icon's "b", on a 32 grid. The header's "b" has its edges on odd units, which fall between
// two pixels at 16px. This one sits on even units, centred in the square, so every straight edge
// is a whole pixel in a tab.
const ICON_B = 'M8 4h6v8h4a6 6 0 0 1 6 6v4a6 6 0 0 1-6 6H8z';

/**
 * The icon at `size` pixels. `radius` rounds the square, on the 32 grid. `scale` shrinks the "b"
 * about the centre, for the maskable icon.
 */
const icon = ({ size, radius, scale = 1 }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">` +
  `<rect width="32" height="32" rx="${radius}" fill="${color('sun')}"/>` +
  `<path d="${ICON_B}" fill="${color('ink')}"${scale === 1 ? '' : ` transform="translate(16 16) scale(${scale}) translate(-16 -16)"`}/>` +
  `</svg>`;

const png = (svg, { opaque = false } = {}) => {
  const image = sharp(Buffer.from(svg));
  return (opaque ? image.flatten({ background: color('sun') }) : image)
    .png({ compressionLevel: 9 })
    .toBuffer();
};

/** An ICO that holds PNGs, which every browser since IE 11 reads. Each image is under 256px. */
const ico = (images) => {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // the icon type
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    head[entry] = size;
    head[entry + 1] = size;
    head.writeUInt16LE(1, entry + 4); // colour planes
    head.writeUInt16LE(32, entry + 6); // bits per pixel
    head.writeUInt32LE(data.length, entry + 8);
    head.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(({ data }) => data)]);
};

const write = async (name, data) => {
  await writeFile(`${root}public/${name}`, data);
  console.log(`wrote public/${name} (${data.length} bytes)`);
};

// Radius 4 of 32 in a tab and 7 on a home screen. A launcher crops the
// maskable icon to its own shape, so it fills the square, and its "b" shrinks to 0.8 to sit inside
// the safe zone (the centre circle of radius 40%). iOS rounds the touch icon itself and paints a
// transparent corner black, so that one is square and opaque.
await write('favicon.svg', Buffer.from(icon({ size: 32, radius: 4 })));
const tab = await Promise.all(
  [16, 32].map(async (size) => ({ size, data: await png(icon({ size, radius: 4 })) }))
);
for (const { size, data } of tab) await write(`favicon-${size}x${size}.png`, data);
await write('favicon.ico', ico(tab));
await write('apple-touch-icon.png', await png(icon({ size: 180, radius: 0 }), { opaque: true }));
for (const size of [192, 512]) {
  await write(`android-chrome-${size}x${size}.png`, await png(icon({ size, radius: 7 })));
}
await write(
  'maskable-512x512.png',
  await png(icon({ size: 512, radius: 0, scale: 0.8 }), { opaque: true })
);

// The social card. It says what the tools remove, which is the only reason anyone clicks a link
// to a utility.
const OG = { width: 1200, height: 630 };
const MARGIN = 90;

/** The `<path>` with this id in an outlined SVG, filled with `fill`. */
const outline = (svg, id, fill) => {
  const path = svg.match(new RegExp(`<path id="${id}"[^>]*/>`))?.[0];
  if (!path) throw new Error(`no path "${id}"`);
  return path.replace(/ id="[^"]*"/, ` fill="${fill}"`);
};
const letters = await read('src/assets/wordmark.svg');
const copy = await read('scripts/og-card-text.svg');

// The header's own wordmark, so the card cannot drift from it. Each fill class becomes its
// colour, and each <use> of the sprite becomes the letters it points to.
const header = (await read('src/components/Header.astro')).match(/<svg[\s\S]*?<\/svg>/)?.[0];
if (!header) throw new Error('Header.astro has no <svg>');
const wordmark = header
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(
    /<use\s+href=\{`\$\{wordmark\}#(\w+)`\}\s+class="fill-([\w-]+)[^"]*"\s*\/>/g,
    (_, id, fill) => outline(letters, id, color(fill))
  )
  .replace(/class="fill-([\w-]+)[^"]*"/g, (_, fill) => `fill="${color(fill)}"`)
  .replace(/ class="[^"]*"/g, '');
if (/<use|[{}]/.test(wordmark))
  throw new Error(`Header.astro's wordmark did not convert:\n${wordmark}`);
const wordmarkHeight = Number(header.match(/height="([\d.]+)"/)?.[1]);
const WORDMARK_SCALE = 3;

// Baselines, measured from the top of the wordmark, with the gaps set by eye. The block is
// centred on the canvas, down to the footer's lowest descender.
const LINE_PITCH = 60;
const LEAD = [0, 1, 2].map((i) => wordmarkHeight * WORDMARK_SCALE + 80 + i * LINE_PITCH);
const FOOT = LEAD[2] + 76;
const footDescent = Number(copy.match(/<path id="foot" data-descent="([\d.]+)"/)?.[1]);
if (!wordmarkHeight || Number.isNaN(footDescent)) throw new Error('missing a size for the card');
const top = Math.round((OG.height - (FOOT + footDescent)) / 2);
const at = (y, svg) => `<g transform="translate(${MARGIN} ${top + y})">${svg}</g>`;

const card = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG.width}" height="${OG.height}">
       <rect width="${OG.width}" height="${OG.height}" fill="${color('ground')}"/>
       ${at(0, `<g transform="scale(${WORDMARK_SCALE})">${wordmark}</g>`)}
       ${LEAD.map((y, i) => at(y, outline(copy, `lead-${i + 1}`, color('ink')))).join('\n')}
       ${at(FOOT, outline(copy, 'foot', color('muted')))}
     </svg>`
  )
)
  .flatten({ background: color('ground') })
  .png({ compressionLevel: 9 })
  .toBuffer();

await write('og-image.png', card);
