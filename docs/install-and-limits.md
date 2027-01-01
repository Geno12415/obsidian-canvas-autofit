# Canvas Auto-Fit — install and limits

## Install through BRAT (the same way as the reading-rail plugin)

1. Obsidian → Settings → Community plugins → make sure BRAT is installed and enabled.
2. Settings → BRAT → **Add beta plugin**.
3. Repository: `Geno12415/obsidian-canvas-autofit`
4. Add, then enable **Canvas Auto-Fit** under Settings → Community plugins.
5. Open any canvas. No command to run.

BRAT reads the plugin straight from the repository, so every update is just
"Check for updates" in BRAT. There is no release to download.

## The old plugin

Disable **Node Auto Resize** before using this one. Both react to the same edit
and would resize the same node twice, and the old one only fits the node you are
typing in.

## Settings

- **Auto-fit canvas nodes** — the main switch, on by default.
- **Match heights in a row** — off by default: each node keeps its own content height.
- **Widest a node may grow** — 640 by default.
- **Space between nodes** — 24 by default.
- **Margin inside groups** — 24 by default.

## What it will not do

- It never shrinks a node. A node you sized by hand stays that size.
- It never changes text or a file on disk. Only a node's size and position.
- Images, PDFs, web links and audio nodes keep their size. They can still be
  moved aside when a text node grows into them, because nothing is allowed to
  overlap.
- Groups only grow. A group you sized by hand will not shrink back.
- Undo is one step per fit, as long as Obsidian records the change in the
  canvas history. If a fit ever cannot be undone, it is because Obsidian did not
  record it, not because the plugin wrote the file behind Obsidian's back.

## Not verified

This was built without Obsidian and without access to the vault. The geometry is
covered by unit tests over real .canvas data, but how it looks and feels on the
phone is untested until you open a canvas.
