# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **HSTS preload**: the `Strict-Transport-Security` header carries `preload`, so blakstrip.com can
  join the HTTPS-only list built into browsers. Once it is on that list, even a first visit never
  goes over plain HTTP.

### Changed

- **Palette**: every page takes the redesign's colours: a cooler grey page, darker hairlines, a new
  ink and muted grey, and status boxes on white instead of green, amber or red tints. The browser
  bar and the installed app take the new page grey, `#e8e9ec`.
- **Type**: text is set in Atkinson Hyperlegible Next and data in Atkinson Hyperlegible Mono. Both
  are served from blakstrip.com itself and kept for offline use, so loading a page still asks no
  other site for anything. Names with Central European or Turkish letters (ł, č, ğ) stay in the
  same typeface.
- **Page frame**: the header is a white bar with the tool links beside the wordmark, and on a phone
  the links take a row of their own so none is cut off. The tool you are on is bold over a yellow
  line, Install app is a button instead of shimmering text, and links show a light yellow mark on
  hover. Pages use the window's width up to 1392px, and every link and control shows the same dark
  focus ring.
- **Drop zone**: each tool page waits for a file in a white box with a dashed edge, the tool's line
  and one dark button named for what it takes: "Choose a PDF file", "Choose a photo", "Choose a
  picture". The box turns grey with a dark edge while a file is over it. Only the button opens the
  file picker; a file dropped anywhere on the box still opens.
- **Findings**: Redact a PDF and Remove image metadata list what a file is carrying the same way:
  each finding's severity as a word, then the text read from the file on a light yellow mark with
  "found". After "Remove all of it", each value becomes a black bar marked "removed", and anything
  the re-read still finds stays off that list. Sentences of our own, such as what a serial number
  gives away, are never marked.
- **Remove image metadata**: the page is headed "Remove image metadata" instead of a slogan in white
  on a black bar. An open photo gets a panel with its name, format and size, the picture fitted in a
  grey well, and beside it on a wide screen a white panel that lists what the photo carries, removes
  it and reports the re-read; on a phone the list comes first, then the photo, then the button.
  "What this removes" runs four across on a wide screen.
- **Compress an image**: the page is headed "Compress an image" and takes the same layout as Remove
  image metadata. The preview opens on the whole picture, fitted to the space; "Show at full size"
  switches to the 1:1 view you can pan around, and "Compare with original" swaps in the original in
  either view and keeps its name. The presets are three rows with the pressed one dark, the saving
  is in bold instead of green, and the AVIF note is plain text because that file is not re-read.
  While a new compression runs, "Download the smaller file" and the last result's numbers turn grey.
- **Redact a PDF**: the page is headed "Redact a PDF" instead of a two-line slogan. An open PDF gets
  one panel with its name, page count and size, the search, a yellow "Redact all N" with the number
  of matches found, then Undo, Redo, Apply page to all and New file, two by two on a phone. The page
  thumbnails run beside the page (above it on a phone), the current one ringed in yellow. A white
  panel, beside the page on a wide screen and under it otherwise, lists what the file is hiding,
  counts the boxes placed on the page shown and the matches not yet applied, and offers "Verify
  before download", which replaces "Export" and "Strip metadata".
- **Redact a PDF, on the page**: black now means a redaction and nothing else. A search's matches
  are marked in light yellow with their words still black on it, the page sits flat inside a thin
  grey edge, and a redaction being drawn is a black outline instead of a grey fill.
  Hovering a redaction, or reaching it with Tab, shows a white × button named Remove redaction just
  above it, so it never covers what it removes. It can only be pressed while it shows, so a tap on a
  touch screen never hits it unseen; Undo takes a redaction back there. The verify dialog states its
  verdict in bold: green when the file is clean, red for what is still readable, amber for words
  left on a page you did not redact. Its note on what the re-read covers is grey instead of amber,
  and Cancel and the download button are larger.
