<script lang="ts">
  import type { Snippet } from 'svelte';
  import { TOOLS, type ToolHref } from '../config/tools';

  interface Props {
    /** The sample run, which the page renders at build time, inside the zone. */
    run: Snippet;
    /** The rail and the table, which the page renders: the rail beside the zone, the table under. */
    children: Snippet;
  }

  const { run, children }: Props = $props();

  interface Mode {
    name: string;
    line: string;
    /** Beside "Choose a file". */
    hint?: string;
    accept: string;
  }

  const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

  // Keyed by route, so an editor flags a tool added to TOOLS without a mode here. No build step
  // checks types inside .svelte files.
  const TOOL_MODES: Record<ToolHref, Omit<Mode, 'name'>> = {
    '/pdf-redact': { line: 'Drop a PDF to redact', accept: 'application/pdf' },
    '/media-strip': {
      line: 'Drop a photo to remove its metadata',
      hint: 'JPEG, PNG or WebP.',
      accept: PHOTO_ACCEPT,
    },
    '/image-compress': {
      line: 'Drop a photo to compress',
      hint: 'JPEG, PNG or WebP.',
      accept: PHOTO_ACCEPT,
    },
  };

  const MODES: Mode[] = [
    {
      name: 'Pick by file type',
      line: 'Drop a PDF or a photo',
      hint: 'Photos as JPEG, PNG or WebP.',
      accept: 'application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp',
    },
    ...TOOLS.map((tool) => ({ name: tool.name, ...TOOL_MODES[tool.href] })),
  ];

  let selected = $state(0);
  const mode = $derived(MODES[selected]);

  // Focus moves the selection with it: a mode change is instant, so there is nothing to confirm.
  function onkeydown(e: KeyboardEvent): void {
    const last = MODES.length - 1;
    const targets: Partial<Record<string, number>> = {
      ArrowLeft: selected === 0 ? last : selected - 1,
      ArrowRight: selected === last ? 0 : selected + 1,
      Home: 0,
      End: last,
    };
    const next = targets[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selected = next;
    document.getElementById(`mode-tab-${next}`)?.focus();
  }
</script>

<div class="flex flex-wrap gap-4">
  <section
    aria-labelledby="home-h1"
    class="bg-panel border-edge flex min-w-0 flex-[999_1_640px] flex-col rounded-[10px] border-2 border-dashed"
  >
    <div role="tablist" aria-label="Mode" class="border-line grid grid-cols-2 border-b md:flex">
      {#each MODES as m, i (m.name)}
        <button
          type="button"
          role="tab"
          id="mode-tab-{i}"
          aria-selected={i === selected}
          aria-controls="mode-panel"
          tabindex={i === selected ? 0 : -1}
          class="text-muted hover:text-ink aria-selected:text-ink min-h-12 px-3 text-left text-sm/tight font-semibold aria-selected:font-bold aria-selected:shadow-[inset_0_-3px_0_var(--color-sun)] md:px-4"
          onclick={() => (selected = i)}
          {onkeydown}
        >
          {m.name}
        </button>
      {/each}
    </div>
    <!-- Clips the sample run's fill to the zone's lower corners. The tabs sit outside it, so the
       focus indicator on a tab is never cut off. -->
    <div
      id="mode-panel"
      role="tabpanel"
      aria-labelledby="mode-tab-{selected}"
      class="flex flex-auto flex-wrap overflow-hidden rounded-b-[8px]"
    >
      <div
        class="flex min-w-0 flex-[1_1_360px] flex-col justify-center gap-6 px-4 py-6 md:p-8 lg:p-12"
      >
        <h1
          id="home-h1"
          class="text-[clamp(32px,3.1vw,44px)] leading-[1.1] font-extrabold tracking-[-0.015em]"
        >
          <span class="bg-mark">Nothing</span> leaves <br />your device.
        </h1>
        <div class="flex flex-col gap-3">
          <p class="text-lg/tight font-bold">{mode.line}</p>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
            <label class="btn btn-main relative min-h-12 px-6 text-[15px] font-bold">
              Choose a file
              <input
                type="file"
                accept={mode.accept}
                aria-describedby={mode.hint ? 'mode-hint' : undefined}
                class="sr-only"
              />
            </label>
            {#if mode.hint}
              <span id="mode-hint" class="text-muted text-sm">{mode.hint}</span>
            {/if}
          </div>
        </div>
      </div>
      {@render run()}
    </div>
  </section>
  {@render children()}
</div>
