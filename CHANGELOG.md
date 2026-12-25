# Changelog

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