- **Home**: the home is a drop zone headed "Nothing leaves your device.", with "Nothing" in light
  yellow. Tabs on its top edge pick the mode: "Pick by file type", chosen on every visit, then one
  per tool, each changing the zone's line, its hint and the files "Choose a file" offers. Inside the
  zone a sample run replays Remove image metadata on holiday.jpg once and stops on "0 remaining",
  or shows that end at once if you prefer reduced motion. Beside the zone, "Why it is safe" says how
  to check that nothing is uploaded; below it, a table lists every finding each tool made in the
  sample files and the sizes the compressor reached, row by row on a phone. The cards, the line
  above the heading and "Verify it yourself" are gone.
- **Home, a file dropped or chosen**: the file opens its tool right there, picked from what the
  file is, never its name. In "Pick by file type" and "Redact a PDF" a PDF opens Redact a PDF, and
  in a photo tool's mode a photo opens that tool. The address becomes the tool's own and the page
  shows what the tool's page shows, with the file open. Back returns to the home in the mode you
  chose, without the file. Forward shows the tool waiting for a file, and a reload loads the
  tool's page. A file the mode cannot open gets a red line under the zone that says why. The file
  is held in memory only. The home fetches a tool only to open it, and the photo engine only to
  check a file that might be a photo.
- **Home, a photo in "Pick by file type"**: the zone asks "What do you want to do with this
  photo?" under a row with the photo's thumbnail, its name, format and size, and "Open another".
  "Remove image metadata" and "Compress an image" each open that tool right there with the photo.
  Opened in a new tab, they open the tool's page without it. The question adds no step to the
  browser's history, so Back from the tool returns to the home. "Open another" or another mode lets
  the photo go, and a new file dropped on the question is checked again.
- **Home, Back from a PDF with boxes not downloaded**: Back asks "Leave this PDF?" before it drops
  the work, as leaving Redact a PDF's own page already did. "Stay" keeps the PDF and its boxes,
  and so do Escape and Forward. "Leave" returns to the home. Once the boxes are downloaded, and
  from a photo tool, Back goes straight home.
- **Wordmark**: the header draws the name in the site's own type: the dark logo square with its
  white "b", then "blak", then "strip" on a light yellow mark. Hovering it, or reaching it with Tab,
  turns "strip" into a solid black bar, so the name shows what the site does.
- **Icons and link preview**: the tab icon and the installed app's icon are a dark "b" on a yellow
  square, readable at tab size. On Android the icon fills the launcher's shape without cutting the
  "b". A link to blakstrip shown in a chat or a post shows the new wordmark and its lines in the
  site's own type and colours.
- **Dependencies**: moved to pnpm 12.26.0 and updated every dependency, `@vite-pwa/astro` to 2.
  TypeScript stays on 6 until `typescript-eslint` supports 7. An installed app moves to the new
  service worker through the usual update notice.

### Removed

- **Footer credit**: the footer no longer links to sixra.dev. Source on GitHub is its only link.

## [2.2.0] - 2026-10-08

Redaction now covers text it used to miss, rotated or wrapped onto the next line, and verify stops
raising false alarms over neighbouring lines and names inside longer ones. The photo tools keep what
a picture needs to look right and drop a thumbnail that used to slip through, and a mistyped address
gets a page that says so.

### Added

- **Releasing**: cutting a release is now `node scripts/release-prepare.mjs X.Y.Z`, then merging the
  pull request it leads to. Landing a new version on `main` tags the commit and publishes the
  GitHub Release, using that version's `CHANGELOG.md` section as the notes. v2.1.0 shipped with its
  tag forgotten, then tagged by hand three minutes later at a commit carrying a change its entry did
  not describe. The tag is no longer a step anyone can skip: it follows from the version, and the
  notes are no longer retyped from the changelog.
- **Not found page**: an address that does not exist says so. Without a `404.html`, Cloudflare Pages
  treats the site as a single-page app and answers every path with the home page, so a mistyped
  link looked like it had worked. The page is kept out of search results and the sitemap.
- **CI**: a pull request whose version has no notes in `CHANGELOG.md` fails its checks. The release
  workflow only reads them after the merge, where a missing section can do nothing but fail the
  release.
- **Compress**: an animated PNG or WebP is flagged as animated, because the compressed file keeps
  only its first frame. It used to come out still with no word of warning.

