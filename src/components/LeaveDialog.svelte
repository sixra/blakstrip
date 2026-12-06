<script lang="ts">
  interface Props {
    /** True opens the dialog; false closes it. */
    open: boolean;
    /** Also runs on Escape, and on every close, so it must do nothing once the dialog is done. */
    onStay: () => void;
    onLeave: () => void;
  }

  const { open, onStay, onLeave }: Props = $props();

  // A native modal dialog, as the verify dialog is. It moves focus in, keeps Tab inside, makes the
  // page behind inert and closes on Escape.
  let dialogEl = $state<HTMLDialogElement>();
  let stayEl = $state<HTMLButtonElement>();
  $effect(() => {
    if (!open) {
      dialogEl?.close();
      return;
    }
    // A later bind of Stay runs this again, with the dialog already open.
    if (!dialogEl?.open) dialogEl?.showModal();
    // Stay comes after Leave, where showModal() puts focus, and Enter should keep the work.
    stayEl?.focus();
    // Back to an entry with a fragment, such as the skip link's #main, moves focus to the page
    // once popstate is done. Focusing again in the next task puts it back on Stay.
    const refocus = setTimeout(() => stayEl?.focus());
    return () => clearTimeout(refocus);
  });
</script>

<!-- Always mounted, contents gated, as the verify dialog is. -->
<dialog
  bind:this={dialogEl}
  aria-labelledby="leave-title"
  aria-describedby="leave-line"
  onclose={onStay}
  class="panel text-ink backdrop:bg-scrim/50 m-auto w-[calc(100%-2rem)] max-w-md p-6"
>
  {#if open}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <h2 id="leave-title" class="text-lg/tight font-extrabold">Leave this PDF?</h2>
        <p id="leave-line" class="text-muted text-sm">
          The boxes you placed have not been downloaded. Leaving drops the PDF and the boxes.
        </p>
      </div>
      <div class="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          class="btn btn-secondary min-h-12 px-4 text-[15px] font-bold"
          onclick={onLeave}
        >
          Leave
        </button>
        <button
          bind:this={stayEl}
          type="button"
          class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
          onclick={onStay}
        >
          Stay
        </button>
      </div>
    </div>
  {/if}
</dialog>
