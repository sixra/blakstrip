<script lang="ts">
  import type { VerifyReport } from '@lib/pdf/types';

  interface Props {
    /** Non-null opens the dialog; null closes it. */
    report: VerifyReport | null;
    onCancel: () => void;
    onDownload: () => void;
  }

  const { report, onCancel, onDownload }: Props = $props();

  // The native dialog handles the whole modal contract: focus moves inside on
  // showModal() and is restored on close, Tab is trapped, the background is
  // inert, page scroll is locked, and Escape closes. Hand-rolling any one of
  // those is a bug waiting to happen.
  let dialogEl = $state<HTMLDialogElement>();
  $effect(() => {
    if (report) dialogEl?.showModal();
    else dialogEl?.close();
  });
</script>

<!-- Always mounted, contents gated: unmounting an open dialog would tear it out
     of the top layer without a close event, losing focus restoration. -->
<dialog
  bind:this={dialogEl}
  aria-labelledby="verify-title"
  onclose={onCancel}
  class="panel text-ink backdrop:bg-scrim/50 m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto p-6"
>
  {#if report}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <h2 id="verify-title" class="text-lg/tight font-extrabold">Verify before download</h2>
        <p class="text-muted text-sm">
          Everything below is still recoverable from the file you are about to download.
        </p>
      </div>

      <div class="border-ground flex flex-col gap-3 border-y py-3 text-sm">
        {#if report.clean}
          <p class="text-clean font-bold">
            ✓ No text, metadata, attachments, or scripts are recoverable, and none of your redacted
            terms survived.
          </p>
        {:else}
          {#if report.uncoveredRegions.length > 0}
            <p>
              <strong class="text-high">Redaction didn't fully cover its target.</strong>
              {report.uncoveredRegions.length}
              {report.uncoveredRegions.length === 1 ? 'box' : 'boxes'} left part of the underlying content
              visible in the exported image. Don't download; widen the box (or redact the whole line)
              and export again.
            </p>
          {/if}
          {#each report.remaining as f (f.id)}
            <p>
              <strong class="text-high">{f.title}:</strong>
              {f.detail}
              {#if f.id === 'exif'}
                To remove it, cancel and draw a redaction box anywhere on the page holding that
                image: flattening the page re-encodes the image and drops the EXIF with it.
              {/if}
            </p>
          {/each}
          {#if report.leakedTerms.length > 0}
            <p>
              <strong class="text-high">Still recoverable:</strong>
              {report.leakedTerms.join(', ')}
            </p>
          {/if}
          <!-- Not a failed redaction: the box worked, the same words simply appear
               again on a page the user left alone. Separated so the remedy reads
               as an instruction rather than another alarm. -->
          {#each report.survivingElsewhere as s (s.term)}
            <p>
              <strong class="text-medium">
                Also on {s.pages.length === 1 ? 'a page' : 'pages'} you didn't redact:
              </strong>
              “{s.term}” is covered where you boxed it, but still readable on page
              {s.pages.join(', ')}. Redact it there too, or leave it if it isn't sensitive there.
            </p>
          {/each}
        {/if}
      </div>

      <p class="text-muted text-[13px]">
        This re-reads the exported file: the text and hidden data left in it, and the pixels of
        every redacted page to confirm each box actually covers what's underneath. It can only check
        the text you redacted; review the recoverable text below for anything you missed.
      </p>

      <div class="flex flex-col gap-2">
        <h3 class="text-muted text-sm font-semibold">
          Recoverable text ({report.recoverableStrings.length})
        </h3>
        {#if report.recoverableStrings.length === 0}
          <p class="text-muted text-sm">None. The output has no extractable text.</p>
        {:else}
          <ul
            class="border-line bg-inset grid max-h-48 gap-1 overflow-y-auto rounded-[6px] border p-3 font-mono text-[13px]"
          >
            {#each report.recoverableStrings as s, i (i)}
              <li class="truncate">{s}</li>
            {/each}
          </ul>
          <p class="text-muted text-[13px]">
            Pages you redacted became images, so their text is gone. Pages you didn't touch still
            have selectable text. Make sure nothing sensitive is listed above.
          </p>
        {/if}
      </div>

      <div class="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          class="btn btn-secondary min-h-12 px-4 text-[15px] font-bold"
          onclick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
          onclick={onDownload}
        >
          {report.clean ? 'Download redacted PDF' : 'Download anyway'}
        </button>
      </div>
    </div>
  {/if}
</dialog>
