# Changelog

## 1.0.25

- Fixed: a node growing down into the card on its left could be left on top of it.
- A final check separates any overlap the layout would have introduced; overlaps
  you drew yourself are left alone.
- A node widens to at most 1.5x the width you drew (was 2x), and repeated edits
  no longer widen it again.
- The card being typed in is never moved; the canvas is fitted when you finish.
- Editing a note refits the canvases that show it.
- A notice appears when a node reaches the height limit.

## 1.0.24

- New layout engine: a node that needs room moves only what is in its way.
  - Growing down pushes only the cards directly underneath (and what they would
    then hit). Cards under its neighbours stay where they are, so no empty bands
    open up across the canvas.
  - Widening pushes the cards to its right, and each pushed card takes its
    column with it, so columns stay straight.
  - Pushed cards keep the spacing they were drawn with (up to 3 gaps); wider
    gaps are free space and get used first.
  - It can also grow leftward into free space, unless its left edge lines up
    with another card.
  - Each option (current width, the width that keeps its proportions, the widest
    free width, the widest allowed) is tried on a copy and scored on how far other
    cards move, how much the canvas spreads, and how far the shape drifts.
- tests/bench: 10 reference canvases (kanban, grid, flowchart, mind map,
  timeline, nested groups, masonry, mosaic, sparse, the test canvas) with
  design-damage metrics; `npm run bench`. Against 1.0.23: nodes moved 65 -> 53,
  distance moved 17032 -> 9697 px, canvas growth 14.49 -> 14.19, no overlaps,
  column alignment broken in 4 pairs (row alignment is given up on purpose when
  a card below is pushed down).

## 1.0.23

- No more tall strips in a packed canvas: a node that needs room may now widen
  past its free space (up to twice its original width, within Max width), and
  the nodes to its right move over, the same way nodes below move down. Groups
  around it widen with it.
- The shape it aims for is its original proportions, kept between 0.6 and 1.8
  wide-to-tall; shape comes first, then the fewest pixels moved.
- A column now means three or more stacked notes with the same edge and width;
  two cards that only share the default width no longer lock each other.

## 1.0.22

- Opening a canvas fits it again even when the same file was open in that tab
  before, or was changed on disk or by sync (it used to wait for a text edit).
- A canvas that was not ready on open is retried instead of skipped, and nodes
  that could not be measured on the first pass get one more try.
- Faster: a node that needs to widen is measured at most 3 times (current width,
  the width that keeps its proportions, the widest allowed) instead of 6.

## 1.0.21

- New commands: "Fit selected nodes" and "Shrink selected nodes to fit their text"
  (makes stretched nodes only as tall as their text; nothing else moves). Both
  work while auto-fit is paused, and so does "Fit the whole canvas now" (renamed
  from "Run auto-fit on the active canvas now").
- Removed "Undo last auto-fit": the canvas's own Undo takes a fit back.
- Canvas commands show only while a canvas is open.

## 1.0.20

- Growth follows the canvas's own design instead of only getting taller: a node
  may widen into free space, and the width that keeps it closest to its original
  proportions wins. A node stacked in a column (same left edge and width as its
  neighbour) keeps its width so the column stays straight.

## 1.0.19

- "Row symmetry" is now "Match heights in a row" and is off by default: a node
  grows only as much as its own text needs, instead of stretching to the tallest
  node beside it. Existing installs are switched off once; turn it on in settings
  to get the old behaviour.

## 1.0.18

- New command "Pause or resume auto-fit": run it once to stop all automatic
  resizing, run it again to turn it back on (it fits the open canvas right away).
  It flips the same switch as the setting, so the choice survives a restart. Can
  be pinned to the mobile toolbar.

## 1.0.17

- Much faster: measurements are remembered between passes, so editing one node
  re-measures only that node instead of the whole canvas. Plain-text nodes are
  measured in about two frames instead of at least 300 ms; nodes with images,
  embeds, math or code blocks still wait until they settle. The memory is cleared
  when the theme or CSS changes.
- Typing in a number setting fits the canvas once, after you stop typing, not on
  every key.
- A gap or group margin of 0 is now respected (it used to fall back to 24).
- "Repair overlapping nodes" now also fixes small overlaps (less than the gap), and
  is bounded on very large canvases.
