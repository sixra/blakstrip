<script lang="ts">
  import { downloadBytes } from '@lib/download';
  import {
    inspectMedia,
    mimeTypeFor,
    removedFindings,
    stripMedia,
    verifyMedia,
    type MediaFormat,
  } from '@lib/media';
  import { formatBytes } from '@lib/media/compress';
  import type { StripNote } from '@lib/media/types';
  import type { Finding } from '@lib/types';
  import { clearUnsaved, markUnsaved } from '@lib/unsaved';
  import DropZone from './DropZone.svelte';
  import FindingsList from './FindingsList.svelte';

  type Status = 'idle' | 'error' | 'loaded' | 'done';

  let status = $state<Status>('idle');
  let errorMsg = $state('');
  let fileName = $state('');
  let fileMeta = $state('');
  let format: MediaFormat | undefined;
  let findings = $state.raw<Finding[]>([]);
  let notes = $state.raw<StripNote[]>([]);
  let remaining = $state.raw<Finding[]>([]);

  // The file bytes are large and only ever replaced wholesale, so they never go
  // through a proxy: watching a multi-megabyte buffer for mutations that never
  // happen is pure overhead. Neither is read from the template, so neither needs
  // to be reactive at all.
  let original: Uint8Array | undefined;
  let cleaned: Uint8Array | undefined;

  // Object URLs for the preview. Held so they can be revoked: each one pins its
  // blob in memory until released.
  let originalUrl = $state<string | undefined>();
  let cleanedUrl = $state<string | undefined>();

  const previewUrl = $derived(cleanedUrl ?? originalUrl);

  const listed = $derived(status === 'done' ? removedFindings(findings, remaining) : findings);

  function releaseUrls(): void {
    if (originalUrl) URL.revokeObjectURL(originalUrl);
    if (cleanedUrl) URL.revokeObjectURL(cleanedUrl);
    originalUrl = undefined;
    cleanedUrl = undefined;
  }

  // See ImageCompressor: the drop zone stays mounted while a file is read, so
  // only the newest of two quick drops may write state.
  let generation = 0;

  function reset(): void {
    generation += 1;
    releaseUrls();
    original = undefined;
    cleaned = undefined;
    findings = [];
    notes = [];
    remaining = [];
    format = undefined;
    fileName = '';
    fileMeta = '';
    status = 'idle';
    errorMsg = '';
    clearUnsaved('media-strip');
  }

  function describe(error: unknown): string {
    // The message is ours (MalformedFileError, UnsupportedFormatError), never
    // the file's contents, so showing it leaks nothing.
    return error instanceof Error ? error.message : 'the file could not be read';
  }

  async function openFile(file: File): Promise<void> {
    reset();
    const mine = generation;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (mine !== generation) return;
      const audit = inspectMedia(bytes);

      original = bytes;
      fileName = file.name;
      fileMeta = `${audit.format.toUpperCase()}, ${formatBytes(bytes.length)}`;
      format = audit.format;
      findings = audit.findings;
      originalUrl = URL.createObjectURL(new Blob([bytes], { type: mimeTypeFor(audit.format) }));
      status = 'loaded';
      // See Redactor: a reload from here loses the photo and anything done to it.
      markUnsaved('media-strip');
    } catch (error) {
      if (mine !== generation) return;
      status = 'error';
      errorMsg = describe(error);
    }
  }

  function clean(): void {
    if (!original || !format) return;
    try {
      const result = stripMedia(original);
      const report = verifyMedia(result.bytes);

      cleaned = result.bytes;
      notes = result.notes;
      remaining = report.remaining;
      cleanedUrl = URL.createObjectURL(
        new Blob([result.bytes as BlobPart], { type: mimeTypeFor(format) })
      );
      status = 'done';
    } catch (error) {
      status = 'error';
      errorMsg = describe(error);
    }
  }

  function save(): void {
    if (!cleaned || !format) return;
    const dot = fileName.lastIndexOf('.');
    const name =
      dot > 0 ? `${fileName.slice(0, dot)}-clean${fileName.slice(dot)}` : `${fileName}-clean`;
    downloadBytes(cleaned, name, mimeTypeFor(format));
  }

  const liveStatus = $derived(
    status === 'loaded'
      ? `Opened ${fileName}. Found ${findings.length} thing${findings.length === 1 ? '' : 's'}.`
      : status === 'done'
        ? remaining.length === 0
          ? 'Cleaned and verified. Nothing left to find.'
          : `Cleaned, but ${remaining.length} item${remaining.length === 1 ? '' : 's'} could not be removed.`
        : ''
  );
