/**
 * The media engine's public surface: pick the format from the bytes, then run
 * the same three phases over it that the PDF engine runs over a document.
 *
 * Audit what is hiding, strip it, then re-inspect the *output* and prove it is
 * gone. The third phase is the one that matters: a tool that says "removed" and
 * is believed is worth less than one that shows the file it just produced and
 * lets you check.
 */
import type { Finding } from '../types';
import { inspectJpeg, isJpeg, stripJpeg } from './jpeg';
import { inspectPng, isPng, parsePngChunks, stripPng } from './png';
import type { KeepOptions, StripResult } from './types';
import { inspectWebp, isWebp, parseWebpChunks, stripWebp } from './webp';

export type MediaFormat = 'jpeg' | 'png' | 'webp';

/** A file whose format this tool does not handle. */
export class UnsupportedFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedFormatError';
  }
}

/**
 * Identify the format from the bytes, never from the filename or the browser's
 * reported MIME type. Both are supplied by whoever produced the file and are
 * trivially wrong: a `.png` holding a JPEG must be treated as a JPEG, or the
 * strip would run the wrong parser over it and report a clean file it never
 * actually understood.
 */
export function detectFormat(bytes: Uint8Array): MediaFormat | undefined {
  if (isJpeg(bytes)) return 'jpeg';
  if (isPng(bytes)) return 'png';
  if (isWebp(bytes)) return 'webp';
  return undefined;
}

/**
 * The MIME type to hand a Blob for this format, for preview and download.
 *
 * Spelled out per format rather than built as `image/${format}`. The template is
 * right for every format here and silently wrong for any that is not an image:
 * it produced `image/mp4` while video was still in scope, which is a download the
 * OS opens with the wrong application. A map cannot be wrong quietly, because a
 * new format will not compile until it is listed.
 */
const MIME_TYPES: Record<MediaFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function mimeTypeFor(format: MediaFormat): string {
  return MIME_TYPES[format];
}

/** Every format this engine handles, for the file picker and the refusal message. */
export const SUPPORTED_FORMATS: readonly MediaFormat[] = ['jpeg', 'png', 'webp'];

/**
 * The format these bytes are, or a refusal.
 *
 * Exported for the compressor, which needs to know what it is decoding but has
 * no use for an audit: it re-encodes from raw pixels, so what the container was
 * carrying does not survive to be reported on.
 */
export function requireFormat(bytes: Uint8Array): MediaFormat {
  const format = detectFormat(bytes);
  if (!format) {
    throw new UnsupportedFormatError(
      `unsupported file: expected one of ${SUPPORTED_FORMATS.join(', ')}`
    );
  }
  return format;
}

/**
 * Whether the picture moves: a PNG with an `acTL` chunk (an APNG), or a WebP with
 * the `ANIM` chunk its format requires once the animation flag is set. A file too
 * damaged to walk counts as still, because the compressor leaves that judgement
 * to the browser's decoder and a warning must not be what refuses it.
 */
export function isAnimated(bytes: Uint8Array, format: MediaFormat): boolean {
  try {
    switch (format) {
      case 'png':
        return parsePngChunks(bytes).some((chunk) => chunk.type === 'acTL');
      case 'webp':
        return parseWebpChunks(bytes).some((chunk) => chunk.fourcc === 'ANIM');
      case 'jpeg':
        return false;
    }
  } catch {
    return false;
  }
}

export interface MediaAudit {
  format: MediaFormat;
  findings: Finding[];
}

/** Phase one: what is hiding in this file? */
export function inspectMedia(bytes: Uint8Array): MediaAudit {
  const format = requireFormat(bytes);
  switch (format) {
    case 'jpeg':
      return { format, findings: inspectJpeg(bytes) };
    case 'png':
      return { format, findings: inspectPng(bytes) };
    case 'webp':
      return { format, findings: inspectWebp(bytes) };
  }
}

/** Phase two: remove it, losslessly. */
export function stripMedia(bytes: Uint8Array, options: KeepOptions = {}): StripResult {
  const format = requireFormat(bytes);
  switch (format) {
    case 'jpeg':
      return stripJpeg(bytes, options);
    case 'png':
      return stripPng(bytes, options);
    case 'webp':
      return stripWebp(bytes, options);
  }
}

export interface MediaVerifyReport {
  /** True when re-reading the output found nothing. */
  clean: boolean;
  /** Anything still present in the output. Should be empty. */
  remaining: Finding[];
}

/**
 * Phase three: re-read the bytes that are about to be downloaded.
 *
 * Deliberately takes the output rather than a handle to the strip that produced
 * it, so it cannot be fooled by what the strip believed it did. The one weakness
 * is shared with any single-parser design: a vector this tool cannot see is
 * invisible to both phases. Allowlist stripping is what limits that, since
 * anything unrecognised is dropped rather than preserved.
 */
export function verifyMedia(bytes: Uint8Array): MediaVerifyReport {
  const remaining = inspectMedia(bytes).findings;
  return { clean: remaining.length === 0, remaining };
}

/**
 * The findings of the first audit that the re-read no longer sees. Matched by title, not id:
 * some ids carry a byte offset, which moves once the strip drops what came before it.
 */
export function removedFindings(before: Finding[], remaining: Finding[]): Finding[] {
  return before.filter((f) => !remaining.some((r) => r.title === f.title));
}
