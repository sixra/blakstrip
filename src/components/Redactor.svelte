<script lang="ts">
  import type { PDFDocumentProxy } from 'pdfjs-dist';
  import { onDestroy, onMount, type Snippet } from 'svelte';
  import { downloadBytes } from '@lib/download';
  import { canRedo, canUndo, commit as commitHistory, initHistory, redo, undo } from '@lib/history';
  import { formatBytes } from '@lib/media/compress';
  import { redactedFileName } from '@lib/pdf/download';
  import {
    loadPdf,
    renderPageToCanvas,
    renderPageToImageCanvas,
    type PageRender,
  } from '@lib/pdf/render';
  import { collectRedactedText, searchDocumentRects } from '@lib/pdf/textlayer';
  import type { AuditReport, RedactionRect, VerifyReport } from '@lib/pdf/types';
  import { clearUnsaved, markUnsaved } from '@lib/unsaved';
  import AuditPanel from './AuditPanel.svelte';
  import DropZone from './DropZone.svelte';
  import PageThumbs from './PageThumbs.svelte';
  import VerifyDialog from './VerifyDialog.svelte';

  interface Props {
    /** A PDF to open as the tool mounts, such as one dropped on the home. */
    file?: File;
  }

  const { file }: Props = $props();

  type Status = 'idle' | 'loading' | 'ready' | 'error';

  let status = $state<Status>('idle');
  let errorMsg = $state('');
  let fileName = $state('');
  let fileSize = $state(0);
  let pageCount = $state(0);
  let currentPage = $state(1);
  let thumbs = $state<{ page: number; url: string }[]>([]);
  let auditReport = $state<AuditReport | null>(null);
  let auditFailed = $state(false);

  // Redaction rectangles (normalized), with undo/redo handled by the history
  // module so its invalidation rules are covered by the engine's test gate.
  let history = $state(initHistory<RedactionRect[]>([]));
  const rects = $derived(history.present);
  /** The rect set most recently written to disk, so we don't warn about saved work. */
  let downloadedRects = $state<RedactionRect[] | null>(null);

  // Plain handles: doc/pristine/renderToken are not reactive; the element refs and
  // pageRendered below use $state so the template can bind to them.
  let doc: PDFDocumentProxy | null = null;
  let pristine: ArrayBuffer | null = null;
  let pageCanvas = $state<HTMLCanvasElement>();
  let overlayEl = $state<HTMLDivElement>();
  let viewerEl = $state<HTMLDivElement>();
  let renderToken = 0;
  let renderTask: PageRender | null = null;
  // The file and page the canvas shows, so re-rendering the same page at a new zoom keeps the
  // overlay open for drawing.
  let shownPage = '';
  // The zoom and pixel ratio the latest render started with. A settled pinch compares with these,
  // since a render still in flight may yet replace the last finished one.
  let renderFor = { zoom: 1, dpr: 1 };
  // Bumped every time the document changes, so slow fire-and-forget work
  // (thumbnails, audit) started for an old file can detect it's stale and stop.
  let docGeneration = 0;
  let pageRendered = $state(false);

  const pageRects = $derived(rects.filter((r) => r.page === currentPage));

  // Search-redact state.
  let searchTerm = $state('');
  let searchMatches = $state<RedactionRect[]>([]);
  let searching = $state(false);
  let noMatches = $state(false);
  const searchPreview = $derived(searchMatches.filter((r) => r.page === currentPage));
  // Search reads the pdf.js text layer; a scan has none, so it can never match.
  const hasTextLayer = $derived(auditReport?.hasTextLayer ?? true);

  async function runSearch() {
    noMatches = false;
    const term = searchTerm.trim();
    if (!doc || term.length === 0) {
      searchMatches = [];
      return;
    }
    searching = true;
    try {
      const found = await searchDocumentRects(doc, term);
      searchMatches = found;
      noMatches = found.length === 0;
    } finally {
      searching = false;
    }
  }
  function clearSearch() {
    searchMatches = [];
    noMatches = false;
  }
  function redactAllMatches() {
    if (searchMatches.length === 0) return;
    // Each match rect already carries its exact term (see searchPageRects), so
    // verify picks it up from the rects, no separate bookkeeping to drift.
    commit([...rects, ...searchMatches]);
    searchMatches = [];
    searchTerm = '';
  }
  function applyToAllPages() {
    if (pageRects.length === 0) return;
    const additions: RedactionRect[] = [];
    for (let p = 1; p <= pageCount; p += 1) {
      if (p === currentPage) continue;
      for (const r of pageRects) additions.push({ ...r, page: p });
    }
    if (additions.length > 0) commit([...rects, ...additions]);
  }

  // Live preview while dragging a new box (fractions of the overlay).
  let drawing = $state(false);
  let preview = $state<RedactionRect | null>(null);
  let startPt = { x: 0, y: 0 };
  let kbAuthoring = $state(false);
  const KB_STEP = 0.02;
  // The redaction under the pointer, or under its own remove button, which then shows. Read
  // from the overlay because redactions take no pointer, so a new one can start on top of one.
  let hoveredRect = $state<RedactionRect | null>(null);

  function commit(next: RedactionRect[]) {
    history = commitHistory(history, next);
  }
  function deleteRect(target: RedactionRect) {
    commit(rects.filter((r) => r !== target));
  }

  // Clear every piece of per-document state. Called before loading a new file and on
  // reset, so stale search matches / rects / verify state from a previous document can
  // never be committed onto (or verified against) the next one.
  function clearTransientState() {
    docGeneration += 1;
    history = initHistory<RedactionRect[]>([]);
    thumbs = [];
    auditReport = null;
    auditFailed = false;
    searchMatches = [];
    searchTerm = '';
    noMatches = false;
    searching = false;
    drawing = false;
    kbAuthoring = false;
    preview = null;
    hoveredRect = null;
    verifyResult = null;
    pendingBytes = null;
    downloadedRects = null;
    errorMsg = '';
  }

  async function openFile(file: File) {
    status = 'loading';
    const previous = doc;
    doc = null;
    if (previous) void previous.loadingTask.destroy().catch(() => {}); // free the old pdf.js worker
    clearTransientState();
    const gen = docGeneration;
    try {
      const buf = await file.arrayBuffer();
      // loadPdf owns the copy it hands to the worker, so this buffer stays ours.
      pristine = buf;
      const opened = await loadPdf(buf);
      // The island was unmounted while the file opened, so nothing else will free this worker.
      if (gen !== docGeneration) {
        void opened.loadingTask.destroy().catch(() => {});
        return;
      }
      doc = opened;
      pageCount = doc.numPages;
      fileName = file.name;
      fileSize = file.size;
      currentPage = 1;
      status = 'ready';
      // A document is open, so a reload would lose it along with any boxes drawn
      // on it. Holds off a service-worker update until this page is idle again.
      markUnsaved('pdf-redact');
      void buildThumbs(doc);
      void runAudit();
    } catch (e) {
      if (gen !== docGeneration) return;
      status = 'error';
      errorMsg = e instanceof Error ? e.message : String(e);
    }
  }

  async function runAudit() {
    if (!doc || !pristine) return;
    const gen = docGeneration;
    try {
      const { auditDocument } = await import('@lib/pdf/audit');
      const report = await auditDocument(pristine, doc);
      if (gen === docGeneration) auditReport = report; // ignore a stale document's result
    } catch {
      // An audit that fell over must not look like an audit that found nothing:
      // no panel at all reads as "this file is fine", which is the opposite of
      // what a crash on a malformed file means.
      if (gen === docGeneration) auditFailed = true;
    }
  }

  async function buildThumbs(d: PDFDocumentProxy) {
    const gen = docGeneration;
    try {
      for (let n = 1; n <= d.numPages; n += 1) {
        const page = await d.getPage(n);
        if (gen !== docGeneration) return; // a newer file superseded this run
        const base = page.getViewport({ scale: 1 });
        const canvas = await renderPageToImageCanvas(page, 130 / base.width);
        if (gen !== docGeneration) return;
        thumbs = [...thumbs, { page: n, url: canvas.toDataURL('image/png') }];
      }
    } catch {
      // The doc was destroyed mid-thumbnail (a new file opened); stop quietly.
    }
  }

  function screenScale(): { zoom: number; dpr: number } {
    return {
      zoom: Math.max(1, window.visualViewport?.scale ?? 1),
      dpr: window.devicePixelRatio || 1,
    };
  }

  async function renderCurrent() {
    if (!doc || !pageCanvas || !viewerEl) return;
    const token = (renderToken += 1);
    const pageKey = `${docGeneration}:${currentPage}`;
    // A new page clears at once. The overlay already shows that page's redactions, and they
    // must never sit over the previous page's picture.
    if (pageKey !== shownPage) {
      pageRendered = false;
      shownPage = '';
      pageCanvas.getContext('2d')?.clearRect(0, 0, pageCanvas.width, pageCanvas.height);
    }
    // Cancel a render still in flight. Once finished, it would copy its older picture over
    // this one.
    renderTask?.cancel();
    renderTask = null;
    try {
      const page = await doc.getPage(currentPage);
      if (token !== renderToken) return; // a newer render superseded this one
      const target = Math.min(viewerEl.clientWidth, 900);
      renderFor = screenScale();
      const task = renderPageToCanvas(page, pageCanvas, target, renderFor.zoom);
      renderTask = task;
      await task.promise;
      if (token === renderToken) {
        shownPage = pageKey;
        pageRendered = true;
      }
    } catch {
      // A superseded or cancelled render (page/file changed, or the doc was
      // destroyed mid-render); ignore, the latest render wins.
    }
  }

  // Redactions live only in this tab; nothing is stored anywhere. Losing them to a
  // stray navigation means redoing the work on a document the user cared enough
  // about to redact. Not after a download of exactly this set, though: warning
  // about work the user just saved is how people learn to dismiss the prompt.
  // Identity comparison is enough because every commit makes a new array.
  const undownloaded = $derived(rects.length > 0 && rects !== downloadedRects);

  /** For the home: Back there leaves no page, so it raises no `beforeunload` and asks this. */
  export function holdsUndownloaded(): boolean {
    return undownloaded;
  }

  $effect(() => {
    if (!undownloaded) return;
    const warn = (e: BeforeUnloadEvent): void => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });

  // Re-render whenever the document or page changes (runs after DOM is ready).
  $effect(() => {
    void currentPage;
    if (status === 'ready') void renderCurrent();
  });

  // The canvas is sized once from the viewer's width and then carries explicit
  // pixel width *and* height. Narrow the window and `max-w-full` shrinks the width
  // while that inline height stays put, so the page renders squashed and the black
  // boxes visibly stop sitting over the content they cover. Re-fit on resize.
  $effect(() => {
    if (status !== 'ready' || !viewerEl) return;
    const el = viewerEl;
    let last = el.clientWidth;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === last) return; // height-only changes need no re-render
      last = el.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(() => void renderCurrent(), 100);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  });

  // Once a pinch or a browser zoom (Ctrl +) settles, draw the page again sharp. The on-screen
  // keyboard also resizes the visual viewport, which needs no render.
  $effect(() => {
    const vv = window.visualViewport;
    if (status !== 'ready' || !vv) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { zoom, dpr } = screenScale();
        if (zoom !== renderFor.zoom || dpr !== renderFor.dpr) {
          void renderCurrent();
        }
      }, 150);
    };
    vv.addEventListener('resize', onChange);
    return () => {
      clearTimeout(timer);
      vv.removeEventListener('resize', onChange);
    };
  });

  onMount(() => {
    if (file) void openFile(file);
  });

  // Back on the home unmounts the island. Free the pdf.js worker (and any render in flight),
  // including one for a file still opening, and drop the unsaved mark.
  onDestroy(() => {
    renderTask?.cancel();
    docGeneration += 1;
    if (doc) void doc.loadingTask.destroy().catch(() => {});
    clearUnsaved('pdf-redact');
  });

  // --- drawing rectangles on the overlay ---
  // Clamped because the pointer is captured, so a drag keeps reporting once it
  // leaves the page, and a box past the edge would cover nothing there.
  function fractionsFromEvent(e: PointerEvent) {
    const r = overlayEl!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return {
      x: clamp((e.clientX - r.left) / r.width),
      y: clamp((e.clientY - r.top) / r.height),
    };
  }
  // A second finger means a pinch or a two-finger pan, which the browser takes over
  // (touch-action: pinch-zoom), so the redaction the first finger started is dropped.
  function cancelDrag() {
    if (!drawing) return;
    drawing = false;
    preview = null;
  }
  function onPointerDown(e: PointerEvent) {
    if (!e.isPrimary) {
      cancelDrag();
      return;
    }
    if (!overlayEl || !pageRendered) return; // ignore drags before the page is drawn
    kbAuthoring = false; // a mouse drag cancels any in-progress keyboard box
    startPt = fractionsFromEvent(e);
    drawing = true;
    preview = { page: currentPage, x: startPt.x, y: startPt.y, w: 0, h: 0 };
    overlayEl.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent) {
    if (!overlayEl || !e.isPrimary) return;
    const p = fractionsFromEvent(e);
    if (!drawing) {
      hoveredRect =
        pageRects.findLast(
          (r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h
        ) ?? null;
      return;
    }
    preview = {
      page: currentPage,
      x: Math.min(startPt.x, p.x),
      y: Math.min(startPt.y, p.y),
      w: Math.abs(p.x - startPt.x),
      h: Math.abs(p.y - startPt.y),
    };
  }
  function onPointerUp() {
    if (!drawing) return;
    drawing = false;
    if (preview && preview.w > 0.005 && preview.h > 0.005) {
      commit([...rects, preview]);
    }
    preview = null;
  }

  // Keyboard authoring: focus the overlay, Enter starts a box, arrow keys move
  // it, Shift+arrow keys resize it, Enter places it, Escape cancels. Lets
  // keyboard and switch users redact scans, where the search path is disabled.
  function onOverlayKey(e: KeyboardEvent) {
    if (!pageRendered) return;
    if (!kbAuthoring) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        drawing = false;
        kbAuthoring = true;
        preview = { page: currentPage, x: 0.4, y: 0.45, w: 0.2, h: 0.1 };
      }
      return;
    }
    if (!preview) return;
    const p = preview;
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        kbAuthoring = false;
        preview = null;
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (p.w > 0.005 && p.h > 0.005) commit([...rects, p]);
        kbAuthoring = false;
        preview = null;
        break;
      case 'ArrowLeft':
        e.preventDefault();
        preview = e.shiftKey
          ? { ...p, w: Math.max(0.01, p.w - KB_STEP) }
          : { ...p, x: Math.max(0, p.x - KB_STEP) };
        break;
      case 'ArrowRight':
        e.preventDefault();
        preview = e.shiftKey
          ? { ...p, w: Math.min(1 - p.x, p.w + KB_STEP) }
          : { ...p, x: Math.min(1 - p.w, p.x + KB_STEP) };
        break;
      case 'ArrowUp':
        e.preventDefault();
        preview = e.shiftKey
          ? { ...p, h: Math.max(0.01, p.h - KB_STEP) }
          : { ...p, y: Math.max(0, p.y - KB_STEP) };
        break;
      case 'ArrowDown':
        e.preventDefault();
        preview = e.shiftKey
          ? { ...p, h: Math.min(1 - p.y, p.h + KB_STEP) }
          : { ...p, y: Math.min(1 - p.h, p.y + KB_STEP) };
        break;
    }
  }

  function goTo(n: number) {
    currentPage = Math.min(Math.max(1, n), pageCount);
  }

  let exporting = $state(false);
  let verifyResult = $state<VerifyReport | null>(null);
  let pendingBytes: Uint8Array | null = null;
  let returnFocusTo: HTMLElement | null = null;
  let exportStep = $state('');

  // Zero rects is a legitimate export: every page is copied and stripAll still
  // runs, which is exactly what a user whose problem is the audit panel wants.
  async function exportPdf() {
    if (!doc || !pristine || exporting) return;
    // Captured before the button disables itself: a focused element that becomes
    // disabled hands focus to <body>, so by the time the dialog opens there is
    // nothing sensible left for it to restore to on close.
    returnFocusTo = document.activeElement as HTMLElement | null;
    exporting = true;
    errorMsg = '';
    try {
      // pdf-lib is only needed once there is a document to work on, so it is
      // loaded here rather than shipped in the island's first chunk.
      const [{ exportRedactedPdf }, { verifyExport }] = await Promise.all([
        import('@lib/pdf/export'),
        import('@lib/pdf/verify'),
      ]);
      const bytes = await exportRedactedPdf(pristine, doc, rects, (done, total) => {
        exportStep = `page ${done} of ${total}`;
      });
      exportStep = 'verifying';
      pendingBytes = bytes;
      // Re-check that the text we actually covered is gone from the output, not
      // just that no structural leak vectors remain. Exact search terms travel
      // on the rects; hand-drawn boxes contribute the whole runs they cover.
      // Search terms are checked document-wide: search redacted every match, so a
      // survivor anywhere is a genuine failure. Text under a hand-drawn box is
      // page-local, so it is passed separately and reported as "also on page N".
      const rectTerms = [
        ...new Set(rects.map((r) => r.term).filter((t): t is string => Boolean(t))),
      ];
      const boxText = await collectRedactedText(doc, rects);
      // Pass the source doc + rects so verify also re-reads the output pixels and
      // proves each redaction actually landed black over its target.
      verifyResult = await verifyExport(bytes, rectTerms, { doc, rects }, boxText);
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e);
    } finally {
      exporting = false;
      exportStep = '';
    }
  }

  function confirmDownload() {
    if (pendingBytes) {
      downloadBytes(pendingBytes, redactedFileName(fileName), 'application/pdf');
      downloadedRects = rects;
    }
    closeVerify();
  }
  function closeVerify() {
    verifyResult = null;
    pendingBytes = null;
    returnFocusTo?.focus();
  }

  function reset() {
    const previous = doc;
    doc = null;
    if (previous) void previous.loadingTask.destroy().catch(() => {});
    pristine = null;
    clearTransientState();
    status = 'idle';
    fileName = '';
    fileSize = 0;
    pageCount = 0;
    currentPage = 1;
    clearUnsaved('pdf-redact');
  }

  const matchSummary = $derived(
    noMatches
      ? 'No matches found.'
      : searchMatches.length > 0
        ? `${searchMatches.length} ${searchMatches.length === 1 ? 'match' : 'matches'} found.`
        : ''
  );

  // Everything here happens asynchronously and is otherwise announced only by a
  // button label changing, which screen readers report unreliably. The region is
  // always mounted (one injected alongside its text is routinely missed) and the
  // ordering is most-urgent-first, so a single live area covers the whole flow.
  const liveStatus = $derived(
    status === 'loading'
      ? 'Opening file.'
      : exporting
        ? `Exporting redacted PDF, ${exportStep}.`
        : searching
          ? 'Searching.'
          : matchSummary
            ? matchSummary
            : kbAuthoring && preview
              ? `Redaction box at ${Math.round(preview.x * 100)} percent from left, ${Math.round(preview.y * 100)} percent from top, ${Math.round(preview.w * 100)} by ${Math.round(preview.h * 100)} percent.`
              : auditReport
                ? `Document ready, ${pageCount} pages, ${auditReport.findings.length} hidden items found.`
                : ''
  );