### Changed

- **Releasing**: the version comes from a person rather than from commit subjects. Nothing in this
  repository's history has ever carried a `!` or a `BREAKING CHANGE:` footer, including the commits
  that shipped 2.0.0's breaking change, so a tool reading them would have called it a minor.
- Bumped Astro, `@astrojs/sitemap`, `@types/node`, `globals` and `typescript-eslint` within their
  existing minor and patch ranges.
- Moved to pnpm 12.6.0 and updated every dependency, crossing majors for Vitest 5 and
  `prettier-plugin-astro` 1, which reformats the `.astro` files without changing the rendered
  pages. TypeScript stays on 6 until `typescript-eslint` and `@astrojs/check` support 7.

### Fixed

- **Rotated text is covered.** A term drawn on a rotated baseline, such as a sideways table or a
  vertical column header, got a horizontal box beside its glyphs, and verify still called the export
  clean. Boxes now follow the run's own baseline, and verify no longer flags a search for part of a
  rotated line as uncovered.
- **A name wrapped across two lines is found and checked.** Search missed "John" at the end of one
  line and "Smith" at the start of the next, and verify passed an export where the name survived
  that way. Both now read a line break as a space.
- **Compress**: a re-encode that failed left the previous result downloadable under the new
  format's name and type, so a JPEG could be saved as `.avif`. The download now takes its name from
  the file it actually holds, and the error is announced to screen readers.
- **A box dragged past the page edge no longer fails verify.** The box ran off the page, and the
  pixel check read the columns beyond the edge from the next row of the page, ink the box was never
  over. The box now stops at the edge, and the check samples only the page.
- **Neighbouring lines no longer count as boxed text.** A box over one line of single-spaced text
  grazed the lines above and below it, so a label such as "Account holder:" repeated elsewhere was
  reported as redacted text that survived. A line now counts only when a box covers at least half
  its height.
- **Compress**: choosing AVIF without a connection showed the browser's raw "Failed to fetch
  dynamically imported module" with a script address. It now says the encoder downloads on first
  use and needs a connection, and to reload the page if you are online.
- **Compress**: a transparent PNG or WebP saved as JPEG came out black wherever it was clear. JPEG
  has no transparency, so the picture is now put on white first.
- **Photos**: one damaged field anywhere in a JPEG's EXIF block, such as a GPS coordinate of the
  wrong type, cost the photo its rotation, so it was saved sideways. The rotation is now read on its
  own.
- **Photos**: an HDR PNG lost its colour space and brightness information (`cICP`, `mDCV` and
  `cLLI`), so it displayed with the wrong colours and contrast after the strip. They describe how to
  show the picture and identify nobody, so they are kept with the other colour chunks.
- **Photos**: a thumbnail stored in a JPEG's JFIF header survived the strip. It holds raw pixels of
  the photo, possibly from before it was cropped. The header is kept and the thumbnail dropped.
- **Install**: iPads never saw the "Add to Home Screen" hint. Since iPadOS 13 Safari reports itself
  as a Mac, so the iPad is now recognised by its touch screen as well.
- **Verify**: a redacted name no longer counts as leaked because it starts a longer accented word,
  such as "Ana" inside "Anaïs".
- **Photos**: dropping a second picture while the first was still being read could leave the tool
  showing whichever finished reading last rather than the one dropped last. In the compressor too,
  a first picture that failed to read could replace the second one with its error.

## [2.1.0] - 2026-09-12

Compression becomes a tool of its own instead of a panel nobody could find, and the home page leads
with what the tools do rather than what they promise not to.

### Added

- **Compress**: a third tool at `/image-compress`. Drop in a JPEG, PNG or WebP and make it smaller
  without it leaving the machine: three presets or your own quality, PNG effort and cap on the
  longest side, output as JPEG, PNG, WebP or AVIF, and both versions at full size to pan around
  before you keep either. The input is not stripped first, because encoding from raw pixels leaves
  metadata nowhere to survive, and the output is re-read to show that it did not.
