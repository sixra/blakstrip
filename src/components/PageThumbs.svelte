<script lang="ts">
  interface Props {
    thumbs: { page: number; url: string }[];
    currentPage: number;
    onSelect: (page: number) => void;
  }

  const { thumbs, currentPage, onSelect }: Props = $props();
</script>

<!-- A row on a phone, where a column leaves the page too narrow to draw on. As a column,
     `contain: size` keeps a long document from growing the grid row; the panel scrolls instead. -->
<nav class="panel flex gap-3 overflow-auto p-2 md:flex-col md:[contain:size]" aria-label="Pages">
  {#each thumbs as t (t.page)}
    <button
      type="button"
      class={[
        'flex shrink-0 flex-col items-start gap-1 text-[13px]',
        t.page === currentPage ? 'text-ink font-bold' : 'text-muted',
      ]}
      onclick={() => onSelect(t.page)}
      aria-current={t.page === currentPage ? 'page' : undefined}
    >
      <img
        src={t.url}
        alt=""
        class={['block w-[90px]', t.page === currentPage ? 'ring-sun ring-3' : 'ring-line ring-1']}
      />
      <span class="link-text">Page {t.page}</span>
    </button>
  {/each}
</nav>