- Disabling the plugin while a pass is running no longer lets that pass resize nodes.
- Timers work in popout windows; measuring styles moved to styles.css; the
  version check no longer reads the browser's user agent.
- Tests rewritten for the current core (16 tests, `npm test`), and releases are now
  made by GitHub Actions after the tests pass.

## 1.0.15

- A node can no longer grow past its group. Its width stops at the group's inner
  edge, its left edge and its label stay inside, and when the text needs more
  width than the group allows the node takes the height instead - which is what
  the group's own growth is for.
- A node that already sticks out of its group (hand-made before the plugin ran)
  pulls the group around itself instead of being shrunk: the group grows left,
  right or up to take it in, and never shrinks.
- Groups are fitted innermost first, so a nested group is the right size before
  its parent is measured. A file or group node's label is drawn above its box, so
  a group leaves header room above one.
- The report names every node the group held back: "held inside their group (took
  height instead of width): <ids>", and the per-node row says "held by its group,
  grew down instead" or "widened to the group edge, then grew down".

## 1.0.14

- A canvas that moves while it is being measured no longer cancels the fit. That
  is normal on a phone - panning, zooming, a node settling - and it was throwing
  away a whole 14-second measurement, so nothing was ever written. The pass now
  plans again on the new state (twice at most) and then writes what it has.
- Nodes the user moved or resized during the measurement keep their change: only
  nodes that are still exactly as they were when they were planned are written.
  The report says how many were left alone and how many times it re-measured.
- The fit can no longer end with nothing written because the canvas moved.
- Unchanged: the measurement (text block plus the centring space Obsidian keeps
  above and below the text), the guard for a node being edited, the geometry, the
  single write and save, and the undo.

## 1.0.13

Fixes the under-measurement that let "already fits" be reported for nodes whose
text is visibly cut.

- The height a node needs now includes the space Obsidian keeps above and below a
  canvas text node's text. Its content sits between two spacers, each
  min(10% of the node's height - 3px, 16px), and a node shorter than its text plus
  both spacers clips. The shell was measuring the text block alone, so it was
  short by up to 32 px - about one line of Arabic text - on every node it looked
  at.
- The shell now carries the node's height as `--canvas-node-height`, which is the
  variable those spacers are sized from, and reads the text block from the
  markdown sizer itself rather than from the outer box.
- An empty node is reported as empty instead of as a 2 px size.
- The shell now renders with the node's own text direction (read from the node's
  content element when it is mounted, `auto` otherwise), so Arabic line breaking
  is measured as it is displayed instead of as left-to-right.
- The report now prints the shell's own font size, line height and text width,
  the text block height and the centring space separately, and the app's own
  render of the same node (its text height, its text width, its box height and
  its direction) so the two can be compared line by line.

## 1.0.12

- Fixed the guard that stopped every fit on the phone. It read `isEditing` as a
  bare property and tested every node type; on a device where a node reports it
  as a method (or where an image or link node carries one) the guard was true for
  ever and each pass ended in 0 ms with "a node was being edited". It now reads
  the value whether it is a boolean, a getter or a method, and only for text and
  markdown-note nodes, which are the only ones that can be edited.
- A node that really is being edited no longer stops the whole pass: it is left
  untouched and named in the report, and the rest of the canvas is still fitted.
  When the edit ends, one cheap check (which only reads the edit state, never
  measures) runs a full pass.
- The report keeps the last finished pass even if the canvas view is recreated,
  so "no fit has finished" no longer appears after switching files or tabs.
- The probe now picks a node whose content is really in the DOM, prefers a text
  node, and says how many of the canvas's nodes are mounted. It also prints, for
  the first nodes, what the edit guard sees (`isEditing=boolean (true)` /
  `isEditing=function (a function)`).
- The measure test now runs on a text node with real text, and prints how much
  markdown it measured.
- Obsidian app version on mobile: neither `app.version` nor the user agent has
  it, so it is read from the app's own Capacitor bridge (`App.getInfo()`), with
  `app.version`, `app.manifest.version` and the user agent as fallbacks.
- Opening a canvas no longer gives up silently: if the canvas object is not built
  yet the wait is guarded (it used to throw and never try that view again), the
  view is only marked as handled once the canvas is usable, and a canvas that is
  still not ready after 10 s is recorded as skipped with that reason.

## 1.0.11

Diagnostics only. The fitting code is unchanged from 1.0.10.