- **Hub**: the compressor's card shows what each preset actually did to the sample photo, before and
  after. Those sizes cannot be produced during the build, because the encode path needs browser APIs
  Node does not have, so they are measured by the real codecs in a browser test and committed. A
  codec change that moves them turns that test red instead of quietly changing the card.

### Changed

- **Photos**: the tool is now called "Remove image metadata". It sat next to "Compress an image"
  with a different noun and a verb that is jargon off this site. The route is unchanged.
- **Photos**: compression is no longer embedded at the end of the strip, and the page links to the
  compressor instead. The strip island stops shipping the codecs with it, going from 27.7 KB to
  4.9 KB.
- **Sample photo**: it was a flat fill at quality 82, which compresses to nothing and made the
  best-quality preset produce a _larger_ file. It now has photographic content, so the sizes on the
  hub mean something.
- **Social card**: names all three tools.
- **Home page**: it opened on the guarantee, so someone arriving from a search read a privacy
  slogan and had to reach the cards to learn what the site was for. The three jobs are now the
  first line, the headline stays, and the contrast with the hosted alternatives follows it. The
  page title follows the pattern the tool pages use instead of leading with the brand.
- **Home page**: the cards were one unlabelled link each, so a screen reader announced the heading,
  the pitch, the meta line and five rows of evidence as a single link name. Each is now named after
  its tool. Severity was carried by dot colour alone and now has text, the PDF card admits the
  three findings it is not showing, and the section holding the cards has a heading of its own
  rather than a landmark name that collided with the navigation's.
- **Home page**: the card rows shared a line at widths where the card was never wide enough, so the
  coordinates and savings were being truncated. They share a line only while the card is full
  width, and the grid goes from one column to three so no card is ever left alone on a row.
- **Home page**: the heading over the cards is no longer shown. It repeated what the cards say, and
  stays in the markup only to give them a level to sit under and to name the region.

## [2.0.0] - 2026-08-08

blakstrip is now two tools. Photos join PDFs: see what a picture is carrying, remove it without
touching a single pixel, and check the result. The home page became a hub, and the redactor moved to
its own page at `/pdf-redact`.

### Added

- **Photos**: a second tool at `/media-strip`. It audits a JPEG, PNG or WebP for what it is carrying
  (GPS location, camera make and serial, timestamps, hidden preview images, XMP and IPTC), strips it
  losslessly by rewriting the container so the image is never re-encoded, then re-inspects its own
  output and shows you the result. Same audit, strip, verify shape the redactor uses.
- **Photos**: optional compression, in the browser, through MozJPEG, libwebp, OxiPNG and AVIF. Three
  presets, an effort dial, a dimension cap, and a full-size before-and-after view you can pan to
  look for artefacts. Codecs are inlined as wasm rather than fetched at runtime, so the
  `connect-src 'none'` guarantee still holds while they run. AVIF is the exception: its chunk is
  large enough to be loaded on demand and left out of the precache, so offline AVIF works only
  after one online use. Every other format is offline from install.
- **Site**: `/` is a hub for both tools, each tool has a page that explains it, and a tools registry
  feeds the nav, the hub, the sitemap and the structured data from one list.
- **Security headers**: HSTS, `Cross-Origin-Opener-Policy`, a deny-by-default `Permissions-Policy`,
  `Referrer-Policy: no-referrer`, `X-Frame-Options` and `nosniff`.
- **PDF redactor**: export progress (`page n of m`, then verifying) and a yield between pages, so a
  long export no longer looks like a frozen tab.
- **PDF redactor**: export with no redactions, for cleaning metadata alone.
- **PDF redactor**: text that a box covered on its own page but that is still readable elsewhere is
  reported as its own category, naming the pages, rather than as an undifferentiated leak.
- A response-header CSP over `/_astro/*` and `/sw.js`, so the no-egress guarantee reaches the worker
  that parses the document rather than only the page.
- A `Limitations` section in the README and SECURITY.md covering EXIF inside images, layered PDFs
  and encrypted files.
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `RELEASING.md`, issue and PR templates, and Dependabot.

### Changed

