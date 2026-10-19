<script lang="ts">
  import type { AuditReport } from '@lib/pdf/types';
  import FindingsList from './FindingsList.svelte';

  interface Props {
    report: AuditReport;
  }

  const { report }: Props = $props();
</script>

<section aria-label="Document audit">
  <FindingsList
    findings={report.findings}
    heading={(count) => `This file is hiding ${count} thing${count === 1 ? '' : 's'}:`}
    note="cleared on download"
    emptyMessage="✓ No hidden metadata, annotations, attachments, or scripts found."
  />
  {#if report.hasTextLayer}
    <p class="text-muted px-4 py-3 text-[13px]">
      Has a text layer. Redacted pages are rasterized on export; untouched pages keep selectable
      text.
    </p>
  {:else}
    <p class="px-4 py-3 text-[13px]">
      <b class="text-medium">Looks like a scanned document (no text layer).</b> Draw boxes over regions;
      flattening removes them safely.
    </p>
  {/if}
</section>
