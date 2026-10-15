<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    /** Names the aside's panel for screen readers. */
    label: string;
    /** The picture, set in the well. */
    picture: Snippet;
    /** Under the picture, across the well. */
    caption: Snippet;
    /** The aside's panel. */
    aside: Snippet;
    /** The aside's buttons. */
    actions: Snippet;
  }

  const { label, picture, caption, aside, actions }: Props = $props();
</script>

<div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_440px]">
  <figure class="bg-well flex min-w-0 flex-col items-center gap-3 rounded-[10px] p-4">
    {@render picture()}
    <figcaption class="w-full">{@render caption()}</figcaption>
  </figure>

  <!-- The aside's panel from lg. Below that it drops out of the layout, so its panel moves
       above the picture and the buttons stay below it. -->
  <div class="panel contents self-start lg:flex lg:flex-col">
    <section class="panel -order-1 overflow-hidden lg:border-0" aria-label={label}>
      {@render aside()}
    </section>
    <div class="flex flex-col gap-3 lg:px-4 lg:pt-1 lg:pb-4">
      {@render actions()}
    </div>
  </div>
</div>
