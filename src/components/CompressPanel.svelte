<script lang="ts">
  import { downloadBytes } from '@lib/download';
  import { isAnimated, verifyMedia, type MediaFormat } from '@lib/media';
  import {
    compressedFileName,
    formatBytes,
    optionsForPreset,
    outputMimeType,
    percentSaved,
    PRESETS,
    type CompressOptions,
    type CompressPreset,
    type OutputFormat,
  } from '@lib/media/compress';
  import { Compressor, SupersededError } from '@lib/media/compressor';
  import type { Finding } from '@lib/types';
  import PhotoWorkArea from './PhotoWorkArea.svelte';

  interface Props {
    /** The bytes to compress, exactly as the file was opened. */
    bytes: Uint8Array;
    format: MediaFormat;
    fileName: string;
    /**
     * An object URL for `bytes`. Owned by the parent, which is where the file is
     * opened and released, so this panel never has one of its own to revoke.
     */
    sourceUrl: string | undefined;
  }

  const { bytes, format, fileName, sourceUrl }: Props = $props();

  const FORMATS: OutputFormat[] = ['jpeg', 'png', 'webp', 'avif'];

  const animated = $derived(isAnimated(bytes, format));

  let preset = $state<CompressPreset>('balanced');

  /**
   * Hand-edited settings, once there are any.
   *
   * The settled options are derived rather than stored, so they follow the format
   * prop instead of freezing whatever it was when this panel first rendered.
   * Storing them meant reading `format` during initialisation, which captures one
   * value and never updates.
   *
   * `.raw`: replaced wholesale, never mutated in place, so a deep proxy would
   * have nothing to observe. It also keeps the object structured-cloneable, which
   * matters because it crosses into the worker.
   */
  let edited = $state.raw<CompressOptions | undefined>();
  const options = $derived(edited ?? optionsForPreset(preset, format));

  /**
   * Which preset button reads as selected, which is none once the settings have
   * been touched: the controls no longer describe the preset they started from,
   * and leaving it highlighted claims otherwise. `preset` itself is kept, because
   * it is what the settings fall back to when an edit is undone.
   */
  const activePreset = $derived(edited ? undefined : preset);

  let busy = $state(false);
  let errorMsg = $state('');
  let fullSize = $state(false);
  let showOriginal = $state(false);

  let compressedSize = $state(0);
  let compressedDims = $state<{ width: number; height: number } | undefined>();
  /** False for a format this app can write but not read back. */
  let wasVerified = $state(true);
  let remaining = $state.raw<Finding[]>([]);

  // Same reasoning as MediaStripper: multi-megabyte buffers are replaced
  // wholesale, so proxying them to watch for mutations that never happen is
  // pure overhead.
  let compressed: Uint8Array | undefined;
  // What `compressed` is encoded as. `options.format` names the latest request,
  // which may have failed and left an older result here.
  let compressedFormat: OutputFormat | undefined;
  let compressedUrl = $state<string | undefined>();

  const compressor = new Compressor();

  const saved = $derived(compressedSize > 0 ? percentSaved(bytes.length, compressedSize) : 0);

  // Until the first result lands, the original is the only picture there is.
  const shownUrl = $derived(showOriginal || !compressedUrl ? sourceUrl : compressedUrl);
  const shownName = $derived(
    showOriginal || !compressedUrl ? 'The picture before compressing' : 'The compressed picture'
  );

  function releaseCompressed(): void {
    if (compressedUrl) URL.revokeObjectURL(compressedUrl);
    compressedUrl = undefined;
  }

  async function run(): Promise<void> {
    busy = true;
    errorMsg = '';
    try {
      const result = await compressor.compress(bytes, format, options);

      // The output is re-encoded from raw pixels, so no metadata can survive by
      // construction. Re-reading it anyway is the point of the tool: a claim you
      // are asked to take on faith is worth less than one you can check.
      //
      // AVIF is the exception, and it is stated plainly in the UI rather than
      // quietly skipped. This app has no AVIF parser, so `verifyMedia` would
      // throw "unsupported file" at the person who chose it. The encode is still
      // from raw pixels, so the claim holds; what is missing is the proof, and
      // pretending otherwise would undercut the one thing this tool sells.
      //
      // Everything is computed before any of it is displayed. Assigning as we go
      // meant a throw here left the results panel half updated: a size and a
      // percentage on screen next to an error, with the previous preview already
      // revoked and no new one to replace it.
      const readable = result.format !== 'avif';
      const verified = readable ? verifyMedia(result.bytes).remaining : [];
      const url = URL.createObjectURL(
        new Blob([result.bytes as BlobPart], { type: outputMimeType(result.format) })
      );

      releaseCompressed();
      compressed = result.bytes;
      compressedFormat = result.format;
      compressedSize = result.bytes.length;
      compressedDims = { width: result.width, height: result.height };
      remaining = verified;
      wasVerified = readable;
      compressedUrl = url;
      busy = false;
    } catch (error) {
      // A newer request replaced this one. Its own result is still coming, and
      // `busy` belongs to that request now, so leave both alone.
      if (error instanceof SupersededError) return;
      busy = false;
      errorMsg = error instanceof Error ? error.message : 'the image could not be compressed';
    }
  }

  function choosePreset(id: CompressPreset): void {
    preset = id;
    edited = undefined;
    void run();
  }

  function update(patch: Partial<CompressOptions>): void {
    edited = { ...options, ...patch };
    void run();
  }

  function save(): void {
    if (!compressed || !compressedFormat) return;
    downloadBytes(
      compressed,
      compressedFileName(fileName, compressedFormat),
      outputMimeType(compressedFormat)
    );
  }

  $effect(() => () => {
    // Teardown only, and deliberately not via `releaseCompressed`: this runs as
    // the component is destroyed, where writing to state is pointless at best.
    // The worker pins wasm memory that never shrinks, so it is ended rather than
    // left for the next file to inherit.
    compressor.dispose();
    if (compressedUrl) URL.revokeObjectURL(compressedUrl);
  });

  // Compress once on open with the default preset. Someone who reached this panel
  // came to make the file smaller, and showing three buttons and no result asks
  // them to guess what the presets do before seeing any of them.
  void run();
