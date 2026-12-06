<script lang="ts">
  import type { Snippet } from 'svelte';
  import { toolFor } from '../config/tools';
  import ToolPageCopy from './ToolPageCopy.svelte';

  interface Props {
    /** The tool itself, between the title row and "How this works". */
    children: Snippet;
  }

  const { children }: Props = $props();

  const panels = [
    {
      title: 'Three presets, or your own numbers',
      body: 'Smallest, Balanced or Best quality to start. Then set the quality, the PNG effort or a cap on the longest side yourself, and pick the format you want out: JPEG, PNG, WebP or AVIF.',
    },
    {
      title: 'Judge it at full size',
      body: 'Compression artefacts are invisible in a thumbnail, which is exactly where most tools show you the result. Here you see the whole picture first; one tap shows it at full size, compressed or original, so you can pan to the places that actually go wrong.',
    },
    {
      title: 'The metadata goes too, and that is checked',
      body: 'Compressing decodes the picture to raw pixels and encodes those, so there is nowhere for GPS, camera serials or hidden thumbnails to survive. blakstrip then re-reads its own output and tells you what it found, rather than asking you to take that on trust. AVIF is the one format it cannot read back, and it says so instead of claiming a check it did not run.',
    },
    {
      title: 'It works with the network off',
      body: 'The encoders are WebAssembly, shipped inside the page rather than fetched when you use them. Turn off your wifi and compress a photo. AVIF is the one exception: it is large enough to be loaded on demand, so it needs one online use first.',
    },
  ];
</script>

<ToolPageCopy
  name={toolFor('/image-compress').name}
  intro="Re-encode a picture on your own machine, compare it against the original at full size, and keep it only if it still looks right."
  howHeading="How this works"
  {panels}
>
  {@render children()}

  {#snippet after()}
    <p class="text-muted text-sm">
      Want the metadata gone without touching the picture? <a
        href="/media-strip"
        class="text-ink underline underline-offset-4"
      >
        <span class="link-text">Remove image metadata</span>
      </a> rewrites the container and leaves every pixel exactly as it was.
    </p>
  {/snippet}
</ToolPageCopy>
