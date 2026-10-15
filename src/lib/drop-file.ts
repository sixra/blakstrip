import type { Attachment } from 'svelte/attachments';

/**
 * Makes an element take the first file dropped on it. While anything is dragged
 * over the element, it carries a `data-over` attribute to style it by.
 */
export function dropFile(onFile: (file: File) => void): Attachment<HTMLElement> {
  return (zone) => {
    const listeners = new AbortController();
    const { signal } = listeners;

    zone.addEventListener(
      'dragover',
      (e) => {
        e.preventDefault();
        zone.toggleAttribute('data-over', true);
      },
      { signal }
    );
    // dragleave also fires when the pointer crosses onto a child element; only
    // clear data-over when the pointer truly left.
    zone.addEventListener(
      'dragleave',
      (e) => {
        const to = e.relatedTarget;
        if (!(to instanceof Node && zone.contains(to))) zone.removeAttribute('data-over');
      },
      { signal }
    );
    zone.addEventListener(
      'drop',
      (e) => {
        e.preventDefault();
        zone.removeAttribute('data-over');
        const file = e.dataTransfer?.files[0];
        if (file) onFile(file);
      },
      { signal }
    );

    return () => listeners.abort();
  };
}
