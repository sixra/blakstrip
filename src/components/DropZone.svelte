<script lang="ts">
  import { dropFile } from '../lib/drop-file';

  interface Props {
    /** Shown below the zone when the last attempt failed. */
    error: string;
    /** The zone's line, such as "Drop a PDF to redact". */
    prompt: string;
    /** `accept` for the file input, such as "application/pdf" or "image/jpeg,image/png". */
    accept: string;
    /** The button's words, which also name the file input, such as "Choose a photo". */
    inputLabel: string;
    /**
     * Reject a file before it reaches `onFile`, returning why. The check lives
     * with the caller because only it knows what it can open: the PDF tool takes
     * one type, the media tool takes four, and neither can be inferred from
     * `accept`, which browsers treat as a filter rather than a guarantee.
     */
    validate: (file: File) => string | undefined;
    onFile: (file: File) => void;
    onReject: (reason: string) => void;
  }

  const { error, prompt, accept, inputLabel, validate, onFile, onReject }: Props = $props();

  function offer(file: File): void {
    const reason = validate(file);
    if (reason) {
      onReject(reason);
      return;
    }
    onFile(file);
  }

  function onInputChange(e: Event): void {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) offer(file);
    // Cleared so choosing the same file twice still fires a change event, which
    // matters after a rejection: the obvious retry is to pick it again.
    input.value = '';
  }
</script>

<div class="flex flex-col gap-3">
  <div
    class="bg-panel border-edge data-over:bg-inset data-over:border-ink flex flex-col gap-3 rounded-[10px] border-2 border-dashed p-4"
    {@attach dropFile(offer)}
  >
    <p class="text-[15px]/tight font-bold">{prompt}</p>
    <label class="btn btn-main relative min-h-12 self-start px-6 text-[15px] font-bold">
      {inputLabel}
      <input type="file" {accept} class="sr-only" onchange={onInputChange} />
    </label>
  </div>
  {#if error}
    <p class="text-high text-sm font-bold" role="alert">
      Could not open that file: {error}
    </p>
  {/if}
</div>
