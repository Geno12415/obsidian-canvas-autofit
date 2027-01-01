/*
 * Canvas Auto-Fit — an Obsidian plugin.
 *
 * Idea and original behaviour (auto-resizing a canvas node to its text) come from
 * Quorafind/Obsidian-Node-Auto-Resize by Boninall. That project ships no LICENSE
 * file, so no code is reused here; this is an independent implementation.
 *
 * 1.0.10 rebuilds the core on a different principle: a node's needed size is
 * computed from its markdown, rendered off-screen, never from the live node.
 * The layout logic and the measurement approach follow a design review of this
 * plugin's earlier builds.
 */
'use strict';

const obsidian = require('obsidian');
const { PluginSettingTab, Setting, Notice, Modal, MarkdownRenderer, Component, Platform } = obsidian;
const apiVersion = obsidian.apiVersion || 'unknown';

// The app version, not the API version: this is the build he is actually running.
// On mobile neither app.version nor the user agent carries it; the app is a
// Capacitor shell, and its own bridge answers App.getInfo() with {version, build}.
async function appVersionOf(app) {
  try { if (app && app.version) return String(app.version); } catch (e) { /* keep looking */ }
  try {
    const cap = typeof window !== 'undefined' ? window.Capacitor : null;
    if (cap && typeof cap.nativePromise === 'function') {
      const info = await cap.nativePromise('App', 'getInfo');
      if (info && info.version) return String(info.version) + (info.build ? ' (' + info.build + ')' : '');
    }
  } catch (e) { /* keep looking */ }
  try { if (app && app.manifest && app.manifest.version) return String(app.manifest.version); } catch (e) { /* keep looking */ }
  return 'unknown';
}

const DEFAULTS = {
  enabled: true,
  symmetry: false,
  settingsVersion: 2,
  maxWidth: 640,
  maxHeight: 4000,
  gap: 24,
  groupPad: 24,
  pad: 8,
  header: 40,
  tol: 4,
};
const CFG = { maxWidth: 640, maxHeight: 4000, pad: 8, gap: 24, groupPad: 24, header: 40, tol: 4 };
const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
const waitFrame = () => new Promise((r) => window.requestAnimationFrame(() => r()));
const MIN_HEIGHT = 60;
const isNoteNode = (n) => n.type === 'text' || (n.type === 'file' && /\.md$/i.test(n.file || ''));

// Obsidian centres a canvas text node's content between two spacers: each one is
// min(10% of the node's height - 3px, --size-4-4) tall. A node shorter than its
// text plus both spacers clips, so the needed height has to include them.
const centringSpace = (height, max) => 2 * Math.min(Math.max(0.1 * height - 3, 0), max);

// ---------- 1. MEASURE: from the markdown and a width, never from the live node ----------
// Content that keeps changing size after the first render (loads, renders async).
const SLOW_CONTENT = 'img, iframe, video, .internal-embed, .math, mjx-container, [class*="block-language-"], .dataview, .callout';

// Measurements are kept across passes: the same markdown at the same width, height and
// direction always measures the same, so an edit only re-measures the node that changed.
// Cleared when the theme or CSS changes. Bounded so a huge canvas cannot grow it forever.
const MEASURE_CACHE_MAX = 2000;
function hashText(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return text.length + ':' + h;
}
function cacheGet(env, key) {
  const cache = env.measureCache;
  if (!cache || !cache.has(key)) return undefined;
  const v = cache.get(key);
  cache.delete(key); cache.set(key, v); // most recently used last
  return v;
}
function cachePut(env, key, value) {
  if (!env.measureCache) env.measureCache = new Map();
  const cache = env.measureCache;
  cache.set(key, value);
  while (cache.size > MEASURE_CACHE_MAX) cache.delete(cache.keys().next().value);
}

// Mirrors a canvas text node's DOM so theme CSS applies. Verify these classes on desktop dev tools.
const SHELL = ['canvas-node', 'canvas-node-container', 'canvas-node-content markdown-embed',
  'markdown-embed-content', 'markdown-preview-view markdown-rendered',
  'markdown-preview-sizer markdown-preview-section'];

async function measure(env, view, markdown, sourcePath, width, opts) {
  const o = opts || {};
  const doc = view.containerEl.ownerDocument;
  const text = String(markdown == null ? '' : markdown);
  // an empty node has no content to measure; saying "2 px" for it hides that
  if (!text.trim()) return { height: 0, overflowX: 0, empty: true, contentHeight: 0 };
  let outer = null, leaf = null;
  for (const cls of SHELL) {
    const el = doc.createElement('div');
    el.className = cls + ' caf-measure-layer';
    if (leaf) { el.classList.add('caf-measure-inner'); leaf.appendChild(el); }
    else { el.classList.add('caf-measure-outer'); outer = el; }
    leaf = el;
  }
  // Obsidian centres a canvas text node's content between two spacers whose height
  // is min(10% of the node's height - 3px, 16px); they are sized from this variable,
  // so the shell has to carry it or it measures the text block alone.
  const props = { width: width + 'px' };
  if (o.currentHeight) props['--canvas-node-height'] = o.currentHeight + 'px';
  if (typeof outer.setCssProps === 'function') outer.setCssProps(props);
  else for (const k of Object.keys(props)) outer.style.setProperty(k, props[k]);
  // the real node renders with the note's own text direction; without it, Arabic
  // breaks lines differently and the measurement is of a different paragraph
  leaf.setAttribute('dir', o.dir || 'auto');
  const component = new env.Component();
  component.load();
  view.containerEl.appendChild(outer); // outside the zoomed canvas layer
  try {
    await env.MarkdownRenderer.render(env.app, markdown, leaf, sourcePath, component);
    if (doc.fonts) await doc.fonts.ready;
    const sizer = leaf.querySelector('.markdown-preview-sizer') || leaf;
    const contentNow = () => Math.max(sizer.scrollHeight || 0, sizer.offsetHeight || 0);

    if (leaf.querySelector(SLOW_CONTENT)) {
      // images, embeds, math or code-block plugins settle late: two equal reads, 3 s at most
      let last = -1, same = 0;
      for (let i = 0; i < 30 && same < 2; i++) {
        await wait(100);
        const h = contentNow();
        const loading = Array.from(leaf.querySelectorAll('img')).some((img) => !img.complete);
        same = h === last && !loading ? same + 1 : 0;
        last = h;
      }
    } else {
      // plain text is laid out by the next frame; two frames to be safe (~30 ms, not 300+)
      await waitFrame();
      await waitFrame();
    }
    let overflowX = 0;
    for (const el of leaf.querySelectorAll('table, pre, mjx-container, img')) {
      overflowX = Math.max(overflowX, el.scrollWidth - leaf.clientWidth);
    }
    const contentHeight = contentNow();
    if (contentHeight > 0) {
      const spacerMax = parseFloat(doc.defaultView.getComputedStyle(outer).getPropertyValue('--size-4-4')) || 16;
      const spacer = (h) => centringSpace(h, spacerMax);
      let need = contentHeight + spacer(o.currentHeight || contentHeight);
      if (o.currentHeight && need > o.currentHeight) need = contentHeight + spacer(need);
      const cs = doc.defaultView.getComputedStyle(sizer);
      return {
        height: Math.ceil(need),
        overflowX: Math.max(0, overflowX),
        contentHeight: contentHeight,
        spacer: Math.round(need - contentHeight),
        outerHeight: outer.offsetHeight,
        style: { fontSize: cs.fontSize, lineHeight: cs.lineHeight, width: sizer.clientWidth },
      };
    }
    // keep the reason, so a report can say why nothing could be measured
    env.__cafLastMeasureFail = {
      at: Date.now(),
      width: width,
      markdownChars: text.length,
      shellHeight: outer.offsetHeight,
      contentHeight: contentHeight,
      children: leaf.childElementCount,
      shellClass: outer.className,
    };
    return null;
  } finally {
    component.unload();
    outer.remove();

  }
}

async function sourceOf(env, n) {
  if (n.type === 'text') return { markdown: n.text || '', path: '' };
  if (n.type !== 'file' || !/\.md$/i.test(n.file || '')) return null;
  const file = env.app.vault.getAbstractFileByPath(n.file);
  if (!file) return null;
  let text = await env.app.vault.cachedRead(file);
  if (n.subpath && env.resolveSubpath) {
    const hit = env.resolveSubpath(env.app.metadataCache.getFileCache(file), n.subpath);
    if (hit) text = text.slice(hit.start.offset, hit.end ? hit.end.offset : undefined);
  }
  return { markdown: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''), path: file.path };
}


// ---------- 2. LAYOUT: pure functions on plain data ----------
const contains = (g, n) => g !== n && g.type === 'group' &&
  n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;
const topOf = (o, c) => (o.type === 'group' || o.type === 'file' ? o.y - c.header : o.y);
const hits = (a, aw, b, bw) => a < b + bw && b < a + aw;

function roomDown(nodes, n, c) {
  const line = n.y + n.height;
  let room = Infinity;
  for (const o of nodes) {
    if (contains(o, n)) room = Math.min(room, o.y + o.height - c.groupPad - line);
    else if (o !== n && o.y >= line && hits(n.x, n.width, o.x, o.width)) room = Math.min(room, topOf(o, c) - c.gap - line);
  }
  return Math.max(0, room);
}


