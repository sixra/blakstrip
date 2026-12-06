<script lang="ts">
  import { tick, type Component, type Snippet } from 'svelte';
  import { toolFor, TOOLS, type ToolHref } from '../config/tools';
  import { dropFile } from '../lib/drop-file';
  import { HEAD_BYTES, toolForFile } from '../lib/tool-for-file';
  import LeaveDialog from './LeaveDialog.svelte';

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

  const CHOICES: { href: ToolHref; line: string }[] = [
    {
      href: '/media-strip',
      line: 'Removes any location, camera or time stored in it. The picture is untouched.',
    },
    {
      href: '/image-compress',
      line: 'Makes the file smaller. What you download carries no metadata either.',
    },
  ];

  /** What a tool tells the home. Only the redactor answers, since Back asks only about
   * redactions. The photo tools' results go without asking. */
  interface ToolExports {
    holdsUndownloaded?: () => boolean;
  }

  type ToolView = [
    copy: { default: Component<{ children: Snippet }> },
    tool: { default: Component<{ file?: File }, ToolExports> },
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
  /** A photo dropped in "Pick by file type", while the question asks what to do with it. */
  let question = $state.raw<{ file: File; thumbnail: string; meta: string }>();
  /** The tool opened in place and its file. After Forward it has no file. */
  let opened = $state.raw<{ view: ToolView; file?: File }>();
  /** The open tool's instance, for what it tells the home. */
  let island = $state.raw<ToolExports>();
  /** Back came while the tool held work not downloaded, and the dialog asks whether to leave. */
  let asking = $state(false);
  /** The address the view stands for. A tool's, from Forward on, while its code still loads. */
  let shown = $state<ToolHref | '/'>('/');
  // Counted up by every step that replaces the view, so a slow one overtaken by a later one drops
  // out instead of opening a tool over it.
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
    // Focus stays on the tab row, as arrow keys in a tab list promise.
    if (select(next)) void settleHome(false);
    document.getElementById(`mode-tab-${next}`)?.focus();
  }

  /** Selects a mode. Returns true if that dropped the photo the question asked about. */
  function select(i: number): boolean {
    const asked = i !== selected && !!question;
    if (i !== selected) toIdleZone();
    selected = i;
    // A refusal speaks for the mode it was made in.
    refusal = '';
    return asked;
  }

  async function offer(file: File): Promise<void> {
    const mine = (attempt += 1);
    const picked = mode.href;
    refusal = '';
    try {
      const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
      const decision = await toolForFile(head, file.name, picked);
      if (mine !== attempt) return;
      if (decision.kind === 'photoQuestion') {
        const { formatBytes } = await import('../lib/media/compress');
        const meta = `${decision.format.toUpperCase()}, ${formatBytes(file.size)}, never uploaded`;
        if (mine === attempt) await ask(file, meta);
      } else if (decision.kind === 'refused') {
        refuse(decision.reason);
      } else {
        await open(decision.href, file, mine);
      }
    } catch (error) {
      // Reading the file or loading code failed, such as offline before the service worker had it.
      if (mine === attempt) refuse(messageOf(error));
    }
  }

  function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  // A file dropped on the question replaced its photo, so a refusal for it shows the idle zone.
  function refuse(reason: string): void {
    refusal = reason;
    if (!question) return;
    dropQuestion();
    void settleHome();
  }

  async function open(href: ToolHref, file: File, mine: number): Promise<void> {
    const view = await TOOL_VIEWS[href]();
    if (mine !== attempt) return;
    history.pushState(null, '', href);
    await show(href, view, file);
  }

  // The question adds no history entry. Back from the tool chosen here goes to the idle home.
  async function ask(file: File, meta: string): Promise<void> {
    dropQuestion();
    question = { file, meta, thumbnail: URL.createObjectURL(file) };
    await tick();
    document.getElementById('question-h1')?.focus();
  }

  function dropQuestion(): void {
    if (question) URL.revokeObjectURL(question.thumbnail);
    question = undefined;
  }

  // For "Open another" and another mode. A file still being decided or a tool still loading no
  // longer lands, and the photo and any refusal go.
  function toIdleZone(): void {
    attempt += 1;
    dropQuestion();
    refusal = '';
  }

  function choose(e: MouseEvent, href: ToolHref): void {
    // A click meant for a new tab or window follows the link as a link, without the file.
    if (!question || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const mine = (attempt += 1);
    refusal = '';
    // The question stays on a failure, so the other choice can still be made.
    open(href, question.file, mine).catch((error: unknown) => {
      if (mine === attempt) refusal = messageOf(error);
    });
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
    dropQuestion();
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
    await settleHome();
  }

  /** Runs once the home's idle zone shows again. It finishes the sample run and, unless `focus` is
   * false, focuses the home's h1. */
  async function settleHome(focus = true): Promise<void> {
    await tick();
    // Shown again, the sample run would start over (display: none ends CSS animations), and it
    // plays once.
    const played = document.getElementById('mode-panel')?.getAnimations({ subtree: true }) ?? [];
    for (const animation of played) animation.finish();
    if (focus) document.getElementById('home-h1')?.focus();
  }

  function stay(): void {
    if (!asking) return;
    asking = false;
    // Back left the home's address. Push the tool's address again, unless Forward already did.
    // pushState drops the entries after this one, such as a fragment the skip link added.
    if (location.pathname !== shown) history.pushState(null, '', shown);
  }

  // Goes on with the Back the dialog held up.
  function leave(): void {
    asking = false;
    attempt += 1;
    void showHome();
  }

  // Back from a tool opened in place goes to the home. While the redactor holds redactions not
  // downloaded, it asks first. Forward opens the tool again, without the file, as a reload of its
  // address would.
  async function onpopstate(): Promise<void> {
    const href = TOOLS.find((tool) => tool.href === location.pathname)?.href ?? '/';
    // A link to a fragment, such as the skip link, also fires popstate. The view stays. Forward
    // while the dialog asks comes back to the tool, so it answers Stay.
    if (href === shown) {
      stay();
      return;
    }
    if (href === '/' && island?.holdsUndownloaded?.()) {
      asking = true;
      return;
    }
    const mine = (attempt += 1);
    if (href === '/') {
      await showHome();
      return;
    }
    // The home hides at once, so no file lands on it while the tool's code loads. The question and
    // a refusal have no entry of their own, so they go with the home.
    dropQuestion();
    refusal = '';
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

<LeaveDialog open={asking} onStay={stay} onLeave={leave} />

<!-- Hidden, not unmounted, while a tool is open: the run, the rail and the table are the page's
     HTML, which this island cannot render again. -->
<div hidden={shown !== '/'} class="flex flex-wrap gap-4">
  <div class="flex min-w-0 flex-[999_1_640px] flex-col gap-3">
    <section
      aria-labelledby={question ? 'question-h1' : 'home-h1'}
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
            onclick={() => {
              if (select(i)) void settleHome();
            }}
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
          hidden={!!question}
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
        {#if question}
          <div class="flex w-full min-w-0 flex-col gap-6 px-4 py-6 md:p-8 lg:p-12">
            <div class="flex items-center gap-4">
              <img
                src={question.thumbnail}
                alt=""
                class="h-12 w-16 shrink-0 rounded-[4px] object-cover"
              />
              <p class="min-w-0 flex-1 wrap-break-word">
                <span class="block font-mono text-sm font-bold">{question.file.name}</span>
                <span class="text-muted block text-[13px]">{question.meta}</span>
              </p>
              <button
                type="button"
                class="btn btn-secondary"
                onclick={() => {
                  toIdleZone();
                  void settleHome();
                }}
              >
                Open another
              </button>
            </div>
            <!-- Focusable by script only. Focus comes here when the question shows. -->
            <h1 id="question-h1" tabindex="-1" class="text-2xl/tight font-extrabold">
              What do you want to do with this photo?
            </h1>
            <ul class="grid gap-3 md:grid-cols-2">
              {#each CHOICES as choice (choice.href)}
                <li class="flex">
                  <a
                    href={choice.href}
                    class="bg-panel border-edge flex flex-auto flex-col gap-1 rounded-[6px] border p-4"
                    onclick={(e) => choose(e, choice.href)}
                  >
                    <span class="text-lg/tight font-bold">
                      <span class="link-text">{toolFor(choice.href).name}</span>
                    </span>
                    <span class="text-muted text-sm">{choice.line}</span>
                  </a>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
        <!-- Hidden, not unmounted, for the reason at the top. -->
        <div hidden={!!question} class="contents">{@render run()}</div>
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
  <Copy><Tool bind:this={island} file={opened.file} /></Copy>
{/if}