- The report can no longer confuse "the fit ran and wrote nothing" with "the fit
  never ran". It now opens with the plugin version, the Obsidian app version on
  its own line (not only the API version), the platform (mobile or desktop), the
  time the plugin loaded, how many fit attempts there were, and the last attempt
  with its time, outcome (WROTE / RAN / SKIPPED / FAILED), reason, duration and
  file.
- A pass that stops early now records why: no canvas object, the pane has no
  width yet, no nodes loaded, a node was being edited, the canvas changed while
  measuring, or the plugin is switched off.
- A pass that throws records the error instead of failing silently.
- Hooking the canvas save (used to notice text edits) is now guarded: if the
  canvas will not take the hook, the reason is recorded and the fit still runs.
  Before, an exception there meant no fit ran at all and nothing was reported.
- New live probe in the report: how many nodes the canvas has, the pane width,
  which of the canvas/markdown class names exist in this app and how many of
  each, the real class chain of one text node, and a live measurement of that
  node (its height at its current width, or COULD NOT BE MEASURED with the
  shell height, content height, rendered block count and markdown length).
- "Run auto-fit on the active canvas now" says which case it hit: nodes resized,
  everything already fits, or the fit did not run and why.

## 1.0.10

This release throws away the old measurement code and rebuilds the core on a
different principle: a node's needed size is computed from its markdown, never
read back from the node itself.

- Measurement: the node's markdown is rendered into a copy of a canvas node that
  sits off-screen at a candidate width, and that copy's height is read. The live
  node is never used as its own measuring stick, so a node can no longer feed its
  own size back into the next measurement.
- One pass per canvas open: measure every note, work out the whole layout on
  plain data, then write the result once and save once. There is no retry ladder
  and no DOM observer.
- Idempotent: a node that already fits is not touched at all (4 px tolerance), so
  running a second pass writes nothing. A pass that writes nothing leaves the
  canvas and its undo history alone.
- Rows for symmetry are decided from the layout as it was before the pass, so a
  node that grows tall in the middle of a pass cannot merge two rows.
- Group growth: a node first grows into the free space below it, then widens into
  free space to its right (up to the max width), and only then inserts a
  horizontal strip at its bottom edge. The strip pushes everything below it down
  and stretches every group that crosses that line, so nothing overlaps and no
  node leaves its group.
- Long unbreakable text (URLs, file names) is handled by widening the node until
  the token fits. If it cannot fit under the max width, the node keeps its width
  and the report says which nodes are still too narrow.
- One undo step per pass: the writes are followed by a single save and then a
  forced flush of Obsidian's debounced canvas history push, so one undo puts the
  whole pass back. A fresh canvas with no history entry gets its pre-edit state
  pushed first, or its first edit would not be undoable.
- Commands: **Show last auto-fit report** (per node: needed size, size before,
  size after, what step did it), **Run auto-fit on the active canvas now**,
  **Undo last auto-fit on this canvas**, and **Repair overlapping nodes on this
  canvas** for overlaps that were already there before the plugin ran.
- Removed: the importData wrapper, the retry delays, the DOM observer, the write
  budget, the three-times ceiling and the session size table.

## 1.0.9


- Width no longer grows without limit. The natural width was read from the
  node's own box, so a wide box reported itself as needing to be wider. Width
  and height are now measured on a detached copy of the content: the text on
  one line with no wrapping for the width, and the height the text needs when
  wrapped at the chosen width. The box a node has can no longer feed back into
  its own measurement.
- A fit is a fixed point: applying the same fit twice writes nothing the second
  time.
- A fit never shrinks a node, never passes the max width or max height, and
  never grows a node past three times the size it had when the canvas opened.
- A node written five times in one session is skipped and reported as capped.
- Removed the DOM observer that turned the plugin's own writes into more passes.
- A fit that cannot be made clean is reverted for the nodes it wrote, and that
  canvas is left alone for a minute instead of fitting and reverting in a loop.
- The report now shows how many nodes were written and which ones were capped.

## 1.0.8

- Fix: the "already fitted" record no longer skips measurement. Every text and
  note node is measured on every pass, and a node is only left alone when its
  own measurement says nothing overflows. This is why nodes with clipped text
  kept reporting "text unchanged" and were never fixed.
