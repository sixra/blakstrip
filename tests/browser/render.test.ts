import type { PDFPageProxy } from 'pdfjs-dist';
import { describe, expect, it } from 'vitest';
import {
  clampScale,
  getPageSize,
  loadPdf,
  renderPageToCanvas,
  renderPageToImageCanvas,
} from '../../src/lib/pdf/render';
import { makeTextPdf, makeWidePagePdf } from '../support/testpdf';

describe('render', () => {
  it('loads a PDF and reports the page count', async () => {
    const doc = await loadPdf(await makeTextPdf());
    expect(doc.numPages).toBe(2);
  });

  it('reports page size in points', async () => {
    const doc = await loadPdf(await makeTextPdf());
    expect(getPageSize(await doc.getPage(1))).toEqual({ width: 612, height: 792 });
  });

  it('renders a page to an on-screen canvas fitted to a target width', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(await doc.getPage(1), canvas, 400).promise;
    expect(canvas.width).toBeGreaterThan(0);
    expect(canvas.style.width).toBe('400px');
    expect(parseInt(canvas.style.height, 10)).toBeGreaterThan(0);
  });

  it('exposes a cancellable render task', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const canvas = document.createElement('canvas');
    // A cancelled render rejects and paints nothing. A later render on the same canvas still draws.
    const first = renderPageToCanvas(await doc.getPage(1), canvas, 400);
    first.cancel();
    await expect(first.promise).rejects.toThrow();
    expect(canvas.width).toBe(300); // a new canvas's default width, so nothing was copied
    const second = renderPageToCanvas(await doc.getPage(1), canvas, 400);
    await expect(second.promise).resolves.toBeUndefined();
  });

  it('renders a page to a detached image canvas at an explicit scale', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const canvas = await renderPageToImageCanvas(await doc.getPage(1), 2);
    expect(canvas.width).toBe(Math.ceil(612 * 2));
    expect(canvas.height).toBe(Math.ceil(792 * 2));
  });

  async function renderWithDpr(dpr: number): Promise<HTMLCanvasElement> {
    const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
    try {
      const doc = await loadPdf(await makeTextPdf());
      const canvas = document.createElement('canvas');
      await renderPageToCanvas(await doc.getPage(1), canvas, 400).promise;
      return canvas;
    } finally {
      if (original) Object.defineProperty(window, 'devicePixelRatio', original);
    }
  }

  it('scales the backing store up for HiDPI displays', async () => {
    const canvas = await renderWithDpr(2);
    expect(canvas.width).toBe(800); // 400 CSS px × dpr 2
    expect(canvas.style.width).toBe('400px');
  });

  it('sharpens the backing store by the pinch zoom while the CSS size stays put', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(await doc.getPage(1), canvas, 400, 3).promise;
    expect(canvas.width).toBe(1200); // 400 CSS px × zoom 3 at dpr 1
    expect(canvas.style.width).toBe('400px');
  });

  it('keeps the previous picture on screen until a re-render has drawn the new one', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const page = await doc.getPage(1);
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(page, canvas, 400).promise;

    const sharper = renderPageToCanvas(page, canvas, 400, 3);
    // pdf.js paints the paper white and opaque, so a cleared canvas reads alpha 0 here.
    const alpha = (): number => canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data[3];
    expect(canvas.width).toBe(400);
    expect(alpha()).toBe(255);

    await sharper.promise;
    expect(canvas.width).toBe(1200);
    expect(alpha()).toBe(255);
  });

  it('paints nothing when cancelled after pdf.js has already finished', async () => {
    // A finished pdf.js task ignores cancel(), so the render itself must not copy its picture.
    const finished = {
      getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    } as unknown as PDFPageProxy;
    const canvas = document.createElement('canvas');
    const late = renderPageToCanvas(finished, canvas, 400);
    late.cancel();
    await expect(late.promise).rejects.toThrow();
    expect(canvas.width).toBe(300); // a new canvas's default width, so nothing was copied
  });

  it('takes its new size on screen at once, before the new picture is drawn', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const page = await doc.getPage(1);
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(page, canvas, 400).promise;

    const narrower = renderPageToCanvas(page, canvas, 300);
    // The overlay is sized from the canvas box, so it must match the page being drawn now.
    expect(canvas.style.width).toBe('300px');
    expect(canvas.style.height).toBe(`${Math.floor((792 * 300) / 612)}px`);
    await narrower.promise;
  });

  it('caps a deep zoom at the canvas limits instead of blanking', async () => {
    const doc = await loadPdf(await makeTextPdf());
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(await doc.getPage(1), canvas, 400, 40).promise;
    // A near-square page meets the 16.7M-pixel area limit before either side reaches 8192,
    // and the render uses that budget rather than falling back to a soft one.
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_777_216);
    expect(canvas.width * canvas.height).toBeGreaterThan(16_000_000);
    expect(canvas.style.width).toBe('400px');
    // Painted, not blank.
    expect(canvas.getContext('2d')!.getImageData(5, 5, 1, 1).data[3]).toBe(255);
  });

  it('falls back to 1× when the device pixel ratio is unavailable', async () => {
    const canvas = await renderWithDpr(0);
    expect(canvas.width).toBe(400); // 400 × (0 || 1)
  });

  it('keeps an oversized page within canvas limits instead of blanking', async () => {
    const doc = await loadPdf(await makeWidePagePdf());
    const canvas = await renderPageToImageCanvas(await doc.getPage(1), 2);
    expect(canvas.width).toBeLessThanOrEqual(8192);
    expect(canvas.height).toBeLessThanOrEqual(8192);
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(16_777_216);
    expect(canvas.width).toBeGreaterThan(0); // still a real raster
  });
});

describe('clampScale', () => {
  it('passes a scale through when the page fits every limit', () => {
    // 612×792 at 2× is 1224×1584, well inside both ceilings.
    expect(clampScale(612, 792, 2)).toBe(2);
  });

  it('clamps by the longest side for an extreme aspect ratio', () => {
    // 10000pt wide at 2× → 20000px, past the 8192 side limit.
    expect(clampScale(10000, 300, 2)).toBeCloseTo(8192 / 10000);
  });

  it('clamps by total area for a large near-square page', () => {
    // 5000×4000 at 2× → 80M px, past the 16.7M area limit; area binds first.
    expect(clampScale(5000, 4000, 2)).toBeCloseTo(Math.sqrt(16_777_216 / (5000 * 4000)));
  });
});