</script>

<div class="flex flex-col gap-3">
  <p class="sr-only" role="status" aria-live="polite">{liveStatus}</p>
  {#if status === 'idle' || status === 'error'}
    <DropZone
      error={status === 'error' ? errorMsg : ''}
      prompt="Drop a PDF to redact"
      accept="application/pdf"
      inputLabel="Choose a PDF file"
      validate={(file) =>
        // Some platforms hand over a PDF with an empty type, so fall back to the
        // extension. Anything else gets a visible reason rather than silence.
        file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
          ? undefined
          : `${file.name} is not a PDF.`}
      onFile={(file) => void openFile(file)}
      onReject={(reason) => {
        status = 'error';
        errorMsg = reason;
      }}
    />
  {:else if status === 'ready'}
    <div class="panel flex flex-wrap items-center gap-x-3 gap-y-2 p-2">
      <p class="min-w-0 px-2 py-3 wrap-break-word">
        <span class="font-mono text-sm font-bold">{fileName}</span>
        <span class="text-muted ml-1 inline-block text-[13px]">
          {pageCount} page{pageCount === 1 ? '' : 's'}, {formatBytes(fileSize)}
        </span>
      </p>
      <label for="redact-search" class="sr-only">Find text to redact</label>
      <input
        id="redact-search"
        bind:value={searchTerm}
        oninput={clearSearch}
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void runSearch();
          }
        }}
        type="search"
        disabled={!hasTextLayer}
        placeholder="Find text to redact across all pages…"
        aria-describedby={hasTextLayer ? undefined : 'no-text-layer-help'}
        class="field max-w-[340px] min-w-0 flex-[1_1_220px]"
      />
      <button
        type="button"
        class="btn btn-secondary font-bold"
        onclick={runSearch}
        disabled={searching || searchTerm.trim().length === 0 || !hasTextLayer}
      >
        {searching ? 'Searching…' : 'Find'}
      </button>
      {#if searchMatches.length > 0}
        <button
          type="button"
          class="btn border-sun bg-sun hover:border-sun-hover hover:bg-sun-hover font-bold"
          onclick={redactAllMatches}
        >
          Redact all {searchMatches.length}
        </button>
      {/if}
      {#if matchSummary}
        <p class="text-muted text-[13px]">{matchSummary}</p>
      {/if}
      <div class="grid w-full grid-cols-2 gap-2 md:ml-auto md:flex md:w-auto">
        <button
          type="button"
          class="btn btn-secondary"
          onclick={() => (history = undo(history))}
          disabled={!canUndo(history)}
        >
          Undo
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          onclick={() => (history = redo(history))}
          disabled={!canRedo(history)}
        >
          Redo
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          onclick={applyToAllPages}
          disabled={pageRects.length === 0}
          title="Copy this page's redaction boxes onto every page (repeating headers/footers)"
        >
          Apply page to all
        </button>
        <button type="button" class="btn btn-secondary" onclick={reset}>New file</button>
      </div>
      {#if auditReport && !hasTextLayer}
        <p id="no-text-layer-help" class="basis-full px-2 pb-2 text-[13px]">
          <b class="text-medium">This file has no text layer, so search can't find words.</b> Draw boxes
          to redact instead.
        </p>
      {/if}
    </div>

    <div
      class="grid gap-3 md:grid-cols-[108px_minmax(0,1fr)] xl:grid-cols-[108px_minmax(0,1fr)_440px]"
    >
      <PageThumbs {thumbs} {currentPage} onSelect={goTo} />

      <div class="bg-well min-w-0 rounded-[10px] p-4">
        <div bind:this={viewerEl} class="flex flex-col items-center gap-3">
          <div class="relative inline-block">
            <canvas bind:this={pageCanvas} class="ring-line block max-w-full ring-1"></canvas>
            <!-- Intentional: role="application" drawing surface with a documented keyboard model (see #redact-kb-help). -->
            <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
            <div
              bind:this={overlayEl}
              class="absolute inset-0 cursor-crosshair touch-pinch-zoom"
              data-page-ready={pageRendered}
              data-testid="redact-overlay"
              role="application"
              tabindex="0"
              aria-label="Redaction area"
              aria-describedby="redact-kb-help"
              onpointerdown={onPointerDown}
              onpointermove={onPointerMove}
              onpointerleave={() => (hoveredRect = null)}
              onpointerup={onPointerUp}
              onpointercancel={cancelDrag}
              onkeydown={onOverlayKey}
            ></div>
            <p id="redact-kb-help" class="sr-only">
              Press Enter to start a redaction box, arrow keys to move it, Shift plus arrow keys to
              resize it, Enter to place it, and Escape to cancel.
            </p>
            <!-- One positioned box, reused for committed rects, the drag preview, and
                 search-match previews; the only difference is the class and, for a
                 committed rect, the delete button rendered inside. -->
            {#snippet posBox(r: RedactionRect, cls: string, inner?: Snippet<[RedactionRect]>)}
              <div
                class={cls}
                style:left={`${r.x * 100}%`}
                style:top={`${r.y * 100}%`}
                style:width={`${r.w * 100}%`}
                style:height={`${r.h * 100}%`}
              >
                {#if inner}{@render inner(r)}{/if}
              </div>
            {/snippet}
            {#snippet deleteButton(r: RedactionRect)}
              <!-- Above its redaction, so it never covers what it removes. It takes the pointer only
                   while it shows, so a tap on a touch screen never hits a button nobody saw. -->
              <button
                class={[
                  'btn btn-secondary absolute right-0 bottom-full size-11 px-0 text-xl transition focus-visible:pointer-events-auto focus-visible:opacity-100',
                  r === hoveredRect ? 'pointer-events-auto opacity-100' : 'opacity-0',
                ]}
                onpointerenter={() => (hoveredRect = r)}
                onpointerleave={() => (hoveredRect = null)}
                onclick={(e) => {
                  e.stopPropagation();
                  deleteRect(r);
                }}
                aria-label="Remove redaction"
              >
                ×
              </button>
            {/snippet}
            <div class="pointer-events-none absolute inset-0">
              {#each pageRects as r (r)}
                {@render posBox(r, 'absolute bg-redact', deleteButton)}
              {/each}
              {#if preview}
                {@render posBox(preview, 'absolute border-2 border-redact')}
              {/if}
              <!-- Multiply keeps the glyphs under a match black and the paper around them the mark. -->
              {#each searchPreview as r, i (`s${i}`)}
                {@render posBox(r, 'absolute bg-mark mix-blend-multiply')}
              {/each}
            </div>
          </div>

          <div class="flex items-center gap-3 text-sm">
            <button
              type="button"
              class="btn btn-secondary"
              onclick={() => goTo(currentPage - 1)}
              disabled={currentPage <= 1}
            >
              Prev
            </button>
            <span class="font-mono">Page {currentPage} / {pageCount}</span>
            <button
              type="button"
              class="btn btn-secondary"
              onclick={() => goTo(currentPage + 1)}
              disabled={currentPage >= pageCount}
            >
              Next
            </button>
          </div>
          <!-- One finger draws here, so zooming and moving the page takes two. -->
          <p class="text-muted hidden text-center text-[13px] any-pointer-coarse:block">
            Two fingers to zoom and move.
          </p>
        </div>
      </div>

      <div class="panel col-span-full self-start overflow-hidden xl:col-span-1">
        {#if auditReport}
          <AuditPanel report={auditReport} />
        {:else if auditFailed}
          <p class="px-4 py-3 text-sm" role="alert">
            <b class="text-medium">
              Couldn't inspect this file for hidden data, so nothing is listed here.
            </b> That is not a clean bill of health: treat it as unknown, and read the verify dialog carefully
            before you download.
          </p>
        {/if}
        {#if pageRects.length > 0 || searchMatches.length > 0}
          <div class="flex flex-col gap-2 px-4 pt-4 text-[13px]">
            {#if pageRects.length > 0}
              <p class="flex items-center gap-3">
                <span class="bg-redact h-3 w-6 shrink-0" aria-hidden="true"></span>
                {pageRects.length}
                {pageRects.length === 1 ? 'box' : 'boxes'} placed on page {currentPage}
              </p>
            {/if}
            {#if searchMatches.length > 0}
              <p class="flex items-center gap-3">
                <span class="bg-mark h-3 w-6 shrink-0" aria-hidden="true"></span>
                {searchMatches.length}
                {searchMatches.length === 1 ? 'match' : 'matches'} for "{searchTerm.trim()}", not
                applied yet
              </p>
            {/if}
          </div>
        {/if}
        <div class="flex flex-col gap-2 p-4">
          <button
            type="button"
            class="btn btn-main min-h-12 px-4 text-[15px] font-bold"
            onclick={exportPdf}
            disabled={exporting}
            aria-describedby="verify-help"
          >
            {exporting ? `Exporting… ${exportStep}` : 'Verify before download'}
          </button>
          <p id="verify-help" class="text-muted text-center text-[13px]">
            Re-reads the output and lists anything still readable.
          </p>
          {#if errorMsg}
            <p class="text-high text-sm font-bold" role="alert">{errorMsg}</p>
          {/if}
        </div>
      </div>
    </div>
  {/if}

  {#if status === 'loading'}
    <p class="text-muted mt-4 text-center text-sm">Opening…</p>
  {/if}
</div>

<!-- Always mounted, contents gated: unmounting an open dialog would tear it out of
     the top layer without a close event, losing focus restoration. -->
<VerifyDialog report={verifyResult} onCancel={closeVerify} onDownload={confirmDownload} />
