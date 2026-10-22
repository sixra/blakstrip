# blakstrip

Three tools that run in the browser and remove what a file is carrying. Nothing leaves the device,
and every tool re-reads the file it produced instead of asking to be believed.

## Tools and files

**Tool**:
One of the three things blakstrip does: Redact a PDF, Remove image metadata, Compress an image.
_Avoid_: app, card, feature

**Home**:
The page at the site root, where a file is dropped or chosen and the matching tool takes over.
_Avoid_: hub, landing page

**Mode**:
Which tool a file dropped on the home goes to: "Pick by file type", the default on every visit,
decided by the file's type, or one of the tools, chosen beforehand.
_Avoid_: filter, tab (the tab is only how a mode is picked)

**Photo question**:
The home asking whether a dropped photo should have its metadata removed or be compressed. Asked
every time in "Pick by file type", never in a tool's mode.
_Avoid_: chooser, picker

**Opened in place**:
A tool running on the home with the file dropped there, the address switched to the tool's own page.
The file exists only in memory, so a reload shows the tool page without it.
_Avoid_: redirected, routed

**Sample files**:
quarterly-report.pdf and holiday.jpg, which the tools read when the site is built so the pages can
show real results.
_Avoid_: demo files, fixtures

**Sample run**:
The home's replay of Remove image metadata on holiday.jpg: each finding marked, then barred, then
the re-read.
_Avoid_: demo, animation

## What a tool finds

**Finding**:
One thing a tool found in a file that says something about the person or was meant to stay hidden,
such as a location or an author's name.
_Avoid_: leak, issue, item

**Severity**:
How much a finding gives away: high or medium.
_Avoid_: risk, level

**Match**:
One place on a PDF page where a searched term occurs.
_Avoid_: hit, search result

**Redaction**:
An area of a PDF page the person chose to remove. In the download its content is destroyed, not
covered.
_Avoid_: box, cover, black-out

## What is left afterwards

**Re-read**:
A tool reading the file it just produced from scratch and listing what is still in it. "Verify" is
the PDF tool's name for its re-read.
_Avoid_: scan, check

**Removed**:
A finding the tool took out of the file.
_Avoid_: stripped, deleted

**Kept**:
Something left in a file on purpose because the picture needs it, such as the rotation tag.
_Avoid_: skipped, ignored

**Clean**:
What a file is when its re-read found nothing. Said only after a re-read.
_Avoid_: safe, sanitised

## Visual language

**Mark**:
A light yellow box sitting exactly on text: a finding or match still in the file, or the one word
meant to be read.
_Avoid_: highlight, chip, tag

**Bar**:
A solid black box that stands for content that is gone. It never carries readable text.
_Avoid_: black box, censor bar, strip