function roomLeft(nodes, n, c) {
  let room = Infinity;
  for (const o of nodes) {
    if (contains(o, n)) room = Math.min(room, n.x - (o.x + c.groupPad));
    else if (o !== n && o.x + o.width <= n.x && hits(topOf(n, c), n.y + n.height - topOf(n, c), topOf(o, c), o.y + o.height - topOf(o, c))) {
      room = Math.min(room, n.x - (o.x + o.width) - c.gap);
    }
  }
  return Math.max(0, room);
}

function roomRight(nodes, n, c) {
  const right = n.x + n.width;
  let room = Infinity;
  for (const o of nodes) {
    if (contains(o, n)) room = Math.min(room, o.x + o.width - c.groupPad - right);
    else if (o !== n && o.x >= right && hits(topOf(n, c), n.y + n.height - topOf(n, c), topOf(o, c), o.y + o.height - topOf(o, c))) {
      room = Math.min(room, o.x - c.gap - right);
    }
  }
  return Math.max(0, room);
}

// Notes that share this note's column: same left edge and width (within tol),
// stacked above or below it with no vertical overlap.
function columnMates(nodes, n, c) {
  const t = Math.max(c.tol, 2);
  return nodes.filter((o) => o !== n && isNoteNode(o) &&
    Math.abs(o.x - n.x) <= t && Math.abs(o.width - n.width) <= t &&
    (o.y >= n.y + n.height || o.y + o.height <= n.y));
}

// Widen one node. If the free space on its right is not enough, insert a vertical
// strip at its right edge: everything to the right moves over, every group
// crossing the line widens.
function growWidth(nodes, n, width, c) {
  const line = n.x + n.width;
  const shift = Math.max(0, width - n.width - roomRight(nodes, n, c));
  if (shift > 0) {
    const stretch = nodes.filter((o) => o.type === 'group' && o.x < line && (contains(o, n) || o.x + o.width > line));
    for (const o of nodes) if (o !== n && o.x >= line) o.x += shift;
    for (const g of stretch) g.width += shift;
  }
  n.width = width;
}

// Grow one node. If the free space is not enough, insert a horizontal strip at its
// bottom edge: everything below moves down, every group crossing the line stretches.
function growHeight(nodes, n, height, c) {
  const line = n.y + n.height;

  const shift = Math.max(0, height - n.height - roomDown(nodes, n, c));
  if (shift > 0) {
    const stretch = nodes.filter((o) => o.type === 'group' && o.y < line && (contains(o, n) || o.y + o.height > line));
    for (const o of nodes) if (o !== n && o.y >= line) o.y += shift;
    for (const g of stretch) g.height += shift;
  }
  n.height = height;
}

// ---------- 2b. LOCAL PUSH: make room for one node without reshaping the canvas ----------
// Built once per pass from the layout as the user drew it. Every relation below
// (who is under whom, who shares a column) comes from that drawing, never from
// the half-fitted state, so a pass cannot invent structure that was not there.
function layoutContext(original, cfg) {
  const c = Object.assign({}, CFG, cfg);
  const groups = original.filter((n) => n.type === 'group');
  const parent = new Map();
  for (const n of original) parent.set(n.id, parentGroupOf(n, groups));
  const children = new Map();
  for (const [id, p] of parent) {
    if (!p) continue;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(id);
  }
  const orig = new Map(original.map((n) => [n.id, Object.assign({}, n)]));
  // columns: same parent, same left edge, stacked, chained within a few gaps
  const colMates = new Map();
  const t = Math.max(c.tol, 2);
  const limit = Math.max(c.gap * 4, 96);
  for (const n of original) {
    const same = original.filter((o) => o !== n && parent.get(o.id) === parent.get(n.id) && Math.abs(o.x - n.x) <= t);
    // chain up and down from n
    const mates = new Set();
    const walk = (from) => {
      for (const o of same) {
        if (mates.has(o.id) || o === n) continue;
        const gapBelow = o.y - (from.y + from.height), gapAbove = from.y - (o.y + o.height);
        if ((gapBelow >= -t && gapBelow <= limit) || (gapAbove >= -t && gapAbove <= limit)) { mates.add(o.id); walk(o); }
      }
    };
    walk(n);
    colMates.set(n.id, Array.from(mates));
  }
  return { c, parent, children, orig, colMates };
}

function descendantsOf(ctx, id, out) {
  for (const k of ctx.children.get(id) || []) { out.add(k); descendantsOf(ctx, k, out); }
  return out;
}

// Grow node `id` to w x h, then push only what is in the way: a node that was
// under something that grew moves down just enough; a node that was to its right
// moves right just enough, and takes its column with it so the column stays
// straight. Everything else keeps its place. Groups grow to keep their members.
function placeGrowth(nodes, ctx, id, w, h, leftward) {
  const c = ctx.c;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const n = byId.get(id);
  // growing leftward keeps the right edge where it is (only into free space)
  if (leftward && w > n.width) n.x -= w - n.width;
  n.width = Math.max(n.width, w);
  n.height = Math.max(n.height, h);
  const top = (o) => topOf(o, c);
  const move = (o, dx, dy) => {
    const set = descendantsOf(ctx, o.id, new Set([o.id]));
    for (const k of set) { const m = byId.get(k); if (m) { m.x += dx; m.y += dy; } }
  };
  const growGroups = () => {
    let grew = false;
    const gs = nodes.filter((g) => g.type === 'group')
      .sort((a, b) => descendantsOf(ctx, a.id, new Set()).size - descendantsOf(ctx, b.id, new Set()).size);
    for (const g of gs) {
      for (const k of ctx.children.get(g.id) || []) {
        const m = byId.get(k);
        if (!m) continue;
        const head = m.type === 'file' || m.type === 'group' ? Math.max(c.groupPad, c.header) : c.groupPad;
        const right = m.x + m.width + c.groupPad - (g.x + g.width);
        const bottom = m.y + m.height + c.groupPad - (g.y + g.height);
        if (right > 0.5) { g.width += right; grew = true; }
        if (bottom > 0.5) { g.height += bottom; grew = true; }
        if (m.y - head < g.y - 0.5) { const d = g.y - (m.y - head); g.y -= d; g.height += d; grew = true; }
        if (m.x - c.groupPad < g.x - 0.5) { const d = g.x - (m.x - c.groupPad); g.x -= d; g.width += d; grew = true; }
      }
    }
    return grew;
  };
  const buckets = new Map();
  for (const m of nodes) {
    const p = ctx.parent.get(m.id) || '';
    if (!buckets.has(p)) buckets.set(p, []);
    buckets.get(p).push(m);
  }
  growGroups();
  for (let iter = 0; iter < 200; iter++) {
    let changed = false;
    for (const list of buckets.values()) {
      for (const a of list) {
        const A = ctx.orig.get(a.id);
        if (!A) continue;
        for (const o of list) {
          if (o === a) continue;
          const O = ctx.orig.get(o.id);
          if (!O) continue;
          const below = top(O) >= A.y + A.height - c.tol;
          const right = O.x >= A.x + A.width - c.tol;
          if (!below && !right) continue;
          // a pushed node keeps the spacing it was drawn with (up to 3 gaps), so a
          // flowchart keeps its rhythm; a wider gap is free space and is used up
          const gapB = Math.max(0, Math.min(c.gap * (c.rhythm == null ? 3 : c.rhythm), top(O) - (A.y + A.height)));
          const gapR = Math.max(0, Math.min(c.gap * (c.rhythm == null ? 3 : c.rhythm), O.x - (A.x + A.width)));
          const hOver = hits(a.x, a.width, o.x, o.width);
          const vOver = hits(top(a), a.y + a.height - top(a), top(o), o.y + o.height - top(o));
          const dy = below && hOver ? a.y + a.height + gapB - top(o) : 0;
          const dx = right && vOver ? a.x + a.width + gapR - o.x : 0;
          if (dy <= 0.5 && dx <= 0.5) continue;
          // pushed one way only: the one that was its relation in the drawing, or
          // the smaller move when it was both below and to the right
          if (dx > 0.5 && (dy <= 0.5 || dx <= dy)) {
            const col = [o.id].concat(ctx.colMates.get(o.id) || []).filter((k) => k !== a.id);
            for (const k of col) { const m = byId.get(k); if (m) move(m, dx, 0); }
          } else {
            move(o, 0, dy);
          }
          changed = true;
        }
      }
    }
    if (growGroups()) changed = true;
    if (!changed) break;
  }
  return nodes;
}

// What a change costs the design: how far other nodes moved, how much bigger the
// canvas got, and how far the grown node is from the shape it was drawn with.
function growthCost(before, after, id, ctx) {
  const A = new Map(after.map((n) => [n.id, n]));
  let dist = 0;
  for (const b of before) {
    if (b.id === id) continue;
    const a = A.get(b.id);
    dist += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }
  const box = (ns) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const n of ns) { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.width); y2 = Math.max(y2, n.y + n.height); }
    return (x2 - x1) * (y2 - y1);
  };
  // how much the canvas spread beyond the grown node itself: pushes that move
  // other nodes outwards. A node growing into open space costs nothing here.
  const self = A.get(id);
  const base = box(before.map((n) => (n.id === id ? self : n)));
  const grew = Math.max(0, box(after) / Math.max(1, base) - 1);
  const O = ctx.orig.get(id), n = A.get(id);
  const target = Math.min(1.8, Math.max(0.6, O.width / Math.max(1, O.height)));
  const drift = Math.abs(Math.log(n.width / Math.max(1, n.height) / target));
  const W = ctx.c.weights || {};
  return (W.dist == null ? 1 : W.dist) * dist + (W.area == null ? 2000 : W.area) * grew + (W.drift == null ? 1500 : W.drift) * drift;
}

