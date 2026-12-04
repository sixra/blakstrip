<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    /** The tool's name, the page's h1. */
    name: string;
    intro: string;
    /** The heading over the panels, such as "How this works". */
    howHeading: string;
    panels: readonly { title: string; body: string }[];
    /** The tool itself, between the title row and the panels. */
    children: Snippet;
    /** A closing line under the panels. */
    after?: Snippet;
  }

  const { name, intro, howHeading, panels, children, after }: Props = $props();
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
    <!-- Focusable by script only: the home moves focus here when it opens the tool in place. -->
    <h1 id="tool-h1" tabindex="-1" class="text-2xl/tight font-extrabold">{name}</h1>
    <p class="text-muted text-sm">{intro}</p>
  </div>
  {@render children()}
</div>

<section aria-labelledby="how" class="flex flex-col gap-3 pt-8">
  <h2 id="how" class="text-2xl/tight font-extrabold">{howHeading}</h2>
  <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
    {#each panels as panel (panel.title)}
      <article class="panel flex flex-col gap-1 p-4">
        <h3 class="font-bold">{panel.title}</h3>
        <p class="text-muted text-sm">{panel.body}</p>
      </article>
    {/each}
  </div>
  {@render after?.()}
</section>