- **Breaking**: `/` no longer opens the PDF redactor. It is a hub for both tools, and the redactor
  lives at `/pdf-redact`. A bookmark to the old home page still resolves, but lands on the hub.
- **Structured data**: each tool has its own `WebApplication` entity pointing back at one `WebSite`.
  All pages previously shared a single `@id`, which asserted that the photo tool and the redactor
  were the same program.
- **PDF redactor**: the verify dialog is a native `<dialog>`; the previous hand-rolled focus trap
  leaked out of the modal on the first Shift+Tab. The download button now reads "Download anyway"
  when the output is not clean, and SECURITY.md no longer claims the download is blocked.
- **PDF redactor**: async status (opening, searching, matches, export, errors) is announced to
  screen readers.
- **PDF redactor**: the pdf writer loads only once a document is open, roughly halving the
  first-load JavaScript.
- CI pins actions to commit SHAs, runs with `contents: read`, and caches Playwright browsers.
- `_headers` now sets caching as well as security: a year on the content-hashed `/_astro/*` assets
  (which is where the ~1.3 MB pdf.js worker lives) and always-revalidate on `/sw.js`, whose precache
  manifest would otherwise pin an entire stale build offline.
- Tooling configs are inlined into the repo and the `@sixra/devkit` dependency is gone, so auditing
  how this site is built no longer means trusting a separate shared-config package.
- The toolchain moved to Node 24.

### Fixed

- **Installed apps could never update.** The service worker waited forever behind the old one, so
  anyone who installed the app stayed on the version they installed. A new worker now takes over,
  and a page holding an open file asks before it reloads rather than discarding your work.
- **Offline actually works.** The pdf.js worker ships as `.mjs` and was missing from the service
  worker's precache list, so the installed app rendered but could not open a PDF without a network.
- **Optional-content layers are no longer certified clean.** `/OCProperties` lives on the catalog
  and does not survive `copyPages`, so re-inspecting the export found nothing while the layer
  content itself remained on copied pages. Detection now looks for the layer objects.
- **A malformed PDF no longer blanks the audit.** A present-but-wrong-typed `/Type` made
  `inspectStructure` throw, and the panel simply did not render, showing no warnings on exactly the
  files most likely to be hiding something.
- The pixel-coverage backstop now fails closed on a raster mismatch, flags large-area leaks by
  absolute pixel count as well as by fraction, and counts light-grey ink as content.
- Vertical text runs are over-covered like right-to-left ones instead of being measured
  left-to-right.
- Hyperlinks are reported separately from annotations that can conceal content, and annotations
  written directly into a page's `/Annots` array are no longer missed.
- The page canvas re-fits when the viewport resizes instead of rendering distorted.
- Dropping an unsupported file gives a reason instead of doing nothing.
- The header wordmark is no longer encoded lossily, which was leaving the logo visibly blurred.

## [1.0.0] - 2026-07-30

First stable release. blakstrip redacts PDFs entirely in the browser: redacted pages are rasterized
so removed content is gone rather than covered, hidden metadata is stripped, and the output is
re-verified before you can download it. No file ever leaves your device.

### Added

- **Rasterizing redaction**: pages you redact are flattened to an image with the black boxes burned
  into the pixels, so the underlying text and vectors are removed rather than hidden. Untouched
  pages are copied verbatim and keep selectable text.
- **Audit on load**: enumerates leak vectors (metadata, XMP, annotations, form values, attachments,
  embedded JavaScript) and flags scanned pages.
- **Verify on export**: re-opens the output and checks for recoverable text, surviving structure,
  and a pixel-coverage backstop before allowing the download.
- **Metadata stripping**: clears document and embedded metadata, then mark-sweep garbage-collects
  the orphaned objects.
- **No network egress**: a strict `connect-src 'none'` Content-Security-Policy in production, plus
  offline PWA support.

<!-- On release, update these refs and add the new version. See RELEASING.md. -->

[Unreleased]: https://github.com/sixra/blakstrip/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/sixra/blakstrip/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/sixra/blakstrip/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/sixra/blakstrip/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/sixra/blakstrip/releases/tag/v1.0.0