// needAt(node, width) -> {height, overflowX} | null
// One pass is one sweep plus symmetry, repeated until nothing moves. Every
// iteration only grows, and growth is bounded by maxWidth/maxHeight, so it
// settles in a few sweeps; the canvas is written once, after the last one.
async function plan(original, needAt, cfg) {
  const c = Object.assign({}, CFG, cfg);
  const nodes = original.map((n) => Object.assign({}, n));
  const report = { capped: new Set(), unmeasured: new Set(), wide: new Set(), groupHeld: new Set(), rows: [], passes: 0 };

  // which group a note belongs to, decided from the layout as it was before the pass
  const groupIds = new Map();
  {
    const groups = nodes.filter((n) => n.type === 'group');
    for (const n of nodes) {
      if (n.type === 'group') continue;
      const gid = parentGroupOf(n, groups);
      if (gid) groupIds.set(n.id, gid);
    }
  }
  const originalById = new Map(original.map((n) => [n.id, n]));
  const ctx = c.layout === 'strip' ? null : layoutContext(original, c);
  const byId = () => {
    const m = new Map();
    for (const n of nodes) m.set(n.id, n);
    return m;
  };

  // a group always contains its notes: grow it (never shrink) around them
  const headroom = (n) => (n.type === 'file' || n.type === 'group' ? Math.max(c.groupPad, c.header) : c.groupPad);

  const containInGroup = (n) => {
    const gid = groupIds.get(n.id);
    if (!gid) return null;
    const g = byId().get(gid);
    if (!g) return null;
    const pad = c.groupPad;
    if (n.x < g.x + pad) {
      const left = n.x - pad;
      g.width += g.x - left;
      g.x = left;
    }
    const over = n.x + n.width + pad - (g.x + g.width);
    if (over > 0) g.width += over;
    const top = n.y - headroom(n); // a file or group node's label is drawn above it
    if (top < g.y) { g.height += g.y - top; g.y = top; }
    const below = n.y + n.height - (g.y + g.height);
    if (below > 0) g.height += below;
    return g;
  };

  const sweep = async (record) => {
    const order = nodes.filter(isNoteNode)
      .sort((a, b) => a.y + a.height - (b.y + b.height) || a.x - b.x);
    const skip = c.skip instanceof Set ? c.skip : new Set(c.skip || []);
    for (const n of order) {
      const startW = n.width;
      let row = null;
      if (record) {
        row = { id: n.id, type: n.type, from: { width: startW, height: n.height }, required: null, wrote: false, step: '' };
        report.rows.push(row);
      }
      if (skip.has(n.id)) {
        if (row) row.step = 'being edited, left alone';
        continue;
      }
      const now = await needAt(n, n.width);
      if (!now) {
        if (now === null) report.unmeasured.add(n.id);
        if (row) row.step = now === null ? 'not measured' : 'not a note';
        continue;
      }
      if (now.empty) { if (row) row.step = 'empty node (no text to measure)'; continue; }
      if (row) row.required = { width: startW, height: Math.ceil(now.height) };
      if (now.height <= n.height + c.tol && now.overflowX <= c.tol) { // fits: never touched
        if (row) row.step = 'already fits';
        continue;
      }
      // The width may go past free space: nodes to the right are pushed over, the
      // same way nodes below are pushed down, and a group around it widens.
      containInGroup(n);
      let limit = Math.max(n.width, c.maxWidth);
      const heldByGroup = false;
      // Follow the canvas's own design instead of one fixed shape:
      // - a node stacked in a column (same left edge and width as a node above or
      //   below it) keeps its width, so the column stays straight;
      // - any other node takes the width whose result is closest to its original
      //   proportions (kept between 0.6 and 1.8 wide-to-tall, since a tiny
      //   placeholder card's shape is not a design choice for a long text).
      // a column is three or more notes stacked on one edge and width; two cards
      // that merely share the default width are not a column
      const inColumn = columnMates(nodes, n, c).length >= 2;
      // a node whose left edge lines up with another's never grows leftward
      const leftAligned = ctx ? nodes.some((o) => o !== n && o.type !== 'group' &&
        ctx.parent.get(o.id) === ctx.parent.get(n.id) && Math.abs(o.x - n.x) <= Math.max(c.tol, 2)) : true;
      if (inColumn) limit = n.width;
      const orig = originalById.get(n.id) || n;
      // at most 1.5x the width the user drew (remembered across passes), so one long
      // note cannot spread the canvas and later edits cannot ratchet it wider
      const drawn = (c.baseWidths && c.baseWidths.get(n.id)) || orig.width;
      limit = Math.max(n.width, Math.min(limit, drawn * 1.5));
      const origRatio = Math.min(1.8, Math.max(0.6, orig.width / Math.max(1, orig.height)));
      const cands = new Set([n.width]);
      // Two more measurements at most, not a sweep: the text's area stays about the
      // same when it re-wraps, so the width that gives the original proportions is
      // roughly sqrt(area * ratio). Try that and the widest allowed.
      if (limit > n.width) {
        const area = n.width * Math.max(1, now.height + c.pad);
        const guess = Math.ceil(Math.sqrt(area * origRatio));
        cands.add(Math.max(n.width, Math.min(limit, guess)));
        cands.add(Math.ceil(limit));
        // and the widest it can be without moving anything
        const free = Math.floor(n.width + roomRight(nodes, n, c));
        if (free > n.width && free < limit) cands.add(free);
        const freeL = Math.floor(n.width + roomLeft(nodes, n, c));
        if (freeL > n.width && freeL < limit) cands.add(freeL);
      }
      // a token that cannot wrap (a URL, a file name) needs a width that fits it:
      // widen until the overflow is gone, so the width lands on its fixed point
      let widest = Math.max.apply(null, Array.from(cands));
      let probe = widest === n.width ? now : await needAt(n, widest);
      for (let guard = 0; guard < 4 && probe && probe.overflowX > c.tol && widest < limit; guard++) {
        widest = Math.ceil(Math.min(limit, widest + probe.overflowX));
        cands.add(widest);
        probe = await needAt(n, widest);
      }
      let best = null;
      for (const w of Array.from(cands).sort((a, b) => a - b)) {
        const m = w === n.width ? now : await needAt(n, w);
        if (!m) continue;
        const height = Math.min(c.maxHeight, m.height > n.height + c.tol ? Math.ceil(m.height + c.pad) : n.height);
        let score, sim = null;
        if (ctx) {
          sim = placeGrowth(nodes.map((o) => Object.assign({}, o)), ctx, n.id, w, height);
          score = [m.overflowX > c.tol ? 1 : 0, growthCost(nodes, sim, n.id, ctx), w];
          // the same width grown to the left, when that side has the room for it
          if (w > n.width && roomLeft(nodes, n, c) >= w - n.width && !leftAligned) {
            const simL = placeGrowth(nodes.map((o) => Object.assign({}, o)), ctx, n.id, w, height, true);
            const scoreL = [score[0], growthCost(nodes, simL, n.id, ctx), w];
            if (lexLess(scoreL, score)) { sim = simL; score = scoreL; }
          }
        } else {
          const probeNode = Object.assign({}, n, { width: w });
          const others = nodes.map((o) => (o === n ? probeNode : o));
          const down = Math.max(0, height - n.height - roomDown(others, probeNode, c));
          const right = Math.max(0, w - n.width - roomRight(nodes, n, c));
          const drift = Math.round(Math.abs(Math.log(w / Math.max(1, height) / origRatio)) / 0.1);
          score = [m.overflowX > c.tol ? 1 : 0, drift, down + right, w];
        }
        if (!best || lexLess(score, best.score)) best = { w: w, height: height, score: score, over: m.overflowX, sim: sim, fullHeight: Math.ceil(m.height + c.pad) };
      }
      if (!best) continue;
      if (best.over > c.tol) report.wide.add(n.id);
      if (best.fullHeight > c.maxHeight) report.capped.add(n.id);
      const moved = best.sim ? best.sim.some((o, i) => o.id !== n.id && (o.x !== nodes[i].x || o.y !== nodes[i].y)) : false;
      if (row) {
        row.required = { width: best.w, height: best.height };
        row.step = moved ? 'made room by moving the nodes in its way'
          : (best.w > startW ? 'widened into free space' : 'grew into free space below');
      }
      if (best.sim) {
        best.sim.forEach((o, i) => Object.assign(nodes[i], o));
        continue;
      }
      growWidth(nodes, n, best.w, c);
      growHeight(nodes, n, Math.max(n.height, Math.min(best.height, c.maxHeight)), c);
    }
  };

  for (let iter = 0; iter < 5; iter++) {
    const snapshot = nodes.map((n) => [n.x, n.y, n.width, n.height].join(','));
    await sweep(iter === 0);
    if (c.symmetry) applySymmetry(nodes, c, original);
    fitGroups(nodes, c, groupIds);
    report.passes = iter + 1;
    if (nodes.every((n, i) => [n.x, n.y, n.width, n.height].join(',') === snapshot[i])) break;
  }

  report.separated = separateNewOverlaps(original, nodes, c, groupIds);

  const changes = nodes.filter((n, i) => ['x', 'y', 'width', 'height'].some((k) => n[k] !== original[i][k]));
  const wrote = new Set(changes.map((n) => n.id));
  for (const row of report.rows) {
    row.wrote = wrote.has(row.id);
    if (!row.wrote && !row.step) row.step = 'no change needed';
    const after = nodes.find((n) => n.id === row.id);
    if (after) row.to = { width: after.width, height: after.height, x: after.x, y: after.y };
  }
  report.capped = Array.from(report.capped);
  report.groupHeld = Array.from(report.groupHeld);
  report.wide = Array.from(report.wide);
  report.unmeasured = Array.from(report.unmeasured);
  return { changes: changes, nodes: nodes, report: report };
}

