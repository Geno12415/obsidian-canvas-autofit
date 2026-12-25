# Canvas Auto-Fit

An Obsidian plugin for canvases. Turn it on once and forget it: every canvas
opens already fitted, and it re-fits itself after you edit a node.

## What it does

1. **Fits the text.** A text or note node grows until all of its text is
   visible, in height and in width. When a node grows into a neighbour, the
   neighbour moves aside instead of being covered.
2. **Evens out rows.** Nodes sitting in the same horizontal row all take the
   height of the tallest one, so the row reads as one even band.
3. **Grows the groups.** A group grows to hold every node inside it plus a
   small margin, and groups inside groups grow too, so nothing sticks out.

It never shrinks a node you sized by hand, and it never touches images, PDFs,
web links or audio nodes. It only ever changes a node's size and position,
never its text and never a file on disk.

## Settings

| Setting | Default | What it means |
| --- | --- | --- |
| Auto-fit canvas nodes | on | The main switch. Off means the plugin does nothing. |
| Row symmetry | on | Off: each node keeps its own content height instead of matching its row. |
| Widest a node may grow | 640 | Long text widens up to this, then only gets taller. |
| Space between nodes | 24 | Gap left when one node pushes another aside. |
| Margin inside groups | 24 | Room a group keeps around the nodes inside it. |
| Max height | 4000 | A node never grows taller than this. |

One undo puts the canvas back the way it was before a fit. If Obsidian's undo is not enough, the command **Undo last auto-fit on this canvas** restores the sizes and positions from before the last fit.

## Install with BRAT

1. Install and enable **BRAT** (Obsidian42 - BRAT) from Community plugins.
2. Settings → BRAT → *Add beta plugin*.
3. Paste `Geno12415/obsidian-canvas-autofit` and confirm.
4. Enable **Canvas Auto-Fit** in Settings → Community plugins.

## Install by hand

Copy `main.js`, `manifest.json` and `styles.css` into
`<your vault>/.obsidian/plugins/canvas-auto-fit/` and enable the plugin.

## Credit

The idea of resizing a canvas node to its content comes from
[Quorafind/Obsidian-Node-Auto-Resize](https://github.com/Quorafind/Obsidian-Node-Auto-Resize)
by Boninall. That project ships no LICENSE file, so no code was reused here;
this is a separate implementation with its own geometry, symmetry, group and
undo behaviour.

## Licence

MIT. See `LICENSE`.
