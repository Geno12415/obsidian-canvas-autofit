# Canvas Auto-Fit

An Obsidian plugin for canvases. Turn it on once and forget it: every canvas
opens already fitted, and it fits itself again after you edit a node's text.

## What it does

1. **Fits the text.** A text or note node grows until all of its text is
   visible: first into the free space below it, then wider into free space to
   its right (up to the max width), and if neither is enough it pushes the
   nodes below it further down instead of covering them.
2. **Evens out rows.** Nodes sitting in the same row all take the height of the
   tallest one, so the row reads as one even band. This is a separate switch and
   it is off by default.
3. **Grows the groups.** A group grows to hold every node inside it plus a small
   margin, and groups inside groups grow too, so nothing sticks out of its box.

It never shrinks a node you sized by hand, and it never touches images, PDFs,
web links or audio nodes except to move them out of the way. It only ever
changes a node's size and position, never its text and never a file on disk.

A node that already fits is not written to at all. Opening a canvas that is
already fitted changes nothing and adds nothing to the undo history.

## Settings

| Setting | Default | What it means |
| --- | --- | --- |
| Auto-fit canvas nodes | on | The main switch. Off means the plugin does nothing. |
| Match heights in a row | off | On: every node in a row also grows to the height of the tallest one. |
| Widest a node may grow | 640 | Long text widens up to this, then only gets taller. |
| Tallest a node may grow | 4000 | A node never grows taller than this. |
| Space between nodes | 24 | Gap left between nodes when one is pushed aside. |
| Margin inside groups | 24 | Room a group keeps around the nodes inside it. |

## Commands

| Command | What it does |
| --- | --- |
| Show last auto-fit report | One line per node: the size it needs, the size it had, the size it got, and which step did it. Also lists nodes it could not measure and nodes still too narrow. |
| Fit the whole canvas now | Fits the canvas you are looking at, even while auto-fit is paused. |
| Fit selected nodes | Fits only the selected nodes (others are moved only if they would be covered). Works while paused. |
| Shrink selected nodes to fit their text | Makes the selected nodes only as tall as their text needs, at their current width. Nothing else moves. |
| Pause or resume auto-fit | Stops all automatic resizing; run it again to turn it back on. Same as the setting, so it survives a restart. |
| Repair overlapping nodes on this canvas | One-shot fix for boxes that were already overlapping before the plugin ran. The automatic fit never moves nodes to fix old overlaps; this does, when you ask. |

Every canvas command shows only while a canvas is open. To take a fit back, use
the canvas's own Undo: a fit writes once, so it is a single history entry.

## Install with BRAT

1. Install and enable **BRAT** (Obsidian42 - BRAT) from Community plugins.
2. Settings → BRAT → *Add beta plugin*.
3. Paste `Geno12415/obsidian-canvas-autofit` and confirm.
4. Enable **Canvas Auto-Fit** in Settings → Community plugins.

## Install by hand

Copy `main.js`, `manifest.json` and `styles.css` into
`<your vault>/.obsidian/plugins/canvas-auto-fit/` and enable the plugin.

## How it decides

- The size a node needs comes from its markdown, rendered into a copy of a
  canvas node placed off-screen at a candidate width. The live node is never
  measured, so its current size can never influence its next size.
- One pass: measure every note, work out the whole layout on plain numbers, then
  write the result once and save once.
- A node that already fits is skipped, with a 4 px tolerance. That is what makes
  a second pass write nothing.

## Credit

The idea of resizing a canvas node to its content comes from
[Quorafind/Obsidian-Node-Auto-Resize](https://github.com/Quorafind/Obsidian-Node-Auto-Resize)
by Boninall. That project ships no LICENSE file, so no code was reused here;
this is a separate implementation with its own measurement, geometry, symmetry,
group and undo behaviour.

## Licence

MIT. See `LICENSE`.