// Last check before writing: no two siblings (notes or whole groups) may overlap
// unless the user drew them overlapping. Only ever pushes right or down, so it
// settles; a group moves together with everything inside it.
function separateNewOverlaps(original, nodes, cfg, groupIds) {
  const c = Object.assign({}, CFG, cfg);
  const groups = original.filter((n) => n.type === 'group');
  const parent = new Map(original.map((n) => [n.id, parentGroupOf(n, groups)]));
  const was = new Map(original.map((n) => [n.id, n]));
  const buckets = new Map();
  for (const n of nodes) {
    const key = parent.get(n.id) || '';
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(n);
  }
  const move = (n, dx, dy) => {
    n.x += dx; n.y += dy;
    for (const m of nodes) if (parent.get(m.id) === n.id) move(m, dx, dy);
  };
  let pushes = 0;
  for (let round = 0; round < 200; round++) {
    let any = false;
    for (const list of buckets.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          let a = list[i], b = list[j];
          const A = was.get(a.id), B = was.get(b.id);
          if (!rectsOverlap(a, b, 0.5) || rectsOverlap(A, B, 0.5)) continue;
          // keep the order of the drawing: the one that was lower / further right moves
          const stacked = B.y >= A.y + A.height || A.y >= B.y + B.height;
          if (stacked ? B.y < A.y : B.x < A.x) { const t = a; a = b; b = t; }
          const dx = a.x + a.width + c.gap - b.x;
          const dy = a.y + a.height + c.gap - topOf(b, c);
          if (stacked || (dy > 0 && (dx <= 0 || dy < dx))) move(b, 0, dy);
          else move(b, dx, 0);
          any = true;
          pushes++;
        }
      }
    }
    if (!any) break;
    fitGroups(nodes, c, groupIds);
  }
  return pushes;
}

// Shrink the chosen notes to the height their text needs at their current width.
// Only those notes change: nothing else moves, so the layout stays as drawn.
async function shrinkPlan(original, needAt, cfg) {
  const c = Object.assign({}, CFG, cfg);
  const nodes = original.map((n) => Object.assign({}, n));
  const only = c.only instanceof Set ? c.only : new Set(c.only || []);
  const skip = c.skip instanceof Set ? c.skip : new Set(c.skip || []);
  const report = { capped: [], unmeasured: [], wide: [], groupHeld: [], rows: [], passes: 1, mode: 'shrink' };
  for (const n of nodes) {
    if (!isNoteNode(n) || !only.has(n.id)) continue;
    const row = { id: n.id, type: n.type, from: { width: n.width, height: n.height }, required: null, wrote: false, step: '' };
    report.rows.push(row);
    if (skip.has(n.id)) { row.step = 'being edited, left alone'; continue; }
    const m = await needAt(n, n.width);
    if (!m) { if (m === null) report.unmeasured.push(n.id); row.step = 'not measured'; continue; }
    const need = m.empty ? MIN_HEIGHT : Math.max(MIN_HEIGHT, Math.ceil(m.height + c.pad));
    row.required = { width: n.width, height: need };
    if (n.height > need + c.tol) { n.height = need; row.step = 'shrunk to its text'; } else row.step = 'already snug';
  }
  const changes = nodes.filter((n, i) => n.height !== original[i].height);
  const wrote = new Set(changes.map((n) => n.id));
  for (const row of report.rows) {
    row.wrote = wrote.has(row.id);
    const after = nodes.find((n) => n.id === row.id);
    if (after) row.to = { width: after.width, height: after.height, x: after.x, y: after.y };
  }
  return { changes: changes, nodes: nodes, report: report };
}

// Every group ends up containing the notes that belong to it, plus the margin.
// Grow only: a group the user sized by hand never shrinks. Innermost first, so a
// nested group is already the right size when its parent is measured.
function fitGroups(nodes, cfg, groupIds) {
  const c = Object.assign({}, CFG, cfg);
  const groups = nodes.filter((n) => n.type === 'group');
  if (!groups.length) return;
  const byId = new Map();
  for (const n of nodes) byId.set(n.id, n);
  const owners = groupIds || new Map();
  const sorted = groups.slice().sort((a, b) => a.width * a.height - b.width * b.height);
  for (const g of sorted) {
    let left = g.x, top = g.y, right = g.x + g.width, bottom = g.y + g.height;
    for (const n of nodes) {
      if (n.id === g.id) continue;
      if (owners.get(n.id) !== g.id) continue;
      left = Math.min(left, n.x - c.groupPad);
      top = Math.min(top, n.y - (n.type === 'file' || n.type === 'group' ? Math.max(c.groupPad, c.header) : c.groupPad));
      right = Math.max(right, n.x + n.width + c.groupPad);
      bottom = Math.max(bottom, n.y + n.height + c.groupPad);
    }
    g.x = left; g.y = top; g.width = right - left; g.height = bottom - top;
  }
}

function lexLess(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}


// ---------- 3. PASS and TRIGGERS ----------
// Obsidian's canvas nodes carry `isEditing`; on some node classes it is a plain
// boolean, on others a method. Reading it as a bare property made every pass stop
// with "a node was being edited" even when nothing was being edited, so it is read
// through this: only notes can be edited, and a callable is called.
function dataOf(n) {
  try { return (n && n.getData && n.getData()) || {}; } catch (e) { return {}; }
}

function editableNode(n) {
  const d = dataOf(n);
  if (d.type === 'text') return true;
  return d.type === 'file' && /\.md$/i.test(d.file || '');
}

function editingNow(n) {
  try {
    const v = n && n.isEditing;
    return typeof v === 'function' ? !!v.call(n) : !!v;
  } catch (e) {
    return false;
  }
}

function editingIds(canvas) {
  const out = [];
  try {
    for (const n of canvas.nodes.values()) {
      if (editableNode(n) && editingNow(n)) out.push(n.id);
    }
  } catch (e) { /* canvas not readable: treat as nothing editing */ }
  return out;
}

// One undo step per pass. Obsidian pushes canvas history on a 250 ms debounce,
// so the writes are followed by one save and then a forced flush of that push:
// the whole pass lands as a single entry. A canvas with no history entry yet
// (fresh canvas) gets its pre-edit state pushed first, or the first edit would
// not be undoable at all.
function write(canvas, changes) {
  if (!changes.length) return;
  const history = canvas.history;
  if (history && Array.isArray(history.data) && history.data.length === 0 && canvas.pushHistory) {
    canvas.pushHistory(canvas.getData());
  }
  for (const b of changes) {
    const node = canvas.nodes.get(b.id);
    if (node) node.moveAndResize({ x: b.x, y: b.y, width: b.width, height: b.height });
  }
  canvas.requestSave();
  if (canvas.requestPushHistory && typeof canvas.requestPushHistory.run === 'function') canvas.requestPushHistory.run();
}

// A planned change is only safe to write if that node is still exactly as it was
// when the plan was made. Anything the user touched in the meantime keeps their
// version; the next pass will look at it again.
function stillAsPlanned(changes, planned, current) {
  const byId = (arr) => {
    const m = new Map();
    for (const n of arr || []) m.set(n.id, n);
    return m;
  };
  const was = byId(planned);
  const now = byId(current);
  return (changes || []).filter((b) => {
    const a = was.get(b.id);
    const c = now.get(b.id);
    return !!a && !!c && a.x === c.x && a.y === c.y && a.width === c.width && a.height === c.height;
  });
}

