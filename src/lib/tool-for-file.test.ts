import { describe, expect, it } from 'vitest';
import { appSegment, buildExifPayload } from '../../tests/support/testjpeg';
import { makeTextPdf } from '../../tests/support/testpdf';
import { pngChunk } from '../../tests/support/testpng';
import { webpChunk } from '../../tests/support/testwebp';
import { concat } from './media/bytes';
import { toolForFile } from './tool-for-file';

const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));

// Only how each format opens: the decision reads the first bytes and nothing else. Whole images
// need the browser's encoder, which the node project does not have.
const JPEG = concat([
  new Uint8Array([0xff, 0xd8]),
  appSegment(0xe1, buildExifPayload({ make: 'Pixel', model: '9' })),
]);
const PNG = concat([
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', new Uint8Array(13)),
]);
const WEBP = concat([
  latin1('RIFF'),
  new Uint8Array(4),
  latin1('WEBP'),
  webpChunk('VP8X', new Uint8Array(10)),
]);
const PHOTOS = { jpeg: JPEG, png: PNG, webp: WEBP };
const TEXT = latin1('Dear Jane,\nthe numbers for the quarter are attached.\n');

const PHOTO_TOOLS = ['/media-strip', '/image-compress'] as const;
const NOT_A_PHOTO = 'unsupported file: expected one of jpeg, png, webp';

/** The sample PDF with `offset` bytes of padding in front of its header. */
async function pdfAt(offset: number): Promise<Uint8Array> {
  return concat([latin1(' '.repeat(offset)), new Uint8Array(await makeTextPdf())]);
}

describe('which tool a file goes to', () => {
  it('opens the redactor for a PDF header at byte 0 or byte 1000', async () => {
    for (const offset of [0, 1000]) {
      const pdf = await pdfAt(offset);
      for (const picked of [undefined, '/pdf-redact'] as const) {
        expect(await toolForFile(pdf, 'report.pdf', picked)).toEqual({
          kind: 'tool',
          href: '/pdf-redact',
        });
      }
    }
  });

  it('refuses a PDF header at byte 1100', async () => {
    const pdf = await pdfAt(1100);
    expect(await toolForFile(pdf, 'report.pdf')).toEqual({
      kind: 'refused',
      reason: 'report.pdf is not a PDF or a JPEG, PNG or WebP photo.',
    });
    expect(await toolForFile(pdf, 'report.pdf', '/pdf-redact')).toEqual({
      kind: 'refused',
      reason: 'report.pdf is not a PDF.',
    });
  });

  it('finds the header only when all five bytes of it are in the first 1024', async () => {
    expect(await toolForFile(await pdfAt(1019), 'report.pdf')).toEqual({
      kind: 'tool',
      href: '/pdf-redact',
    });
    expect((await toolForFile(await pdfAt(1020), 'report.pdf')).kind).toBe('refused');
  });

  it('asks the photo question for a JPEG, PNG or WebP in "Pick by file type", naming its format', async () => {
    for (const [format, bytes] of Object.entries(PHOTOS)) {
      expect(await toolForFile(bytes, 'holiday', undefined), format).toEqual({
        kind: 'photoQuestion',
        format,
      });
    }
  });

  it("opens a photo tool for a JPEG, PNG or WebP in that tool's mode", async () => {
    for (const [format, bytes] of Object.entries(PHOTOS)) {
      for (const picked of PHOTO_TOOLS) {
        expect(await toolForFile(bytes, 'holiday', picked), `${format} in ${picked}`).toEqual({
          kind: 'tool',
          href: picked,
        });
      }
    }
  });

  it('goes by the bytes, never the name', async () => {
    expect(await toolForFile(await pdfAt(0), 'photo.jpg')).toEqual({
      kind: 'tool',
      href: '/pdf-redact',
    });
    expect(await toolForFile(JPEG, 'report.pdf')).toEqual({
      kind: 'photoQuestion',
      format: 'jpeg',
    });
  });

  it('refuses a photo in Redact a PDF', async () => {
    expect(await toolForFile(JPEG, 'holiday.jpg', '/pdf-redact')).toEqual({
      kind: 'refused',
      reason: 'holiday.jpg is not a PDF.',
    });
  });

  it('refuses a PDF in a photo mode with the photo tools’ own words', async () => {
    for (const picked of PHOTO_TOOLS) {
      expect(await toolForFile(await pdfAt(0), 'report.pdf', picked)).toEqual({
        kind: 'refused',
        reason: NOT_A_PHOTO,
      });
    }
  });

  it("refuses text in every mode with that mode's words", async () => {
    expect(await toolForFile(TEXT, 'notes.txt')).toEqual({
      kind: 'refused',
      reason: 'notes.txt is not a PDF or a JPEG, PNG or WebP photo.',
    });
    expect(await toolForFile(TEXT, 'notes.txt', '/pdf-redact')).toEqual({
      kind: 'refused',
      reason: 'notes.txt is not a PDF.',
    });
    for (const picked of PHOTO_TOOLS) {
      expect(await toolForFile(TEXT, 'notes.txt', picked)).toEqual({
        kind: 'refused',
        reason: NOT_A_PHOTO,
      });
    }
  });

  it('refuses an empty file, saying it is empty in a photo mode', async () => {
    const empty = new Uint8Array(0);
    expect(await toolForFile(empty, 'blank.png')).toEqual({
      kind: 'refused',
      reason: 'blank.png is not a PDF or a JPEG, PNG or WebP photo.',
    });
    expect(await toolForFile(empty, 'blank.pdf', '/pdf-redact')).toEqual({
      kind: 'refused',
      reason: 'blank.pdf is not a PDF.',
    });
    for (const picked of PHOTO_TOOLS) {
      expect(await toolForFile(empty, 'blank.png', picked)).toEqual({
        kind: 'refused',
        reason: 'blank.png is empty.',
      });
    }
  });
});
