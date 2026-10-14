# A file dropped on the home opens its tool in place and stays in memory

The home sends a dropped file to its tool by loading that tool into the home page itself, with the
file held only in memory, and switches the address to the tool's URL with `history.pushState`. The
obvious route, storing the file in IndexedDB and navigating to the tool page, was rejected: never
writing a person's file anywhere, their own browser storage included, is the guarantee blakstrip is
built on, and with `connect-src 'none'` a navigation has no other way to carry the file.

## Consequences

- Each tool page's intro and "How it works" come from one component per tool, which the tool page
  renders as static HTML and the home loads with the tool's code on a drop, so the view after a drop
  matches what a reload of the tool's URL shows, minus the file, and the home's first load carries none
  of it. (Amended 2026-10-10: the first version shipped them on the home as inert templates, which would
  have spent most of the html size budget's 3.2 KB of headroom.)
- Back returns to the idle home and drops the file, as leaving a tool page does; Forward and reload land
  on the tool page without it. The photo question gets no history entry. While the redactor holds
  redactions not yet downloaded, Back asks first, as leaving its page does today through the browser's
  prompt. (Amended 2026-10-10: the first version said leaving never asked.)
- Tool code loads only when a file is dropped, so the home's first load stays as light as today's.