async function runPass(env, view, cfg, why) {
  const note = typeof why === 'function' ? why : () => {};
  const canvas = view.canvas;
  if (!canvas) return note('there is no canvas object on this view');
  if (!view.containerEl.offsetWidth) return note('the canvas pane has no width yet (hidden tab or still loading)');
  if (!canvas.nodes || !canvas.nodes.size) return note('the canvas has no nodes loaded yet');
  // A node being edited is left exactly as it is; the rest of the canvas is still
  // fitted. One node must never be able to stop the whole pass.
  const editing = editingIds(canvas);
  if (editing.length) note('left alone because it is being edited: ' + editing.join(', '));
  const startedAt = Date.now();
  const before = canvas.getData().nodes;
  const memo = new Map(); // lives for this pass only

  // the direction the real node renders with, read off its DOM when it is mounted
  const dirOf = (id) => {
    try {
      const node = canvas.nodes.get(id);
      const el = node && node.nodeEl && node.nodeEl.querySelector('.canvas-node-content');
      const inner = el && el.querySelector('.markdown-preview-view');
      const d = (el && el.getAttribute('dir')) || (inner && inner.getAttribute('dir'));
      if (d) return d;
    } catch (e) { /* fall through */ }
    return 'auto';
  };

  const needAt = async (n, width) => {
    const src = await sourceOf(env, n);
    if (!src) return false; // not a note: ignore
    const dir = dirOf(n.id);
    const key = hashText(src.markdown) + '|' + src.path + '|' + width + '|' + n.height + '|' + dir;
    if (!memo.has(key)) {
      let m = cacheGet(env, key);
      if (m === undefined) {
        m = await measure(env, view, src.markdown, src.path, width, { currentHeight: n.height, dir: dir });
        if (m) cachePut(env, key, m); // a failed measurement is retried next pass
      }
      memo.set(key, m);
    }
    return memo.get(key);
  };
  // "only": fit just these notes (the selection); every other note is left as it is
  let skipIds = editing;
  if (cfg.only && cfg.mode !== 'shrink') {
    const only = cfg.only instanceof Set ? cfg.only : new Set(cfg.only);
    skipIds = editing.concat(before.filter((n) => isNoteNode(n) && !only.has(n.id)).map((n) => n.id));
  }
  const path = (view.file && view.file.path) || '';
  const remembered = (env.widths && env.widths[path]) || {};
  const baseWidths = new Map();
  for (const n of before) {
    const r = remembered[n.id];
    if (r && r.set === n.width) baseWidths.set(n.id, r.base); // a manual resize resets it
  }
  const planCfg = Object.assign({}, cfg, { skip: skipIds, baseWidths: baseWidths });
  const planner = cfg.mode === 'shrink' ? shrinkPlan : plan;

  // A canvas that moves while it is being measured is normal on a phone (panning,
  // zooming, a node settling). It is never a reason to throw the pass away: plan
  // again on the new state a couple of times, then write what we have.
  let base = before;
  let result = await planner(base, needAt, planCfg);
  let replans = 0;
  while (replans < 2) {
    const now = canvas.getData().nodes;
    if (JSON.stringify(now) === JSON.stringify(base)) break;
    replans += 1;
    base = now;
    result = await planner(base, needAt, planCfg);
  }

  // Write only the nodes that are still exactly as they were when we planned them,
  // so a node the user moved or resized in the meantime keeps their change.
  // the plugin may have been disabled while this pass was measuring: write nothing then
  if (env.unloaded) return null;
  let safe = stillAsPlanned(result.changes, base, canvas.getData().nodes);
  // never move the card under the user's fingers. Writing only part of a layout
  // could overlap, so wait: the idle poll fits the canvas when the edit ends.
  const deferred = safe.some((b) => editing.includes(b.id));
  if (deferred) safe = [];
  write(canvas, safe);
  rememberWidths(env, path, base, safe);
  result.report.deferred = deferred;

  result.report.ms = Date.now() - startedAt;
  result.report.editing = editing;
  result.report.replans = replans;
  result.report.movedAway = result.changes.length - safe.length;
  result.report.undo = {
    path: view.file && view.file.path,
    nodes: safe.map((b) => {
      const o = base.find((n) => n.id === b.id);
      return { id: b.id, x: o.x, y: o.y, width: o.width, height: o.height };
    }),
  };
  return result.report;
}

// drawn width per node, so the 1.5x limit is measured from what the user drew
function rememberWidths(env, path, base, written) {
  const was = new Map(base.map((n) => [n.id, n]));
  let changed = false;
  for (const b of written) {
    const o = was.get(b.id);
    if (!o || o.width === b.width || o.type === 'group') continue;
    if (!env.widths) env.widths = {};
    const file = env.widths[path] || (env.widths[path] = {});
    const r = file[b.id];
    file[b.id] = { base: r && r.set === o.width ? r.base : o.width, set: b.width };
    changed = true;
  }
  if (changed && env.saveWidths) env.saveWidths();
}

function install(plugin, env, cfg) {
  const getCfg = () => (typeof cfg === 'function' ? cfg() : cfg);
  const seen = new WeakMap(), busy = new WeakSet(), timers = new WeakMap(), waiting = new WeakSet();
  const textOf = (view) => JSON.stringify(view.canvas.getData().nodes.map((n) => [n.id, n.text || n.file]));


  const record = (view, outcome, reason, extra) => {
    const st = plugin.status || (plugin.status = {});
    st.last = Object.assign({
      at: Date.now(),
      outcome: outcome,
      reason: reason || '',
      path: (view && view.file && view.file.path) || '',
    }, extra || {});
    if (outcome !== 'skipped') st.attempts = (st.attempts || 0) + 1;
  };

  // opts.force: run even while paused (a command the user ran by hand);
  // opts.only / opts.mode: fit or shrink just the selected notes
  const run = async (view, opts) => {
    const o = opts || {};
    const cfgNow = Object.assign({}, getCfg(), o.only ? { only: o.only } : {}, o.mode ? { mode: o.mode } : {});
    if (!cfgNow.enabled && !o.force) { record(view, 'skipped', 'the plugin is switched off in settings'); return null; }
    if (busy.has(view)) { if (o.force) return null; return later(view); }
    busy.add(view);
    const started = Date.now();
    let reason = '';
    try {
      const report = await runPass(env, view, cfgNow, (r) => { reason = r; return null; });
      const ms = Date.now() - started;
      if (report) {
        if (plugin.reports) plugin.reports.set(view, report);
        plugin.lastReport = report; // survives the view being recreated
        if (report.capped && report.capped.length && !view.__cafCapWarned) {
          view.__cafCapWarned = true;
          new Notice('Canvas Auto-Fit: ' + report.capped.length + ' node(s) reached the height limit; some text is still hidden.');
        }
        const wrote = report.undo ? report.undo.nodes.length : 0;
        record(view, wrote ? 'wrote' : 'ran', wrote ? wrote + ' node(s) written' : 'nothing needed changing', { ms: ms });
        // an edited node was left alone: wait for the edit to end, checking only
        // the edit state (cheap), then fit the whole canvas once
        if (report.editing && report.editing.length) pollWhenIdle(view);
        return report;
      }
      record(view, 'skipped', reason || 'the pass could not run', { ms: ms });
      if (view.containerEl.offsetWidth) later(view); // hidden panes are not polled
      return null;
    } catch (e) {
      const msg = String((e && e.message) || e);
      record(view, 'failed', msg, { ms: Date.now() - started });
      if (plugin.status) {
        plugin.status.errors = (plugin.status.errors || []).concat([String((e && (e.stack || e.message)) || e).slice(0, 600)]);
      }
      return null;
    } finally { busy.delete(view); }
  };
  const later = (view) => {
    window.clearTimeout(timers.get(view));
    if (view.containerEl.isConnected) timers.set(view, window.setTimeout(() => run(view), 700));
  };
  // cheap loop: only reads the edit state, never measures, until the edit ends
  const pollWhenIdle = (view) => {
    window.clearTimeout(timers.get(view));
    timers.set(view, window.setTimeout(() => {
      try {
        if (!view.containerEl.isConnected) return;
        if (editingIds(view.canvas).length) return pollWhenIdle(view);
        run(view);
      } catch (e) { /* the view went away */ }
    }, 2000));
  };

  const open = async (view) => {

    const path = view.file && view.file.path;
    if (!path) return;
    const prev = seen.get(view);
    if (prev && prev.path === path) {
      // the same file again (reopened in this tab, or changed on disk / by sync):
      // fit again only when its text differs from what was last fitted
      let t = '';
      try { t = textOf(view); } catch (e) { return; }
      if (t && t !== prev.text) { prev.text = t; later(view); }
      return;
    }
    // wait for canvas DATA and a visible pane, not for node content; view.canvas
    // does not exist until the canvas view finishes loading, so it is guarded
    if (waiting.has(view)) return;
    waiting.add(view);
    const ready = () => {
      try { return !!(view.canvas && view.canvas.nodes && view.canvas.nodes.size && view.containerEl.offsetWidth); }
      catch (e) { return false; }
    };
    try {
      for (let i = 0; i < 100 && !ready(); i++) await wait(100);
    } finally { waiting.delete(view); }
    if (!ready()) {
      record(view, 'skipped', 'the canvas was not ready yet (no nodes or no width after 10 s)');
      // try again when it shows up (a tab opened in the background, a slow phone)
      window.setTimeout(() => { if (view.containerEl.isConnected) open(view); }, 2000);
      return;
    }
    const state = { path: path, text: '' };
    seen.set(view, state); // only after the canvas is usable, so a failure can retry
    try { state.text = textOf(view); } catch (e) { state.text = ''; }
    if (!view.__cafWrapped) {
      view.__cafWrapped = true;
      const canvas = view.canvas, original = canvas.requestSave;
      try {
        canvas.requestSave = function (...args) {
          const out = original.apply(this, args);
          const s = seen.get(view), t = textOf(view);
          if (s && s.text !== t) { s.text = t; later(view); } // text changed; moves and resizes are ignored
          return out;
        };
        plugin.register(() => {
          try { canvas.requestSave = original; } catch (e) { /* nothing to restore */ }
          window.clearTimeout(timers.get(view));
          delete view.__cafWrapped;
        });
      } catch (e) {
        if (plugin.status) plugin.status.hookError = String((e && e.message) || e);
      }
    }
    const first = await run(view);
    // a node whose text was not ready on the first pass is measured once more a
    // moment later; a canvas that already fits costs nothing (cached, no write)
    if (!first || (first.unmeasured && first.unmeasured.length)) window.setTimeout(() => {
      if (view.containerEl.isConnected) run(view);
    }, 1200);
  };

  const scan = () => plugin.app.workspace.getLeavesOfType('canvas').forEach((l) => open(l.view));
  if (plugin.app.vault && plugin.app.vault.on) {
    plugin.registerEvent(plugin.app.vault.on('modify', (file) => {
      for (const leaf of plugin.app.workspace.getLeavesOfType('canvas')) {
        try {
          const nodes = leaf.view.canvas.getData().nodes;
          if (nodes.some((n) => n.type === 'file' && n.file === file.path)) later(leaf.view);
        } catch (e) { /* view not loaded yet */ }
      }
    }));
  }
  plugin.app.workspace.onLayoutReady(scan);
  for (const ev of ['layout-change', 'active-leaf-change', 'file-open']) plugin.registerEvent(plugin.app.workspace.on(ev, scan));
  return { fitNow: run }; // wire to the manual command
}