- Fix: measurement now waits for the text to exist. Retries at 0.1, 0.3, 0.6,
  1, 1.5, 2.5, 4 and 6 seconds, stopping at the first pass where every text node
  is measurable, plus a pass whenever the canvas DOM changes, so a canvas that
  renders late (a phone taking about a second) is still fitted.
- The report now says, per node, on which attempt it was measured.
- Overflow under 4px counts as fitting, so rounding cannot add padding twice.
- The report's summary now says which pass did the fitting, and whether it was the
  open pass or a later one.

## 1.0.7

- Fix: the commands were registered with a checkCallback that said no when no
  canvas was ready, and Obsidian hides a command from the palette in that case,
  so "Show last auto-fit report" was invisible. All three commands now register
  with a plain callback and always appear.
- "Show last auto-fit report" says so plainly when nothing has run yet instead
  of disappearing.
- "Undo last auto-fit on this canvas" says when there is nothing to undo.
- Still a diagnostic build: fitting behaviour is unchanged from 1.0.5.

## 1.0.6

Diagnostic build. No behaviour change: nothing about fitting, widening or
separation is different from 1.0.5.

- New command "Show last auto-fit report": a panel listing every node on the
  canvas with its type, whether it was fitted or skipped, the reason when it was
  skipped, the size and position before and after, plus a summary line (nodes
  found, fitted, skipped), how many passes ran and why, how long the first
  measurable content took to appear, and how many overlapping pairs each verify
  round found.
- The same pass information is logged to the developer console.

## 1.0.5

- A fit can no longer leave a damaged canvas. Before writing, the plugin keeps a
  snapshot; after writing it re-reads what Obsidian actually stored and, if any
  two boxes still intersect, it puts the whole canvas back and says so once.
- Separation now keeps sweeping until a sweep changes nothing, bounded by the
  number of boxes instead of a fixed guess, so crowded canvases converge.
- New command: "Undo last auto-fit on this canvas" - restores the exact sizes
  and positions from before the last fit, without relying on Obsidian's undo.
- Clipped Arabic text: scrollWidth does not see overflow on the left in RTL, so
  the plugin now also compares the inner boxes with the content box.

## 1.0.4

- No clipped text. After fitting, the plugin compares the content's scrollWidth
  with its clientWidth; anything still running past the edge gets more width,
  up to the max width. A node that is still clipped at the cap counts as
  unfitted and is never recorded as done.
- Long unbreakable runs (file names, URLs, code tokens) are allowed to wrap
  inside the node instead of being cut off, via styles.css.

## 1.0.3

- Width: a node now takes the narrowest width that shows its text on one line,
  capped at the max width, and then the height for that width. Long paragraphs
  get wider instead of taller; at the cap they wrap and grow in height.
- Neighbours move aside sideways when a node widens, so rows stay rows.
- No overlaps: after writing a fit the plugin re-reads the canvas, finds any
  pair of boxes still intersecting (Obsidian can nudge positions), and pulls
  them apart again, up to three rounds.

## 1.0.2

- Fix: opening a canvas now fits it. The open pass ran once, 250 ms after the
  view appeared, often before Obsidian had rendered the node contents, and
  nothing tried again. It now retries a few times (0.15s, 0.9s, 2.2s, 4.5s) and
  also reacts to file-open.
- Fix: the "already fitted" record is keyed to the node's text only, and a node
  whose size differs from the recorded one counts as unfitted, so a stale record
  can no longer block a real fit.
- Note nodes are re-checked on each pass, because their text lives in a file the
  canvas data does not carry.

## 1.0.1

- Fix: a node could keep growing by the padding amount on every pass, because the
  height was measured as "content + chrome + padding" even when the text already
  fit. It now grows only by the amount the text actually overflows.
- Fix: the plugin's own resize no longer schedules another pass.
- Fix: a node whose text has not changed since its last fit is never measured
  again, so a canvas cannot drift.
- Added a hard height ceiling (4000px, setting: max height).

## 1.0.0

- First release.
- Nodes grow to fit their text, in height and width.
- Row symmetry, with its own switch.
- Groups grow around their children, recursively.
- Overlaps resolved by moving neighbours.
- Grow-only sizing: a hand-sized node never shrinks.
- Images, PDFs, web and audio nodes untouched.
- One undo reverts a fit.
- Runs by itself on every canvas, on open and after an edit.
