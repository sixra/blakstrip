<script lang="ts">
  import type { Finding } from '@lib/types';

  interface Props {
    findings: Finding[];
    /** Heading text when there is something to show. Receives the count. */
    heading: (count: number) => string;
    /** Shown instead of the list when nothing was found. */
    emptyMessage: string;
    /** The findings were taken out of the file: values show as bars, not marks. */
    removed?: boolean;
  }

  const { findings, heading, emptyMessage, removed = false }: Props = $props();
</script>

{#if findings.length > 0}
  <h2 class="text-sm font-semibold">{heading(findings.length)}</h2>
  <ul class="mt-2 text-[13px]">
    {#each findings as f (f.id)}
      <li
        class="border-ground grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 border-t py-3"
      >
        <span>{f.title}</span>
        <span
          class={[
            'justify-self-end font-bold',
            f.severity === 'high' ? 'text-high' : 'text-medium',
          ]}>{f.severity}</span
        >
        {#if f.value}
          <!-- The grid cell is a block; the inline span inside it keeps the mark on the letters. -->
          <span class="wrap-break-word"
            ><span class={['font-mono', removed ? 'bg-redact text-redact' : 'bg-mark text-ink']}
              >{f.value}</span
            ></span
          >
        {:else}
          <span class="text-muted">{f.detail}</span>
        {/if}
        <span class={['justify-self-end font-bold', removed && 'text-clean']}
          >{removed ? 'removed' : 'found'}</span
        >
        {#if f.value && f.value !== f.detail}
          <span class="text-muted col-span-full">{f.detail}</span>
        {/if}
      </li>
    {/each}
  </ul>
{:else}
  <p class="text-sm">{emptyMessage}</p>
{/if}