// ---------- 4. SYMMETRY and one-shot OVERLAP REPAIR (pure, on plain data) ----------

const rectsOverlap = (a, b, tol) => {
  const t = tol || 0;
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > t && y > t;
};

// A row = notes in the same group whose vertical extents overlap and that sit
// next to each other. Nodes further apart than ROW_SPLIT gaps are separate rows.
const ROW_SPLIT = 4;
const vOverlap = (a, b) => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);

function parentGroupOf(n, groups) {
  let best = null;
  for (const g of groups) {
    if (g === n) continue;
    const inside = n.type === 'group'
      ? n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height
      : n.x + n.width / 2 >= g.x && n.x + n.width / 2 <= g.x + g.width &&
        n.y + n.height / 2 >= g.y && n.y + n.height / 2 <= g.y + g.height;
    if (!inside) continue;
    if (!best || g.width * g.height < best.width * best.height) best = g;
  }
  return best ? best.id : null;
}

function siblingRows(nodes, cfg) {
  const c = Object.assign({}, CFG, cfg);
  const gapLimit = Math.max(c.gap * ROW_SPLIT, 96);
  const groups = nodes.filter((n) => n.type === 'group');
  const buckets = new Map();
  for (const n of nodes) {
    if (!isNoteNode(n)) continue;
    const key = parentGroupOf(n, groups);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(n);
  }
  const rows = [];
  for (const bucket of buckets.values()) {
    const bands = [];
    for (const n of bucket.slice().sort((a, b) => a.y - b.y)) {
      const band = bands.find((b) => b.some((m) => vOverlap(m, n) >= 0.5 * Math.min(m.height, n.height)));
      if (band) band.push(n);
      else bands.push([n]);
    }
    for (const band of bands) {
      const sorted = band.slice().sort((a, b) => a.x - b.x);
      let seg = [sorted[0]];
      let right = sorted[0].x + sorted[0].width;
      for (const n of sorted.slice(1)) {
        if (n.x - right <= gapLimit) {
          seg.push(n);
          right = Math.max(right, n.x + n.width);
        } else {
          if (seg.length > 1) rows.push(seg);
          seg = [n];
          right = n.x + n.width;
        }
      }
      if (seg.length > 1) rows.push(seg);
    }
  }
  return rows;
}

/**
 * Grow-only row symmetry: every node in a row takes the row's tallest height.
 * Row membership comes from the geometry before the pass (original), so a node
 * that grew tall mid-pass cannot merge two rows together.
 */
function applySymmetry(nodes, cfg, original) {
  const c = Object.assign({}, CFG, cfg);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let touched = false;
  for (const row of siblingRows(original || nodes, c)) {
    const live = row.map((n) => byId.get(n.id) || n);
    const tallest = Math.max.apply(null, live.map((n) => n.height));
    for (const n of live) {
      if (n.height >= tallest) continue;
      growHeight(nodes, n, tallest, c);
      touched = true;
    }
  }
  return touched;
}

/**
 * One-shot repair for overlaps that already exist on a canvas. The automatic
 * pass never moves a node to fix an old overlap; this does, when the user asks.
 */
function repairOverlaps(nodes, cfg) {
  const c = Object.assign({}, CFG, cfg);
  const groups = nodes.filter((n) => n.type === 'group');
  const parents = new Map();
  for (const n of nodes) parents.set(n.id, parentGroupOf(n, groups));
  const order = nodes.filter((n) => n.type !== 'group').slice()
    .sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1));
  let moved = 0;
  for (let iter = 0; iter < Math.min(500, Math.max(60, order.length * 4)); iter++) {
    let any = false;
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const a = order[i], b = order[j];
        if (!rectsOverlap(a, b, 0)) continue; // any real overlap, however small
        const dx = Math.abs(a.x + a.width / 2 - (b.x + b.width / 2));
        const dy = Math.abs(a.y + a.height / 2 - (b.y + b.height / 2));
        if (dx >= dy) {
          if (a.x <= b.x) b.x = Math.round(a.x + a.width + c.gap);
          else a.x = Math.round(b.x + b.width + c.gap);
        } else {
          if (a.y <= b.y) b.y = Math.round(a.y + a.height + c.gap);
          else a.y = Math.round(b.y + b.height + c.gap);
        }
        any = true;
        moved++;
      }
    }
    if (!any) break;
  }
  // a group follows the nodes that belonged to it before the repair, innermost first
  for (const g of groups.slice().sort((a, b) => a.width * a.height - b.width * b.height)) {
    const kids = nodes.filter((n) => n.id !== g.id && parents.get(n.id) === g.id);
    if (!kids.length) continue;
    const left = Math.min(g.x, ...kids.map((k) => k.x - c.groupPad));
    const top = Math.min(g.y, ...kids.map((k) => k.y - c.groupPad));
    const right = Math.max(g.x + g.width, ...kids.map((k) => k.x + k.width + c.groupPad));
    const bottom = Math.max(g.y + g.height, ...kids.map((k) => k.y + k.height + c.groupPad));
    g.x = Math.round(left);
    g.y = Math.round(top);
    g.width = Math.round(right - left);
    g.height = Math.round(bottom - top);
  }
  return moved;
}

function findOverlaps(nodes, tol) {
  const leaves = nodes.filter((n) => n.type !== 'group');
  const pairs = [];
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      if (rectsOverlap(leaves[i], leaves[j], tol || 0)) pairs.push([leaves[i].id, leaves[j].id]);
    }
  }
  return pairs;
}

// ---------- 4b. PROBE: what this Obsidian actually renders ----------
// The measuring shell below copies canvas class names from memory. This reads the
// real ones off the open canvas so a report can say whether the guess still holds.
function chainOf(el, depth) {
  const parts = [];
  let cur = el;
  for (let i = 0; i < (depth || 6) && cur && cur.tagName; i++) {
    const cls = typeof cur.className === 'string' ? cur.className.trim().split(/\s+/).filter(Boolean).join('.') : '';
    parts.push(cur.tagName.toLowerCase() + (cls ? '.' + cls : ''));
    cur = cur.firstElementChild;
  }
  return parts.join(' > ');
}

async function probe(env, view) {
  const out = { at: Date.now(), path: (view.file && view.file.path) || '', paneWidth: 0, nodes: -1, mounted: 0, shell: {}, sample: null, measure: null, editing: [] };
  try { out.paneWidth = view.containerEl.offsetWidth; } catch (e) { out.paneWidth = -1; }
  try { out.nodes = view.canvas && view.canvas.nodes ? view.canvas.nodes.size : -1; } catch (e) { out.nodes = -1; }
  const sel = {
    'canvas-node': '.canvas-node',
    'canvas-node-container': '.canvas-node-container',
    'canvas-node-content': '.canvas-node-content',
    'markdown-embed-content': '.markdown-embed-content',
    'markdown-preview-view': '.markdown-preview-view',
    'markdown-preview-sizer': '.markdown-preview-sizer',
  };
  for (const k of Object.keys(sel)) {
    try { out.shell[k] = view.containerEl.querySelectorAll(sel[k]).length; } catch (e) { out.shell[k] = -1; }
  }

  let all = [];
  try { all = Array.from(view.canvas.nodes.values()); } catch (e) { all = []; }

  // how the edit guard sees each node: this is what stopped every pass on the phone
  for (const n of all.slice(0, 4)) {
    const d = dataOf(n);
    let kind = 'undefined';
    let value = null;
    try {
      const v = n.isEditing;
      kind = typeof v;
      value = typeof v === 'function' ? 'a function' : String(v);
    } catch (e) { kind = 'throws'; value = String((e && e.message) || e); }
    out.editing.push({ id: n.id, type: d.type || '?', isEditing: kind, value: value });
  }

  // a node whose content is really in the DOM, preferring a text node
  try {
    const mounted = all.filter((n) => {
      try { return n.nodeEl && n.nodeEl.querySelector('.canvas-node-content'); } catch (e) { return false; }
    });
    out.mounted = mounted.length;
    const withPreview = mounted.filter((n) => {
      try { return n.nodeEl.querySelector('.canvas-node-content .markdown-preview-view'); } catch (e) { return false; }
    });
    const pick = withPreview.find((n) => dataOf(n).type === 'text') || withPreview[0] || mounted.find((n) => dataOf(n).type === 'text') || mounted[0];
    if (pick) {
      const content = pick.nodeEl.querySelector('.canvas-node-content');
      out.sample = {
        id: pick.id,
        type: dataOf(pick).type || '?',
        outer: String(pick.nodeEl.className || ''),
        content: content ? String(content.className || '') : '(no .canvas-node-content found)',
        chain: chainOf(content || pick.nodeEl, 5),
        previewInDom: !!(content && content.querySelector('.markdown-preview-view')),
      };
    } else {
      out.sample = { error: 'none of the ' + all.length + ' nodes has its content in the DOM' };
    }
  } catch (e) {
    out.sample = { error: String((e && e.message) || e) };
  }

  // measure a real text node: that is the case the fit depends on
  try {
    const textNode = all.find((n) => {
      const d = dataOf(n);
      return d.type === 'text' && String(d.text || '').trim().length > 0;
    }) || all.find((n) => dataOf(n).type === 'text');
    if (textNode) {
      const data = dataOf(textNode);
      const src = await sourceOf(env, data);
      if (src) {
        const m = await measure(env, view, src.markdown, src.path, data.width, { currentHeight: data.height, dir: 'auto' });
        out.measure = {
          id: data.id,
          width: data.width,
          height: m ? m.height : null,
          chars: String(src.markdown || '').length,
          contentHeight: m ? m.contentHeight : null,
          spacer: m ? m.spacer : null,
          style: m ? m.style : null,
        };
      }
    } else {
      out.measure = { id: '', width: 0, height: null, error: 'this canvas has no text node to test' };
    }
  } catch (e) {
    out.measure = { id: '', width: 0, height: null, error: String((e && e.message) || e) };
  }
  // the same node, as the app itself rendered it: the ground truth for the shell
  try {
    const mounted = all.filter((n) => {
      try { return n.nodeEl && n.nodeEl.querySelector('.canvas-node-content .markdown-preview-sizer'); } catch (e) { return false; }
    });
    const pick = mounted.find((n) => dataOf(n).type === 'text') || mounted[0];
    if (pick) {
      const data = dataOf(pick);
      const content = pick.nodeEl.querySelector('.canvas-node-content');
      const sizer = content.querySelector('.markdown-preview-sizer');
      out.dom = {
        id: data.id,
        type: data.type || '?',
        width: data.width,
        height: data.height,
        sizer: sizer ? Math.round(sizer.scrollHeight) : null,
        sizerWidth: sizer ? Math.round(sizer.clientWidth) : null,
        box: Math.round(content.getBoundingClientRect().height),
        dir: content.getAttribute('dir') || '(none)',
      };
    }
  } catch (e) { /* nothing mounted to compare against */ }
  if (out.measure && out.measure.height === null && env.__cafLastMeasureFail) out.measureFail = env.__cafLastMeasureFail;
  return out;
}