</script>

<svelte:window onbeforeunload={releaseUrls} />

<div class="flex flex-col gap-3">
  <p class="sr-only" role="status" aria-live="polite">{liveStatus}</p>

  {#if status === 'idle' || status === 'error'}
    <DropZone
      error={status === 'error' ? errorMsg : ''}
      prompt="Drop a photo"
      accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
      inputLabel="Choose a photo"
      validate={(file) =>
        // Checked here only to fail fast on an obvious mismatch. The real
        // decision is made from the bytes once the file is read, because a name
        // and a declared type are both supplied by whoever made the file.
        file.size > 0 ? undefined : `${file.name} is empty.`}
      onFile={(file) => void openFile(file)}
      onReject={(reason) => {
        status = 'error';
        errorMsg = reason;
      }}
    />
  {:else}
    <div class="panel flex items-center gap-2 px-2 py-2">
      <p class="min-w-0 flex-1 px-2 py-3 wrap-break-word">
        <span class="font-mono text-sm font-bold">{fileName}</span>
        <span class="text-muted ml-1 inline-block text-[13px]">{fileMeta}</span>
      </p>
      <button type="button" class="btn btn-secondary" onclick={reset}>Open another</button>
    </div>

    <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_440px]">
      {#if previewUrl}
        <figure class="bg-well flex flex-col items-center gap-3 rounded-[10px] p-4">
          <img
            src={previewUrl}
            alt={status === 'done' ? 'The cleaned file' : 'The file you opened'}
            class="max-h-96 max-w-full rounded-[6px] lg:max-h-[560px]"
          />
          <figcaption class="text-muted text-center text-[13px]">
            {status === 'done' ? 'After' : 'Before'} cleaning, never uploaded
          </figcaption>
        </figure>
      {/if}

      <!-- The aside's panel from lg. Below that it drops out of the layout, so the list moves
           above the picture and the buttons stay below it. -->
      <div class="panel contents self-start lg:flex lg:flex-col">
        <section class="panel -order-1 overflow-hidden lg:border-0" aria-label="File audit">
          <!-- Hidden when the run removed nothing it found, which the re-read below says. -->
          {#if listed.length > 0 || findings.length === 0}
            <FindingsList
              findings={listed}
              removed={status === 'done'}
              heading={(count) =>
                // Past tense once the strip has run. Leaving it in the present tense
                // put "this file is carrying 1 thing" directly under "verified clean",
                // which reads as the tool contradicting itself.
                status === 'done'
                  ? `Removed ${count} thing${count === 1 ? '' : 's'}:`
                  : `This file is carrying ${count} thing${count === 1 ? '' : 's'}:`}
              emptyMessage="✓ Nothing identifying found in this file."
            />
          {/if}
          {#if status === 'done'}
            {#if remaining.length > 0}
              <FindingsList
                findings={remaining}
                remaining
                heading={(count) => `${count} thing${count === 1 ? '' : 's'} could not be removed:`}
                emptyMessage=""
              />
            {/if}
            {#if remaining.length === 0 || notes.length > 0}
              <div class="flex flex-col gap-3 px-4 py-3">
                {#if remaining.length === 0}
                  <p class="text-clean text-sm font-bold">
                    Verified clean. We re-read the finished file and found nothing.
                  </p>
                {/if}
                {#each notes as note (note.id)}
                  <p class="text-[13px]"><b class="text-kept">{note.title}:</b> {note.detail}</p>
                {/each}
              </div>
            {/if}
          {/if}
        </section>

        <div class="flex flex-col gap-3 lg:px-4 lg:pt-1 lg:pb-4">
          {#if status === 'loaded'}
            <button
              type="button"
              class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
              onclick={clean}
            >
              {findings.length > 0 ? 'Remove all of it' : 'Clean it anyway'}
            </button>
          {:else if status === 'done'}
            <button
              type="button"
              class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
              onclick={save}>Download the clean file</button
            >
            <p class="text-muted text-center text-[13px]">
              Want it smaller too? <a
                href="/image-compress"
                class="text-ink underline underline-offset-4"
                ><span class="link-text">Compress an image</span></a
              > re-encodes it in your browser.
            </p>
          {/if}
        </div>
      </div>
    </div>
  {/if}
</div>
