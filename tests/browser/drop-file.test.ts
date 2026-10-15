/**
 * The drop behaviour every drop zone shares, pinned on a bare element: the e2e
 * specs reach the tool pages' zones through their file input, not a drag.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropFile } from '../../src/lib/drop-file';

let zone: HTMLElement;
let prompt: HTMLElement;

function attach(onFile: (file: File) => void = () => {}): () => void {
  zone = document.createElement('div');
  prompt = document.createElement('p');
  zone.append(prompt);
  document.body.append(zone);
  return dropFile(onFile)(zone) as () => void;
}

/** Dispatches a drag event and says whether the zone took it (prevented the default). */
function drag(target: Element, type: string, init: DragEventInit = {}): boolean {
  return !target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, ...init }));
}

function twoFiles(): DataTransfer {
  const files = new DataTransfer();
  files.items.add(new File(['%PDF-1.7'], 'first.pdf', { type: 'application/pdf' }));
  files.items.add(new File(['words'], 'second.txt', { type: 'text/plain' }));
  return files;
}

afterEach(() => {
  zone.remove();
});

describe('dropFile', () => {
  it('accepts a drag and sets data-over until the pointer leaves the zone', () => {
    attach();

    expect(drag(zone, 'dragover')).toBe(true);
    expect(zone.hasAttribute('data-over')).toBe(true);

    drag(zone, 'dragleave', { relatedTarget: document.body });
    expect(zone.hasAttribute('data-over')).toBe(false);
  });

  it('keeps data-over while the pointer moves onto an element inside the zone', () => {
    attach();
    drag(zone, 'dragover');

    drag(zone, 'dragleave', { relatedTarget: prompt });
    expect(zone.hasAttribute('data-over')).toBe(true);
  });

  it('hands over the first file of a drop and clears data-over', () => {
    const onFile = vi.fn<(file: File) => void>();
    attach(onFile);
    drag(zone, 'dragover');

    expect(drag(zone, 'drop', { dataTransfer: twoFiles() })).toBe(true);
    expect(onFile).toHaveBeenCalledOnce();
    expect(onFile.mock.calls[0]?.[0].name).toBe('first.pdf');
    expect(zone.hasAttribute('data-over')).toBe(false);
  });

  it('hands over nothing when a drop carries no file', () => {
    const onFile = vi.fn<(file: File) => void>();
    attach(onFile);
    drag(zone, 'dragover');

    drag(zone, 'drop', { dataTransfer: new DataTransfer() });
    expect(onFile).not.toHaveBeenCalled();
    expect(zone.hasAttribute('data-over')).toBe(false);
  });

  it('stops taking drops once cleaned up', () => {
    const onFile = vi.fn<(file: File) => void>();
    const cleanUp = attach(onFile);

    cleanUp();
    expect(drag(zone, 'dragover')).toBe(false);
    drag(zone, 'drop', { dataTransfer: twoFiles() });
    expect(onFile).not.toHaveBeenCalled();
  });
});