// ---------- 5. REPORT ----------

const clock = (ms) => (ms ? new Date(ms).toLocaleTimeString() : '?');

// `status` is the plugin's own record of whether a fit ever ran, and what the
// open canvas actually looks like. A fit that wrote nothing and a fit that never
// started must never read the same.
function formatReport(report, status) {
  const st = status || {};
  const lines = [];
  lines.push('Canvas Auto-Fit ' + (st.version || '?'));
  lines.push('Obsidian app version: ' + (st.appVersion || 'unknown'));
  lines.push('Obsidian API version: ' + (st.apiVersion || 'unknown') + '  ·  platform: ' + (st.platform || 'unknown'));
  lines.push('plugin loaded ' + clock(st.loadedAt) + '  ·  ' + (st.attempts || 0) + ' fit attempt(s) this session');
  if (st.last) {
    lines.push('last attempt ' + clock(st.last.at) + '  ·  ' + String(st.last.outcome || '?').toUpperCase() +
      (st.last.ms != null ? '  ·  ' + st.last.ms + ' ms' : '') +
      (st.last.reason ? '  ·  ' + st.last.reason : '') +
      (st.last.path ? '  ·  ' + st.last.path : ''));
  } else {
    lines.push('last attempt: NONE since the plugin loaded');
  }
  if (st.hookError) lines.push('could not hook canvas saves: ' + st.hookError + ' (the fit still runs; typing will not re-trigger it)');
  if (st.errors && st.errors.length) lines.push('last error: ' + st.errors[st.errors.length - 1]);

  const pr = st.probe;
  if (pr) {
    lines.push('');
    lines.push('canvas now: ' + (pr.nodes >= 0 ? pr.nodes + ' nodes' : 'canvas not readable') + '  ·  pane ' + pr.paneWidth + ' px' + (pr.path ? '  ·  ' + pr.path : ''));
    if (pr.mounted !== undefined) lines.push('nodes with their content in the DOM: ' + pr.mounted + ' of ' + pr.nodes);
    if (pr.shell) lines.push('classes found here: ' + Object.keys(pr.shell).map((k) => '.' + k + '=' + pr.shell[k]).join('  '));
    if (pr.sample && pr.sample.chain) lines.push('one real node (' + (pr.sample.id || '?') + ', ' + (pr.sample.type || '?') + '): ' + pr.sample.chain);
    if (pr.sample && pr.sample.error) lines.push('could not read a real node: ' + pr.sample.error);
    if (pr.editing && pr.editing.length) {
      lines.push('edit guard sees: ' + pr.editing.map((e) => e.id + ' [' + e.type + '] isEditing=' + e.isEditing + (e.value !== null ? ' (' + e.value + ')' : '')).join('  ·  '));
    }
    if (pr.measure) {
      lines.push('measure test: ' + (pr.measure.id || '?') + ' at ' + pr.measure.width + ' px -> ' +
        (pr.measure.height === null ? 'COULD NOT BE MEASURED' + (pr.measure.error ? ' (' + pr.measure.error + ')' : '') : pr.measure.height + ' px high') +
        (pr.measure.chars ? ' (' + pr.measure.chars + ' characters of markdown' + (pr.measure.contentHeight != null ? ', text block ' + pr.measure.contentHeight + ' px + ' + pr.measure.spacer + ' px centring space' : '') + ')' : ''));
    }
    if (pr.measure && pr.measure.style) {
      lines.push('shell style: font ' + pr.measure.style.fontSize + ' / line ' + pr.measure.style.lineHeight + ', text width ' + pr.measure.style.width + ' px');
    }
    if (pr.dom) {
      lines.push('the app\'s own render of ' + pr.dom.id + ' (' + pr.dom.type + ', ' + pr.dom.width + 'x' + pr.dom.height + ', dir=' + pr.dom.dir + '): text ' + pr.dom.sizer + ' px tall in a ' + pr.dom.sizerWidth + ' px wide box, inside a ' + pr.dom.box + ' px box');
      if (pr.measure && pr.measure.height !== null) {
        lines.push('shell vs the app for that node: ' + pr.measure.height + ' px needed by the shell' + (pr.measure.id === pr.dom.id ? '' : ' (measured on ' + pr.measure.id + ')'));
      }
    }
    if (pr.measureFail) {
      lines.push('why measurement failed: shell height ' + pr.measureFail.shellHeight + ', content height ' + pr.measureFail.contentHeight +
        ', ' + pr.measureFail.children + ' rendered block(s), ' + pr.measureFail.markdownChars + ' characters of markdown, shell "' + pr.measureFail.shellClass + '"');
    }
  }

  lines.push('');
  if (!report) {
    lines.push('No fit has finished in this session, so there are no per-node rows.');
    return lines.join('\n');
  }
  const rows = (report.rows || []).slice();
  const wrote = rows.filter((x) => x.wrote).length;
  lines.push('summary: ' + rows.length + ' text/note nodes, ' + wrote + ' written, ' + (rows.length - wrote) + ' untouched');
  if (report.capped && report.capped.length) lines.push('hit the height cap: ' + report.capped.join(', '));
  if (report.wide && report.wide.length) lines.push('wider than the max width: ' + report.wide.join(', '));
  if (report.groupHeld && report.groupHeld.length) lines.push('held inside their group (took height instead of width): ' + report.groupHeld.join(', '));
  if (report.unmeasured && report.unmeasured.length) lines.push('could not be measured: ' + report.unmeasured.join(', '));
  lines.push('pass: took ' + (report.ms || 0) + ' ms, ' + (report.passes || 1) + ' sweep(s)' +
    (report.replans ? ', re-measured ' + report.replans + ' time(s) because the canvas moved' : ''));
  if (report.movedAway) lines.push('left ' + report.movedAway + ' node(s) alone because they changed while measuring');
  lines.push('');
  for (const row of rows) {
    const req = row.required ? row.required.width + 'x' + row.required.height : '-';
    const to = row.to ? row.to.width + 'x' + row.to.height + ' @ ' + row.to.x + ',' + row.to.y : '-';
    lines.push(
      row.id + ' [' + (row.type || '?') + '] ' + (row.wrote ? 'WRITTEN' : 'untouched') +
        ' | needs ' + req + ' | was ' + (row.from ? row.from.width + 'x' + row.from.height : '?') +
        ' | now ' + to + ' | ' + (row.step || '')
    );
  }
  return lines.join('\n');
}

class ReportModal extends Modal {
  constructor(app, text) {
    super(app);
    this.text = text;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    this.setTitle ? this.setTitle('Canvas Auto-Fit report') : contentEl.createEl('h3', { text: 'Canvas Auto-Fit report' });
    const pre = contentEl.createEl('pre');
    pre.setText(this.text);
    pre.addClass('caf-report-text');
  }

  onClose() {
    this.contentEl.empty();
  }
}

// ---------- 6. THE PLUGIN ----------

// A number setting, where 0 is a real value (no gap, no margin): only a missing or
// non-numeric value falls back to the default.
function numberSetting(value, fallback, min) {
  const n = Number(value);
  return Number.isFinite(n) && n >= (min || 0) ? n : fallback;
}

function coreConfigOf(settings) {
  const s = settings || {};
  return {
    enabled: !!s.enabled,
    maxWidth: numberSetting(s.maxWidth, DEFAULTS.maxWidth, 120),
    maxHeight: numberSetting(s.maxHeight, DEFAULTS.maxHeight, 200),
    gap: numberSetting(s.gap, DEFAULTS.gap, 0),
    groupPad: numberSetting(s.groupPad, DEFAULTS.groupPad, 0),
    pad: numberSetting(s.pad, DEFAULTS.pad, 0),
    header: numberSetting(s.header, DEFAULTS.header, 0),
    symmetry: !!s.symmetry,
  };
}

