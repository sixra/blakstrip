import type { ToolHref } from '../config/tools';
import type { MediaFormat } from './media';

/** As many bytes as pdf.js searches for the `%PDF-` header. */
export const HEAD_BYTES = 1024;

export type Decision =
  | { kind: 'tool'; href: ToolHref }
  /** `format` is what the bytes say, for the question's file row. */
  | { kind: 'photoQuestion'; format: MediaFormat }
  /** `reason` follows "Could not open that file:". */
  | { kind: 'refused'; reason: string };

/**
 * Where a file dropped on the home goes, decided from its first bytes: its name and type are
 * whatever the person who made it chose. `picked` is the tool whose mode was selected, if any.
 *
 * The photo engine is imported only for a decision that needs it, so the home loads none of it
 * before a drop, and none for a PDF.
 */
export async function toolForFile(
  bytes: Uint8Array,
  name: string,
  picked?: ToolHref
): Promise<Decision> {
  const head = bytes.subarray(0, HEAD_BYTES);

  if (picked === undefined || picked === '/pdf-redact') {
    if (String.fromCharCode(...head).includes('%PDF-'))
      return { kind: 'tool', href: '/pdf-redact' };
    if (picked) return { kind: 'refused', reason: `${name} is not a PDF.` };
    const { detectFormat } = await import('./media');
    const format = detectFormat(head);
    return format
      ? { kind: 'photoQuestion', format }
      : { kind: 'refused', reason: `${name} is not a PDF or a JPEG, PNG or WebP photo.` };
  }

  // The photo tools' own refusals, word for word.
  if (head.length === 0) return { kind: 'refused', reason: `${name} is empty.` };
  const { requireFormat } = await import('./media');
  try {
    requireFormat(head);
    return { kind: 'tool', href: picked };
  } catch (error) {
    return { kind: 'refused', reason: (error as Error).message };
  }
}
