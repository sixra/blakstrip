<script lang="ts">
  import { tick, type Component, type Snippet } from 'svelte';
  import { toolFor, TOOLS, type ToolHref } from '../config/tools';
  import { dropFile } from '../lib/drop-file';
  import { HEAD_BYTES, toolForFile } from '../lib/tool-for-file';

  interface Props {
    /** The sample run, which the page renders at build time, inside the zone. */
    run: Snippet;
    /** The rail and the table, which the page renders: the rail beside the zone, the table under. */
    children: Snippet;
  }

  const { run, children }: Props = $props();

  interface Mode {
    name: string;
    /** The tool a file goes to. "Pick by file type" has none, since the file's bytes decide. */
    href?: ToolHref;
    line: string;
    /** Beside "Choose a file". */
    hint?: string;
    accept: string;
  }

  const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

  // Keyed by route, so an editor flags a tool added to TOOLS without a mode here. No build step
  // checks types inside .svelte files.
  const TOOL_MODES: Record<ToolHref, Omit<Mode, 'name' | 'href'>> = {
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
    ...TOOLS.map((tool) => ({ name: tool.name, href: tool.href, ...TOOL_MODES[tool.href] })),
  ];

  type ToolView = [
    copy: { default: Component<{ children: Snippet }> },
    tool: { default: Component<{ file?: File }> },
  ];

  // Each tool's page copy and island, loaded only once the home opens that tool.
  const TOOL_VIEWS: Record<ToolHref, () => Promise<ToolView>> = {
    '/pdf-redact': () =>
      Promise.all([import('./PdfRedactCopy.svelte'), import('./Redactor.svelte')]),
    '/media-strip': () =>
      Promise.all([import('./MediaStripCopy.svelte'), import('./MediaStripper.svelte')]),
    '/image-compress': () =>
      Promise.all([import('./ImageCompressCopy.svelte'), import('./ImageCompressor.svelte')]),
  };

  let selected = $state(0);
  const mode = $derived(MODES[selected]);
  let refusal = $state('');
  /** The tool opened in place and its file. After Forward it has no file. */
  let opened = $state.raw<{ view: ToolView; file?: File }>();
  /** The address the view stands for. A tool's, from Forward on, while its code still loads. */
  let shown = $state<ToolHref | '/'>('/');
  // Counted up by every file offered and every history step, so a slow one overtaken by a later one
  // drops out instead of opening a tool over it.
  let attempt = 0;
  let homeTitle = '';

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
    select(next);
    document.getElementById(`mode-tab-${next}`)?.focus();
  }

  function select(i: number): void {
    selected = i;
    // A refusal speaks for the mode it was made in.
    refusal = '';
  }

  async function offer(file: File): Promise<void> {
    const mine = (attempt += 1);
    const picked = mode.href;
    refusal = '';
    try {
      const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
      const decision = await toolForFile(head, file.name, picked);
      if (mine !== attempt) return;
      if (decision.kind === 'refused') refusal = decision.reason;
      // Until the photo question exists, a photo in "Pick by file type" opens nothing.
      if (decision.kind !== 'tool') return;
      const view = await TOOL_VIEWS[decision.href]();
      if (mine !== attempt) return;
      history.pushState(null, '', decision.href);
      await show(decision.href, view, file);
    } catch (error) {
      // Reading the file or loading code failed, such as offline before the service worker had it.
      if (mine === attempt) refusal = error instanceof Error ? error.message : String(error);
    }
  }

  function onchange(e: Event & { currentTarget: HTMLInputElement }): void {
    const file = e.currentTarget.files?.[0];
    if (file) void offer(file);
    // Cleared so choosing the same file again, as after a refusal, still fires a change event.
    e.currentTarget.value = '';
  }

  // The header is the page's HTML, outside this island. A tool's page marks that tool's link
  // current and mutes the others. The home has them all in ink.
  function markNav(href?: ToolHref): void {
    for (const link of document.querySelectorAll('a.nav-link')) {
      link.classList.toggle('text-ink', !href);
      if (link.getAttribute('href') === href) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  async function show(href: ToolHref, view: ToolView, file?: File): Promise<void> {
    homeTitle ||= document.title;
    shown = href;
    opened = { view, file };
    document.title = toolFor(href).title;
    markNav(href);
    await tick();
    document.getElementById('tool-h1')?.focus();
  }

  async function showHome(): Promise<void> {
    shown = '/';
    opened = undefined;
    document.title = homeTitle || document.title;
    markNav();
    await tick();
    // Shown again, the sample run would start over (display: none ends CSS animations), and it
    // plays once.
    const played = document.getElementById('mode-panel')?.getAnimations({ subtree: true }) ?? [];
    for (const animation of played) animation.finish();
    document.getElementById('home-h1')?.focus();
  }

  // Back from a tool opened in place goes to the home. Forward opens the tool again, without the
  // file, as a reload of its address would.
  async function onpopstate(): Promise<void> {
    const href = TOOLS.find((tool) => tool.href === location.pathname)?.href ?? '/';
    // A link to a fragment, such as the skip link, also fires popstate. The view stays.
    if (href === shown) return;
    const mine = (attempt += 1);
    if (href === '/') {
      await showHome();
      return;
    }
    // The home hides at once, so no file lands on it while the tool's code loads.
    shown = href;
    try {
      const view = await TOOL_VIEWS[href]();
      if (mine === attempt) await show(href, view);
    } catch {
      // The tool's code did not load. A reload asks for the tool's own page.
      if (mine === attempt) location.reload();
    }
  }
</script>

<svelte:window {onpopstate} />

<!-- Hidden, not unmounted, while a tool is open: the run, the rail and the table are the page's
     HTML, which this island cannot render again. -->
<div hidden={shown !== '/'} class="flex flex-wrap gap-4">
  <div class="flex min-w-0 flex-[999_1_640px] flex-col gap-3">
    <section
      aria-labelledby="home-h1"
      class="bg-panel border-edge data-over:bg-inset data-over:border-ink flex flex-auto flex-col rounded-[10px] border-2 border-dashed"
      {@attach dropFile((file) => void offer(file))}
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
            onclick={() => select(i)}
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
          <!-- Focusable by script only: focus comes back here when the home shows again. -->
          <h1
            id="home-h1"
            tabindex="-1"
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
                  {onchange}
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
    {#if refusal}
      <p class="text-high text-sm font-bold wrap-break-word" role="alert">
        Could not open that file: {refusal}
      </p>
    {/if}
  </div>
  {@render children()}
</div>
{#if opened}
  {@const [{ default: Copy }, { default: Tool }] = opened.view}
  <Copy><Tool file={opened.file} /></Copy>
{/if}
