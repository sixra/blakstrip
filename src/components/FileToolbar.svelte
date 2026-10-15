<script lang="ts">
  interface Props {
    fileName: string;
    /** The format and size, such as "JPEG, 506.6 KB". */
    fileMeta: string;
    onOpenAnother: () => void;
  }

  const { fileName, fileMeta, onOpenAnother }: Props = $props();
</script>

<div class="panel flex items-center gap-2 px-2 py-2">
  <p class="min-w-0 flex-1 px-2 py-3 wrap-break-word">
    <span class="font-mono text-sm font-bold">{fileName}</span>
    <span class="text-muted ml-1 inline-block text-[13px]">{fileMeta}</span>
  </p>
  <button type="button" class="btn btn-secondary" onclick={onOpenAnother}>Open another</button>
</div>