class CanvasAutoFitPlugin extends obsidian.Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new CanvasAutoFitSettingTab(this.app, this));
    this.reports = new WeakMap();
    this.status = { loadedAt: Date.now(), attempts: 0, last: null, hookError: null, errors: [] };
    this.env = { app: this.app, MarkdownRenderer: MarkdownRenderer, Component: Component, measureCache: new Map(), unloaded: false };
    this.env.widths = this.settings.widths || {};
    this.env.saveWidths = () => {
      this.settings.widths = this.env.widths;
      this.saveData(this.settings);
    };
    // a theme, font or snippet change changes every measurement
    this.registerEvent(this.app.workspace.on('css-change', () => this.env.measureCache.clear()));
    this.register(() => { this.env.unloaded = true; this.env.measureCache.clear(); window.clearTimeout(this.settingsTimer); });
    this.core = install(this, this.env, () => this.coreConfig());

    this.addCommand({
      id: 'show-report',
      name: 'Show last auto-fit report',
      callback: async () => {
        const view = this.canvasView();
        const report = (view && this.reports.get(view)) || this.lastReport || null;
        let pr = null;
        if (view) {
          try { pr = await probe(this.env, view); } catch (e) { pr = { error: String((e && e.message) || e) }; }
        }
        const status = {
          version: (this.manifest && this.manifest.version) || '?',
          appVersion: await appVersionOf(this.app),
          apiVersion: apiVersion,
          platform: (function () { try { return Platform.isMobile ? 'mobile' : 'desktop'; } catch (e) { return 'unknown'; } })(),
          loadedAt: this.status.loadedAt,
          attempts: this.status.attempts,
          last: this.status.last,
          hookError: this.status.hookError,
          errors: this.status.errors,
          probe: pr,
        };
        new ReportModal(this.app, formatReport(report, status)).open();
      },
    });

    // Every command below needs an open canvas, so it only shows in the command
    // palette (and the mobile toolbar) while one is open.
    const onCanvas = (fn) => (checking) => {
      const view = this.canvasView();
      if (!view) return false;
      if (!checking) fn(view);
      return true;
    };
    const selectedNotes = (view) => {
      const sel = view.canvas && view.canvas.selection;
      const ids = new Set();
      if (sel) for (const node of sel) if (node && node.id) ids.add(node.id);
      return ids;
    };
    const afterFit = (view, report, verb) => {
      if (!report) {
        const last = this.status.last;
        new Notice('Canvas Auto-Fit: nothing ran' + (last && last.reason ? ' (' + last.reason + ')' : '') + '.');
        return;
      }
      this.reports.set(view, report);
      this.lastReport = report;
      const n = report.undo ? report.undo.nodes.length : 0;
      new Notice('Canvas Auto-Fit: ' + (n ? n + ' node(s) ' + verb + '.' : 'nothing needed changing.'));
    };

    this.addCommand({
      id: 'run-now',
      name: 'Fit the whole canvas now',
      checkCallback: onCanvas(async (view) => {
        if (!this.core) { new Notice('Canvas Auto-Fit: the fitter did not load; check the console.'); return; }
        afterFit(view, await this.core.fitNow(view, { force: true }), 'resized');
      }),
    });

    this.addCommand({
      id: 'fit-selection',
      name: 'Fit selected nodes',
      checkCallback: onCanvas(async (view) => {
        const ids = selectedNotes(view);
        if (!ids.size) { new Notice('Canvas Auto-Fit: select one or more nodes first.'); return; }
        if (!this.core) return;
        afterFit(view, await this.core.fitNow(view, { force: true, only: ids }), 'resized');
      }),
    });

    this.addCommand({
      id: 'shrink-selection',
      name: 'Shrink selected nodes to fit their text',
      checkCallback: onCanvas(async (view) => {
        const ids = selectedNotes(view);
        if (!ids.size) { new Notice('Canvas Auto-Fit: select one or more nodes first.'); return; }
        if (!this.core) return;
        afterFit(view, await this.core.fitNow(view, { force: true, only: ids, mode: 'shrink' }), 'shrunk');
      }),
    });

    // One command to pause and resume: same as the "Auto-fit canvas nodes" switch in settings,
    // so the choice is remembered after a restart.
    this.addCommand({
      id: 'toggle-auto-fit',
      name: 'Pause or resume auto-fit',
      icon: 'scaling',
      callback: async () => {
        this.settings.enabled = !this.settings.enabled;
        await this.saveData(this.settings);
        new Notice(this.settings.enabled
          ? 'Canvas Auto-Fit resumed: canvases are fitted again.'
          : 'Canvas Auto-Fit paused: nothing is resized until you run this command again.');
        if (this.settings.enabled) {
          const view = this.canvasView();
          if (view && this.core) this.core.fitNow(view);
        }
      },
    });

    this.addCommand({
      id: 'repair-overlaps',
      name: 'Repair overlapping nodes on this canvas',
      checkCallback: onCanvas(() => this.repairNow()),
    });
  }

  coreConfig() {
    return coreConfigOf(this.settings);
  }

  canvasView() {
    const leaf = this.app.workspace.getMostRecentLeaf && this.app.workspace.getMostRecentLeaf();
    const active = leaf && leaf.view;
    if (active && active.getViewType && active.getViewType() === 'canvas' && active.canvas) return active;
    const views = this.app.workspace.getLeavesOfType('canvas').map((l) => l.view).filter((v) => v && v.canvas);
    return views.length ? views[0] : null;
  }

  repairNow() {
    const view = this.canvasView();
    const canvas = view && view.canvas;
    if (!canvas) {
      new Notice('Canvas Auto-Fit: open a canvas first.');
      return;
    }
    const data = canvas.getData();
    const nodes = data.nodes.map((n) => Object.assign({}, n));
    const before = findOverlaps(nodes, 0).length;
    if (before === 0) {
      new Notice('Canvas Auto-Fit: no overlapping nodes on this canvas.');
      return;
    }
    repairOverlaps(nodes, this.coreConfig());
    const changes = nodes.filter((n, i) => ['x', 'y', 'width', 'height'].some((k) => n[k] !== data.nodes[i][k]));
    write(canvas, changes);
    new Notice('Canvas Auto-Fit: repaired ' + (before - findOverlaps(nodes, 0).length) + ' overlapping pair(s).');
  }

  async loadSettings() {
    const saved = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULTS, saved);
    // 1.0.19: row matching is off by default. Settings saved before then carry the
    // old default (on), so turn it off once; a choice made after this is kept.
    if (!saved.settingsVersion || saved.settingsVersion < 2) {
      this.settings.symmetry = false;
      this.settings.settingsVersion = 2;
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    // typing "640" in a number field saves three times: fit once, after the typing stops
    window.clearTimeout(this.settingsTimer);
    this.settingsTimer = window.setTimeout(() => {
      const view = this.canvasView();
      if (view && this.core && this.settings.enabled && !this.env.unloaded) this.core.fitNow(view);
    }, 800);
  }
}

class CanvasAutoFitSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Auto-fit canvas nodes')
      .setDesc('Grow every text and note node until its whole text is visible. Runs by itself when a canvas opens and when text changes.')
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.enabled).onChange(async (v) => {
          this.plugin.settings.enabled = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Match heights in a row')
      .setDesc('Off (default): each node grows only as much as its own text needs. On: every node in a row also grows to the height of the tallest one, even with empty space inside.')
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.symmetry).onChange(async (v) => {
          this.plugin.settings.symmetry = v;
          await this.plugin.saveSettings();
        })
      );

    const num = (name, desc, key, min) =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) =>
        t.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isFinite(n) && n >= min) {
            this.plugin.settings[key] = n;
            await this.plugin.saveSettings();
          }
        })
      );

    num('Widest a node may grow', 'Long text widens up to this, then only gets taller. In pixels.', 'maxWidth', 120);
    num('Tallest a node may grow', 'A node never grows taller than this. In pixels.', 'maxHeight', 200);
    num('Space between nodes', 'Gap left between nodes. In pixels.', 'gap', 0);
    num('Margin inside groups', 'Room a group keeps around the nodes inside it. In pixels.', 'groupPad', 0);
  }
}

module.exports = CanvasAutoFitPlugin;
module.exports.__test = {
  plan: plan,
  shrinkPlan: shrinkPlan,
  growWidth: growWidth,
  roomLeft: roomLeft,
  placeGrowth: placeGrowth,
  layoutContext: layoutContext,
  editingIds: editingIds,
  editableNode: editableNode,
  write: write,
  growHeight: growHeight,
  repairOverlaps: repairOverlaps,
  findOverlaps: findOverlaps,
  applySymmetry: applySymmetry,
  columnMates: columnMates,
  siblingRows: siblingRows,
  formatReport: formatReport,
  centringSpace: centringSpace,
  stillAsPlanned: stillAsPlanned,
  fitGroups: fitGroups,
  separateNewOverlaps: separateNewOverlaps,
  rememberWidths: rememberWidths,
  coreConfigOf: coreConfigOf,
  hashText: hashText,
  cacheGet: cacheGet,
  cachePut: cachePut,
  MEASURE_CACHE_MAX: MEASURE_CACHE_MAX,
  runPass: runPass,
  CFG: CFG,
  PluginClass: CanvasAutoFitPlugin,
};