</script>

<PhotoWorkArea label="Compression">
  {#snippet picture()}
    {#if fullSize}
      <!-- tabindex and role are here because this scrolls. Judging compression
           artefacts means panning around a full-size image, and without a
           focusable container that is mouse-only: axe flags it as
           scrollable-region-focusable, and a keyboard user simply cannot see
           most of the picture they are being asked to evaluate. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="bg-panel max-h-96 w-full overflow-auto rounded-[6px] lg:max-h-[560px]"
        tabindex="0"
        role="group"
        aria-label={`${shownName}, at full size. Scroll to pan.`}
      >
        <img src={shownUrl} alt={shownName} class="max-w-none" />
      </div>
    {:else}
      <img
        src={shownUrl}
        alt={shownName}
        class="max-h-96 max-w-full rounded-[6px] lg:max-h-[560px]"
      />
    {/if}
  {/snippet}

  {#snippet caption()}
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span class="text-muted min-w-0 flex-[1_1_280px] text-[13px]">
        {fullSize
          ? 'Shown at full size, so scroll to judge the detail. A shrunken preview hides exactly the artefacts worth looking at.'
          : 'The whole picture, fitted to the space. Show it at full size to judge the detail: a shrunken preview hides exactly the artefacts worth looking at.'}
      </span>
      <span class="flex flex-wrap gap-2">
        <button
          type="button"
          class="btn btn-secondary"
          aria-pressed={fullSize}
          onclick={() => (fullSize = !fullSize)}
        >
          Show at full size
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          aria-pressed={showOriginal}
          disabled={!compressedUrl}
          onclick={() => (showOriginal = !showOriginal)}
        >
          Compare with original
        </button>
      </span>
    </div>
  {/snippet}

  {#snippet aside()}
    <div class="flex flex-col gap-4 p-4">
      <div class="flex flex-col gap-1">
        <h2 class="text-base font-extrabold">Make it smaller</h2>
        <p class="text-muted text-[13px]">
          Re-encodes the picture in your browser. Nothing is uploaded, and the result is checked for
          metadata again afterwards.
        </p>
      </div>

      <div class="flex flex-col gap-2" role="group" aria-label="Compression presets">
        {#each PRESETS as option (option.id)}
          {@const pressed = activePreset === option.id}
          <button
            type="button"
            aria-pressed={pressed}
            class="btn btn-secondary min-h-12 justify-between gap-3 font-normal"
            onclick={() => choosePreset(option.id)}
          >
            <span class="font-bold">{option.label}</span>
            <span class={['text-[13px]', pressed ? 'text-on-action' : 'text-muted']}>
              {option.hint}
            </span>
          </button>
        {/each}
      </div>

      {#if animated}
        <p class="text-sm">
          <b class="text-medium">This picture is animated.</b> Compressing keeps only its first frame.
        </p>
      {/if}

      <details class="group">
        <summary
          class="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden"
        >
          <svg
            class="group-open:rotate-90"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            aria-hidden="true"
          >
            <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" />
          </svg>
          Settings
        </summary>

        <div class="flex flex-col gap-4 pt-3">
          <div class="flex flex-col gap-1">
            <label class="text-muted text-[13px] font-semibold" for="compress-format">
              Save as
            </label>
            <select
              id="compress-format"
              class="field"
              value={options.format}
              onchange={(event) => update({ format: event.currentTarget.value as OutputFormat })}
            >
              {#each FORMATS as value (value)}
                <option {value}>
                  {value.toUpperCase()}{value === 'avif' ? ' · smallest, much slower' : ''}
                </option>
              {/each}
            </select>
          </div>

          {#if options.format === 'png'}
            <div class="flex flex-col gap-1">
              <label class="text-muted text-[13px] font-semibold" for="compress-effort">
                Effort: {options.effort}
              </label>
              <input
                id="compress-effort"
                type="range"
                class="accent-action min-h-11"
                min="0"
                max="6"
                step="1"
                value={options.effort}
                aria-describedby="compress-effort-hint"
                oninput={(event) => update({ effort: event.currentTarget.valueAsNumber })}
              />
              <span id="compress-effort-hint" class="text-muted text-[13px]">
                PNG is lossless, so this only trades time for size. No pixel changes.
              </span>
            </div>
          {:else}
            <div class="flex flex-col gap-1">
              <label class="text-muted text-[13px] font-semibold" for="compress-quality">
                Quality: {options.quality}
              </label>
              <input
                id="compress-quality"
                type="range"
                class="accent-action min-h-11"
                min="1"
                max="100"
                step="1"
                value={options.quality}
                oninput={(event) => update({ quality: event.currentTarget.valueAsNumber })}
              />
            </div>
          {/if}

          <div class="flex flex-col gap-1">
            <label class="text-muted text-[13px] font-semibold" for="compress-max">
              Longest side
            </label>
            <select
              id="compress-max"
              class="field"
              value={String(options.maxDimension ?? '')}
              aria-describedby="compress-max-hint"
              onchange={(event) =>
                update({
                  maxDimension: event.currentTarget.value
                    ? Number(event.currentTarget.value)
                    : undefined,
                })}
            >
              <option value="">Leave as it is</option>
              <option value="1024">1024 px</option>
              <option value="1600">1600 px</option>
              <option value="2048">2048 px</option>
              <option value="3200">3200 px</option>
            </select>
            <span id="compress-max-hint" class="text-muted text-[13px]">
              Smaller pictures are never enlarged to reach this.
            </span>
          </div>
        </div>
      </details>

      <p class="sr-only" role="status" aria-live="polite">
        {busy
          ? 'Compressing.'
          : compressedSize > 0
            ? `Compressed to ${formatBytes(compressedSize)}, ${saved} percent smaller.`
            : ''}
      </p>

      {#if errorMsg}
        <p class="text-high text-sm font-bold" role="alert">{errorMsg}</p>
      {/if}

      {#if busy}
        <p class="text-muted text-sm">
          Compressing…{#if options.format === 'avif'}
            AVIF takes far longer than the others: about 20 seconds for a photo straight off a
            phone.
          {/if}
        </p>
      {/if}

      {#if compressedSize > 0}
        <!-- Grey while a new compression runs: these describe the last result, not the next. -->
        <div class={['contents', busy && 'text-disabled']}>
          <dl class="border-ground flex flex-wrap gap-x-6 gap-y-2 border-t pt-3">
            <div class="flex flex-col">
              <dt class="text-muted text-[13px]">Before</dt>
              <dd class="font-mono text-sm">{formatBytes(bytes.length)}</dd>
            </div>
            <div class="flex flex-col">
              <dt class="text-muted text-[13px]">After</dt>
              <dd class="font-mono text-sm">{formatBytes(compressedSize)}</dd>
            </div>
            <div class="flex flex-col">
              <dt class="text-muted text-[13px]">{saved >= 0 ? 'Saved' : 'Grew by'}</dt>
              <dd class="font-mono text-sm font-bold">{Math.abs(saved)}%</dd>
            </div>
            {#if compressedDims}
              <div class="flex flex-col">
                <dt class="text-muted text-[13px]">Size</dt>
                <dd class="font-mono text-sm">{compressedDims.width} × {compressedDims.height}</dd>
              </div>
            {/if}
          </dl>

          {#if saved < 0}
            <p class="text-[13px]">
              <b class={[!busy && 'text-medium']}>This came out larger than the original.</b> That happens
              when a file is already well compressed, or when a flat-colour image is saved as a photo
              format. Try a lower quality or a different format.
            </p>
          {/if}

          {#if !wasVerified}
            <p class="text-sm">
              Encoded from raw pixels, so nothing was carried over. This is the one format blakstrip
              cannot read back, so unlike the others it is not re-checked here.
            </p>
          {:else if remaining.length === 0}
            <p class={['text-sm font-bold', !busy && 'text-clean']}>
              Re-read the compressed file: still nothing identifying in it.
            </p>
          {:else}
            <p class={['text-sm font-bold', !busy && 'text-high']}>
              {remaining.length} thing{remaining.length === 1 ? '' : 's'} survived into the compressed
              file.
            </p>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}

  {#snippet actions()}
    {#if compressedSize > 0}
      <button
        type="button"
        class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
        disabled={busy}
        onclick={save}
      >
        Download the smaller file
      </button>
    {/if}
  {/snippet}
</PhotoWorkArea>
