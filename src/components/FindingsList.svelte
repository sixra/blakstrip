<script lang="ts">
  import type { Finding } from '@lib/types';

  interface Props {
    findings: Finding[];
    /** Heading text when there is something to show. Receives the count. */
    heading: (count: number) => string;
    /** Muted words at the end of the heading row. */
    note?: string;
    /** Shown instead of the list when nothing was found. */
    emptyMessage: string;
    /** The findings were taken out of the file: values show as bars, not marks. */
    removed?: boolean;
    /** The re-read still found these in the finished file, so the heading takes the high colour. */
    remaining?: boolean;
  }

  const {
    findings,
    heading,
    note,
    emptyMessage,
    removed = false,
    remaining = false,
  }: Props = $props();
</script>

{#if findings.length > 0}
  <div
    class="border-line flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b px-4 py-3"
  >
    <h2 class={['text-base font-extrabold', remaining && 'text-high']}>
      {heading(findings.length)}
    </h2>
    {#if note}
      <span class="text-muted text-[13px]">{note}</span>
    {/if}
  </div>
  <!-- The 1px gaps show the list's ground fill: a rule between rows, none above or below. -->
  <ul class="bg-ground grid gap-px text-[13px]">
    {#each findings as f (f.id)}
      <li
        class="bg-panel grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 px-4 py-3"
      >
        <span>{f.title}</span>
        <span
          class={[
            'justify-self-end font-bold',
            f.severity === 'high' ? 'text-high' : 'text-medium',
          ]}
        >
          {f.severity}
        </span>
        {#if f.value}
          <!-- The grid cell is a block; the inline span inside it keeps the mark on the letters. -->
          <span class="wrap-break-word">
            <span class={['font-mono', removed ? 'bg-redact text-redact' : 'bg-mark text-ink']}>
              {f.value}
            </span>
          </span>
        {:else}
          <span class="text-muted">{f.detail}</span>
        {/if}
        <span class={['justify-self-end font-bold', removed && 'text-clean']}>
          {removed ? 'removed' : 'found'}
        </span>
        {#if f.value && f.value !== f.detail}
          <span class="text-muted col-span-full">{f.detail}</span>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="px-4 py-3 text-sm">{emptyMessage}</p>
{/if}
