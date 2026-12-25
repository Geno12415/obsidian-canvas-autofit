/*
 * Canvas Auto-Fit — an Obsidian plugin.
 *
 * Idea and original behaviour (auto-resizing a canvas node to its text) come from
 * Quorafind/Obsidian-Node-Auto-Resize by Boninall. That project ships no LICENSE
 * file (its package.json only says "MIT" in a metadata field), so no code is
 * reused here; this is an independent implementation.
 *
 * This plugin adds: automatic application on every canvas (no command needed),
 * row symmetry, recursive group growth, grow-only sizing, and one-step undo.
 */
'use strict';

const { Plugin, PluginSettingTab, Setting, Notice, Modal } = require('obsidian');

const DEFAULTS = {
  enabled: true,
  symmetry: true,
  maxWidth: 640,
  contentPadding: 24,
  groupPadding: 24,
  gap: 24,
  widen: true,
  maxHeight: 4000,
};

/* ------------------------------------------------------------------ *
 * Pure geometry. No Obsidian, no DOM: everything here is unit tested.
 * A "box" is {x, y, width, height}. A canvas data object is
 * {nodes: [...], edges: [...]} as stored in a .canvas file.
 * ------------------------------------------------------------------ */

function round(n) {
  return Math.round(n);
}

function cloneBox(n) {
  return { id: n.id, type: n.type, file: n.file, x: n.x, y: n.y, width: n.width, height: n.height };
}

function isGroup(n) {
  return n.type === 'group';
}

function isEligible(n) {
  if (!n || isGroup(n)) return false;
  if (n.type === 'text') return true;
  if (n.type === 'file' && typeof n.file === 'string') return /\.md$/i.test(n.file);
  return false;
}

// How long after a canvas appears to try again. Slow phones take a second or
// more to paint node contents, so the window has to outlast that.
const RETRY_DELAYS = [100, 300, 600, 1000, 1500, 2500, 4000, 6000];

function cumulativeRetryTimes() {
  let total = 0;
  return RETRY_DELAYS.map((d) => (total += d));
}

function textSignature(node) {
  if (!node) return null;
  if (node.type === 'text') return 't:' + String(node.text == null ? '' : node.text);
  if (node.type === 'file') return 'f:' + String(node.file || '');
  return null;
}

/**
 * Nodes that still need measuring: the text changed since the last fit, or the
 * node is smaller than what we last fitted it to. A node whose text is
 * unchanged is never measured again, so it can never grow again.
 */
function selectForMeasure(data, state) {
  const out = [];
  for (const n of (data && data.nodes) || []) {
    if (!isEligible(n)) continue;
    // Every text and note node is measured on every pass. Skipping a node
    // because a record says it was fitted is how clipped text survived: the
    // record was trusted over what the node actually renders. A node is only
    // ever skipped once its own measurement says nothing overflows.
    out.push(n);
  }
  return out;
}

function recordFit(state, node, size) {
  if (!state || !node || !size) return;
  state.set(node.id, {
    sig: textSignature(node),
    width: Math.max(node.width, size.width),
    height: Math.max(node.height, size.height),
  });
}

function area(r) {
  return Math.max(0, r.width) * Math.max(0, r.height);
}

function centerOf(r) {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

function containsPoint(r, p) {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function overlapArea(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function rectContains(outer, inner) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function verticalOverlap(a, b) {
  return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
}

/**
 * Parent of every node. A text or note node belongs to the smallest group whose
 * rectangle holds its centre (Obsidian's own rule). A group belongs to the
 * smallest group whose rectangle holds the whole of it, which keeps nested
 * groups from claiming each other.
 */
function computeParents(nodes, seed) {
  const groups = nodes.filter(isGroup);
  const byId = new Map(groups.map((g) => [g.id, g]));
  const parent = new Map();
  for (const n of nodes) {
    let best = null;
    for (const g of groups) {
      if (g.id === n.id) continue;
      const holds = isGroup(n) ? rectContains(g, n) : containsPoint(g, centerOf(n));
      if (!holds) continue;
      if (!best || area(g) < area(best)) best = g;
    }
    // A node that outgrew its group still belongs to it: the group has to grow
    // around it rather than let it stick out, so the smallest group it is still
    // touching wins over a bigger one that happens to contain its centre.
    if (seed && seed.get(n.id)) {
      const home = byId.get(seed.get(n.id));
      if (home && overlapArea(home, n) > area(n) * 0.15) {
        if (!best || area(home) < area(best)) best = home;
      }
    }
    parent.set(n.id, best ? best.id : null);
  }
  return parent;
}

function bucketByParent(nodes, parent) {
  const buckets = new Map();
  for (const n of nodes) {
    const p = parent.get(n.id) || null;
    if (!buckets.has(p)) buckets.set(p, []);
    buckets.get(p).push(n);
  }
  return buckets;
}

/**
 * Rows inside one bucket: nodes whose vertical ranges overlap by at least half
 * of the shorter one sit in the same horizontal row. Returns arrays of nodes.
 */
function detectRows(bucket) {
  const seen = new Set();
  const rows = [];
  const linked = (a, b) => {
    const ov = verticalOverlap(a, b);
    const shorter = Math.min(a.height, b.height);
    return ov >= shorter * 0.5;
  };
  for (const n of bucket) {
    if (seen.has(n.id)) continue;
    const row = [n];
    seen.add(n.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of bucket) {
        if (seen.has(m.id)) continue;
        if (row.some((r) => linked(r, m))) {
          row.push(m);
          seen.add(m.id);
          grew = true;
        }
      }
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Symmetry: every node in a row takes the row's height and the row's top, so
 * the row reads as one even band. Heights only grow, never shrink.
 */
function applySymmetry(bucket) {
  let touched = false;
  for (const row of detectRows(bucket)) {
    if (row.length < 2) continue;
    const top = Math.min(...row.map((n) => n.y));
    const height = Math.max(...row.map((n) => n.height));
    for (const n of row) {
      const alignedY = Math.abs(n.y - top) <= 8 ? top : n.y;
      const grownH = Math.max(n.height, height);
      if (n.y !== alignedY || n.height !== grownH) {
        n.y = alignedY;
        n.height = grownH;
        touched = true;
      }
    }
  }
  return touched;
}

/**
 * Push siblings apart until nothing overlaps. The smaller penetration decides
 * the axis, and the node further along that axis moves, so the result is
 * deterministic and only ever grows the spread outwards.
 */
function resolveOverlaps(bucket, gap) {
  const list = bucket.slice().sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1));
  let moved = false;
  // Bound the sweeps by the number of boxes, not by a fixed guess: a crowded
  // canvas needs more sweeps, and a sweep that changes nothing ends the loop.
  const limit = Math.max(60, list.length * list.length * 2);
  for (let iter = 0; iter < limit; iter++) {
    let any = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        // Push along the axis that separates their centres (so a row stays a
        // row), and place the mover exactly at the other node's far edge plus
        // the gap.
        const dx = Math.abs(a.x + a.width / 2 - (b.x + b.width / 2));
        const dy = Math.abs(a.y + a.height / 2 - (b.y + b.height / 2));
        if (dx >= dy) {
          if (a.x <= b.x) b.x = round(a.x + a.width + gap);
          else a.x = round(b.x + b.width + gap);
        } else {
          if (a.y <= b.y) b.y = round(a.y + a.height + gap);
          else a.y = round(b.y + b.height + gap);
        }
        any = true;
        moved = true;
      }
    }
    if (!any) break;
  }
  return moved;
}

/**
 * Every group grows to contain its direct children plus a margin, deepest group
 * first. Groups only grow: a group the user sized by hand keeps its size.
 */
function growGroups(nodes, groupPadding, parentMap) {
  const groups = nodes.filter(isGroup).sort((a, b) => area(a) - area(b));
  const parent = parentMap || computeParents(nodes);
  let touched = false;
  for (const g of groups) {
    const kids = nodes.filter((n) => n.id !== g.id && parent.get(n.id) === g.id);
    if (kids.length === 0) continue;
    const minX = Math.min(...kids.map((k) => k.x)) - groupPadding;
    const minY = Math.min(...kids.map((k) => k.y)) - groupPadding;
    const maxX = Math.max(...kids.map((k) => k.x + k.width)) + groupPadding;
    const maxY = Math.max(...kids.map((k) => k.y + k.height)) + groupPadding;
    const left = Math.min(g.x, minX);
    const top = Math.min(g.y, minY);
    const right = Math.max(g.x + g.width, maxX);
    const bottom = Math.max(g.y + g.height, maxY);
    if (left !== g.x || top !== g.y || right - left !== g.width || bottom - top !== g.height) {
      g.x = round(left);
      g.y = round(top);
      g.width = round(right - left);
      g.height = round(bottom - top);
      touched = true;
    }
  }
  return touched;
}

function rectsIntersect(a, b, tolerance) {
  const t = tolerance || 0;
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > t && y > t;
}

/** Every pair of nodes whose rectangles still intersect. Groups are containers. */
function findOverlaps(data, tolerance) {
  const nodes = ((data && data.nodes) || []).filter((n) => n && !isGroup(n));
  const pairs = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (rectsIntersect(nodes[i], nodes[j], tolerance)) pairs.push([nodes[i].id, nodes[j].id]);
    }
  }
  return pairs;
}

/**
 * The width a node should take: the narrowest width that shows its text on one
 * line, never narrower than it is now (grow only), never wider than the cap.
 */
function chooseWidth(opts) {
  const o = opts || {};
  const current = Math.max(0, Number(o.current) || 0);
  const maxWidth = Math.max(120, Number(o.maxWidth) || DEFAULTS.maxWidth);
  const natural = Math.ceil(Number(o.natural) || 0);
  if (!isFinite(natural) || natural <= 0) return Math.min(current, maxWidth);
  return Math.max(Math.min(current, maxWidth), Math.min(natural, maxWidth));
}

/**
 * The width to set: the natural width, plus room for any text still running
 * past the edge. null means the node is clipped even at the cap and must count
 * as unfitted rather than be recorded as done.
 */
function widthForNode(opts) {
  const o = opts || {};
  const maxWidth = Math.max(120, Number(o.maxWidth) || DEFAULTS.maxWidth);
  const base = chooseWidth({ natural: o.natural, current: o.current, maxWidth: maxWidth });
  const hOverflow = Math.max(0, Number(o.hOverflow) || 0);
  if (hOverflow <= 4) return base;
  if (base >= maxWidth) return null;
  return Math.min(maxWidth, base + hOverflow + (Number(o.padding) || 0));
}

/** Overlaps and group margins only: used to clean up after a write. */
function separate(data, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {}, { symmetry: false });
  return planFit(data, {
    symmetry: false,
    gap: o.gap,
    groupPadding: o.groupPadding,
    maxHeight: o.maxHeight,
    desired: () => null,
  });
}

/**
 * The diagnostic report as plain text. Pure, so the tests can read it.
 */
function formatReport(report, data) {
  const r = report || {};
  const nodes = (r.nodes || []).slice();
  const fitted = nodes.filter((n) => n.status === 'fitted').length;
  const skipped = nodes.length - fitted;
  const lines = [];
  lines.push('Canvas Auto-Fit report');
  lines.push(
    'summary: ' + nodes.length + ' nodes found, ' + fitted + ' fitted, ' + skipped + ' skipped' +
      ' | canvas: ' + ((data && data.nodes && data.nodes.length) || 0) + ' nodes'
  );
  lines.push(
    'passes: ' + (r.attempts || 0) + ' attempts, last trigger: ' + (r.lastTrigger || 'none') +
      ', last pass took ' + (r.lastDuration || 0) + ' ms' +
      (r.firstMeasurableMs === null || r.firstMeasurableMs === undefined
        ? ', nothing measurable yet'
        : ', first measurable content after ' + r.firstMeasurableMs + ' ms')
  );
  lines.push('written this pass: ' + (r.written || 0) + (r.capped && r.capped.length ? ', capped: ' + r.capped.join(', ') : ''));
  lines.push(
    r.fittedOnAttempt
      ? 'fitted on pass ' + r.fittedOnAttempt + ' (trigger: ' + (r.fittedOnTrigger || '?') + ', ' +
        (r.fittedAtMs || 0) + ' ms after the canvas appeared)'
      : 'nothing fitted yet in this session'
  );
  lines.push(
    'verify rounds (overlapping pairs found): ' +
      ((r.rounds && r.rounds.length) ? r.rounds.join(', ') : 'none')
  );
  lines.push('');
  for (const n of nodes) {
    const before = n.before ? n.before.width + 'x' + n.before.height + ' @ ' + n.before.x + ',' + n.before.y : '?';
    const after = n.after ? n.after.width + 'x' + n.after.height + ' @ ' + n.after.x + ',' + n.after.y : '-';
    lines.push(
      n.id + ' [' + (n.type || '?') + '] ' + n.status.toUpperCase() +
        (n.reason ? ' (' + n.reason + ')' : '') +
        (n.measured ? ' | measured on attempt ' + n.measuredOnAttempt : ' | not measured') +
        ' | before ' + before + ' | after ' + after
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
    contentEl.createEl('h3', { text: 'Canvas Auto-Fit report' });
    const pre = contentEl.createEl('pre');
    pre.setText(this.text);
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.fontSize = '11px';
    pre.style.userSelect = 'text';
  }

  onClose() {
    this.contentEl.empty();
  }
}

/** Geometry of every node, for putting the canvas back exactly as it was. */
function snapshotOf(data) {
  return {
    nodes: ((data && data.nodes) || []).map((n) => ({ id: n.id, x: n.x, y: n.y, width: n.width, height: n.height })),
  };
}

/** The changes that put the live canvas back to a snapshot. */
function restorePlan(snapshot, current) {
  const live = new Map(((current && current.nodes) || []).map((n) => [n.id, n]));
  const changes = [];
  for (const saved of (snapshot && snapshot.nodes) || []) {
    const n = live.get(saved.id);
    if (!n) continue;
    if (n.x !== saved.x || n.y !== saved.y || n.width !== saved.width || n.height !== saved.height) {
      changes.push({ id: saved.id, x: saved.x, y: saved.y, width: saved.width, height: saved.height });
    }
  }
  return changes;
}

/**
 * The whole pass, as a pure function.
 *
 * data    - canvas data ({nodes: [...], edges: [...]}); never mutated
 * opts.desired(node) -> {width, height} | null   size the node needs to fit its
 *          content; only ever used to grow
 * opts.symmetry, opts.gap, opts.groupPadding
 *
 * Returns {changed, changes: [{id, x, y, width, height}], nodes}. When nothing
 * needs to change, `changes` is empty and the caller must not write anything.
 */
function planFit(data, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const source = (data && Array.isArray(data.nodes)) ? data.nodes : [];
  const nodes = source.filter((n) => n && typeof n.id === 'string').map(cloneBox);
  const before = new Map(nodes.map((n) => [n.id, Object.assign({}, n)]));
  // Membership is decided once, from the canvas as it was, so a node that grows
  // past its group's edge stays in that group instead of falling out of it.
  const parents = computeParents(nodes);
  const base = parents;

  if (typeof o.desired === 'function') {
    for (const n of nodes) {
      if (!isEligible(n)) continue;
      let need = null;
      try {
        need = o.desired(n);
      } catch (e) {
        need = null;
      }
      if (!need) continue;
      const w = Number(need.width);
      const h = Number(need.height);
      const capW = Math.max(120, Number(o.maxWidth) || DEFAULTS.maxWidth);
      const capH = Math.max(200, Number(o.maxHeight) || DEFAULTS.maxHeight);
      if (isFinite(w) && w > n.width) n.width = Math.min(round(w), capW);
      if (isFinite(h) && h > n.height) n.height = Math.min(round(h), capH);
    }
  }

  const leaves = nodes.filter((n) => !isGroup(n));
  let touched = true;
  let guard = 0;
  while (touched && guard++ < 20) {
    touched = false;
    if (o.symmetry) {
      for (const bucket of bucketByParent(nodes, computeParents(nodes, base)).values()) {
        const stretchable = bucket.filter(isEligible);
        if (stretchable.length > 1) touched = applySymmetry(stretchable) || touched;
      }
    }
    // Groups are containers, not obstacles: what must never overlap is the
    // nodes themselves, whatever group they sit in.
    touched = resolveOverlaps(leaves, o.gap) || touched;
    // Membership is re-read after each move, so a node that ends up sitting in
    // another group is adopted by it, and the next run agrees with this one.
    touched = growGroups(nodes, o.groupPadding, computeParents(nodes, base)) || touched;
  }

  const changes = [];
  for (const n of nodes) {
    const old = before.get(n.id);
    if (!old) continue;
    if (n.width < 1 || n.height < 1) continue;
    if (n.x !== old.x || n.y !== old.y || n.width !== old.width || n.height !== old.height) {
      changes.push({ id: n.id, x: n.x, y: n.y, width: n.width, height: n.height });
    }
  }
  return { changed: changes.length > 0, changes: changes, nodes: nodes };
}

/* ------------------------------------------------------------------ *
 * DOM measurement. Only ever reads sizes; never touches text.
 * ------------------------------------------------------------------ */

function canvasNodeEl(node) {
  return node && (node.nodeEl || node.el || node.containerEl) || null;
}

function contentBoxOf(el) {
  return el.querySelector('.canvas-node-content') || el;
}

const CONTENT_SELECTORS = [
  '.markdown-preview-sizer',
  '.markdown-preview-view',
  '.markdown-embed-content',
  '.cm-scroller',
  '.cm-content',
];

/**
 * How tall the node's content actually is, in canvas units. Returns null when
 * the node is not rendered yet (so the caller just leaves it alone).
 */
function measureContent(node, padding, maxHeight) {
  const el = canvasNodeEl(node);
  if (!el || !node.width) return null;
  const content = contentBoxOf(el);
  if (!content || !content.clientHeight) return null;
  const parts = [content];
  for (const sel of CONTENT_SELECTORS) {
    const found = content.querySelector(sel);
    if (found) parts.push(found);
  }
  let tallest = 0;
  let widest = 0;
  for (const part of parts) {
    tallest = Math.max(tallest, part.scrollHeight || 0);
    widest = Math.max(widest, part.scrollWidth || 0);
  }
  // Grow by the amount the text overflows, and by nothing else. A node whose
  // text already fits returns {fits}, so a second pass can never add to it.
  // A few pixels of rounding are not overflow: without this the padding would
  // be added again on every pass.
  const overflow = tallest - content.clientHeight;
  if (!isFinite(overflow)) return null;
  // Text running past the right edge is clipped, whatever the height says.
  // In RTL the text runs off to the left, where scrollWidth does not see it,
  // so compare the inner boxes with the content box as well.
  let protrude = 0;
  try {
    const box = content.getBoundingClientRect();
    for (const part of parts) {
      const r = part.getBoundingClientRect();
      if (!r.width || !box.width) continue;
      protrude = Math.max(protrude, Math.ceil(r.right - box.right), Math.ceil(box.left - r.left));
    }
  } catch (e) {
    protrude = 0;
  }
  const hOverflow = Math.max(0, Math.ceil(widest - content.clientWidth), protrude > 4 ? protrude : 0);
  if (overflow <= 4 && hOverflow <= 4) return { fits: true, hOverflow: 0 };
  if (overflow <= 4) return { fits: false, hOverflow: hOverflow, height: node.height };
  const height = Math.ceil(Math.min(node.height + overflow + padding, maxHeight));
  if (!isFinite(height) || height <= node.height) return { fits: false, hOverflow: hOverflow, height: node.height };
  return { height: height, overflow: overflow, hOverflow: hOverflow, fits: false };
}

/**
 * How wide the node's text would be on one line, in canvas units. Measured by
 * turning wrapping off for one read, then putting the style back.
 */
/**
 * Measure the content on its own, in a detached copy, so the box the node
 * currently has can never feed back into what we measure. Two reads:
 *   naturalWidthOf  - the text on one line, no wrapping, width auto
 *   heightAtWidth   - the height the text needs when wrapped at a given width
 */
function cloneInner(node) {
  const el = canvasNodeEl(node);
  if (!el) return null;
  const content = contentBoxOf(el);
  if (!content) return null;
  const inner =
    content.querySelector('.markdown-preview-sizer') ||
    content.querySelector('.cm-content') ||
    content.querySelector('.markdown-embed-content') ||
    content.firstElementChild ||
    content;
  const doc = el.ownerDocument;
  if (!doc || !doc.body) return null;
  return { content: content, inner: inner, doc: doc };
}

function measureInClone(node, opts) {
  const parts = cloneInner(node);
  if (!parts) return null;
  const host = parts.doc.createElement('div');
  host.setAttribute(
    'style',
    'position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;' +
      'width:' + (opts.width ? opts.width + 'px' : 'auto') + ';max-width:none;height:auto;overflow:visible;'
  );
  host.className = parts.content.className || '';
  let copy;
  try {
    copy = parts.inner.cloneNode(true);
  } catch (e) {
    return null;
  }
  copy.setAttribute(
    'style',
    'width:' + (opts.width ? '100%' : 'auto') + ';max-width:none;height:auto;overflow:visible;' +
      'white-space:' + (opts.nowrap ? 'nowrap' : 'normal') + ';'
  );
  host.appendChild(copy);
  let size = null;
  try {
    parts.doc.body.appendChild(host);
    const rect = copy.getBoundingClientRect();
    size = { width: Math.ceil(rect.width || 0), height: Math.ceil(rect.height || copy.scrollHeight || 0) };
  } catch (e) {
    size = null;
  } finally {
    try {
      host.remove();
    } catch (e) {
      /* nothing to clean up */
    }
  }
  if (!size || !isFinite(size.width) || !isFinite(size.height)) return null;
  if (size.width <= 0 && size.height <= 0) return null;
  return size;
}

function naturalWidthOf(node, padding) {
  const size = measureInClone(node, { nowrap: true });
  if (!size || size.width <= 0) return 0;
  const parts = cloneInner(node);
  const chrome = parts && parts.content.clientWidth ? Math.max(0, node.width - parts.content.clientWidth) : 0;
  return Math.ceil(size.width + chrome + padding);
}

function heightAtWidth(node, width, padding) {
  const size = measureInClone(node, { width: Math.max(60, width) });
  if (!size || size.height <= 0) return 0;
  const parts = cloneInner(node);
  const chrome = parts && parts.content.clientHeight ? Math.max(0, node.height - parts.content.clientHeight) : 0;
  return Math.ceil(size.height + chrome + padding);
}

function nextFrame(win) {
  return new Promise((resolve) => {
    if (win && typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
}

/** One canvas change should cost one undo. Best effort against internals. */
function pushHistory(canvas) {
  try {
    const hook = canvas && canvas.requestPushHistory;
    if (hook && typeof hook.run === 'function') {
      hook.run();
      return true;
    }
    if (typeof hook === 'function') {
      hook.call(canvas);
      return true;
    }
    if (canvas && canvas.history && typeof canvas.history.push === 'function') {
      canvas.history.push(canvas.getData());
      return true;
    }
  } catch (e) {
    /* older/newer Obsidian: leave the canvas alone */
  }
  return false;
}

function applyChanges(canvas, changes) {
  let applied = 0;
  for (const box of changes) {
    const node = canvas.nodes && canvas.nodes.get ? canvas.nodes.get(box.id) : null;
    if (!node) continue;
    try {
      if (typeof node.moveAndResize === 'function') node.moveAndResize(box);
      else {
        if (typeof node.moveTo === 'function') node.moveTo({ x: box.x, y: box.y });
        if (typeof node.resize === 'function') node.resize({ width: box.width, height: box.height });
      }
      applied++;
    } catch (e) {
      /* skip a node that refuses the change rather than break the pass */
    }
  }
  return applied;
}

const MAX_WRITES_PER_NODE = 5;
const GROWTH_FACTOR = 3;

/**
 * Apply a fit, never shrinking a node, never passing the absolute cap or three
 * times the size it had when the canvas was opened, and never writing a node
 * more than MAX_WRITES_PER_NODE times in one session.
 * Returns {written, capped, changes}.
 */
function applyFitChanges(canvas, changes, session, caps) {
  const written = [];
  const capped = [];
  const maxWidth = Math.max(120, Number(caps && caps.maxWidth) || DEFAULTS.maxWidth);
  const maxHeight = Math.max(200, Number(caps && caps.maxHeight) || DEFAULTS.maxHeight);
  for (const box of changes) {
    const node = canvas.nodes && canvas.nodes.get ? canvas.nodes.get(box.id) : null;
    if (!node) continue;
    const currentW = Number(node.width) || 0;
    const currentH = Number(node.height) || 0;
    let start = (session.startSizes && session.startSizes.get(box.id)) || { width: currentW, height: currentH };
    // A node smaller than the size we started from was changed outside this
    // session (a file restore, or an undo): that size is the new baseline.
    if (currentW > 0 && currentH > 0 && (currentW < start.width || currentH < start.height)) {
      start = { width: currentW, height: currentH };
      if (session.startSizes) session.startSizes.set(box.id, start);
      if (session.writes) session.writes.set(box.id, 0);
    }
    const ceilingW = Math.min(maxWidth, Math.max(start.width, start.width * GROWTH_FACTOR));
    const ceilingH = Math.min(maxHeight, Math.max(start.height, start.height * GROWTH_FACTOR));
    const width = Math.max(currentW, Math.min(Number(box.width) || 0, ceilingW));
    const height = Math.max(currentH, Math.min(Number(box.height) || 0, ceilingH));
    if (!isFinite(width) || !isFinite(height) || width <= 0 || height <= 0) continue;
    if (width === currentW && height === currentH && box.x === node.x && box.y === node.y) continue;
    const count = (session.writes && session.writes.get(box.id)) || 0;
    if (count >= MAX_WRITES_PER_NODE) {
      if (capped.indexOf(box.id) === -1) capped.push(box.id);
      continue;
    }
    try {
      if (typeof node.moveAndResize === 'function') node.moveAndResize({ x: box.x, y: box.y, width: width, height: height });
      else {
        if (typeof node.moveTo === 'function') node.moveTo({ x: box.x, y: box.y });
        if (typeof node.resize === 'function') node.resize({ width: width, height: height });
      }
      session.writes.set(box.id, count + 1);
      written.push({ id: box.id, x: box.x, y: box.y, width: width, height: height });
    } catch (e) {
      /* skip a node that refuses the change */
    }
  }
  return { written: written.length, capped: capped, changes: written };
}

/* ------------------------------------------------------------------ *
 * The plugin.
 * ------------------------------------------------------------------ */

class CanvasAutoFitPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new CanvasAutoFitSettingTab(this.app, this));
    this.states = new Map();
    this.timers = new Map();
    this.lastFit = new Map();

    this.app.workspace.onLayoutReady(() => this.attachAll());
    this.registerEvent(this.app.workspace.on('layout-change', () => this.attachAll()));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.attachAll()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.attachAll()));

    // Registered unconditionally, and with a plain callback: Obsidian hides a
    // command from the palette whenever a checkCallback says no, which would
    // make a diagnostic command invisible exactly when it is needed.
    this.addCommand({
      id: 'show-report',
      name: 'Show last auto-fit report',
      callback: () => {
        const view = this.anyCanvasView();
        const report = view && view.__cafReport;
        const data = view && view.canvas && typeof view.canvas.getData === 'function' ? view.canvas.getData() : null;
        if (!report) {
          new ReportModal(
            this.app,
            'No auto-fit has run in this session yet, so there is nothing to report.\n\n' +
              'Open a canvas, wait a few seconds, then run this command again.'
          ).open();
          return;
        }
        new ReportModal(this.app, formatReport(report, data)).open();
      },
    });

    this.addCommand({
      id: 'undo-last-fit',
      name: 'Undo last auto-fit on this canvas',
      callback: () => {
        const view = this.anyCanvasView();
        const done = view ? this.undoLastFit(view) : false;
        if (!done) {
          try {
            new Notice('Canvas Auto-Fit: there is no fit to undo on this canvas.');
          } catch (e) {
            /* no notice available */
          }
        }
      },
    });

    this.addCommand({
      id: 'run-now',
      name: 'Run auto-fit on the active canvas now',
      callback: () => {
        const view = this.anyCanvasView();
        if (view) this.runPass(view, 'manual');
      },
    });
  }

  onunload() {
    for (const state of this.states.values()) state.restore();
    this.states.clear();
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.kicks) {
      for (const timers of this.kicks.values()) for (const t of timers) clearTimeout(t);
      this.kicks.clear();
    }
  }

  /** Put the canvas back to the sizes and positions from before the last fit. */
  undoLastFit(view) {
    const canvas = view && view.canvas;
    const snapshot = this.lastFit && this.lastFit.get(view);
    if (!canvas || !snapshot) return false;
    const current = canvas.getData();
    const back = restorePlan(snapshot, current);
    if (back.length > 0) applyChanges(canvas, back);
    if (typeof canvas.requestSave === 'function') canvas.requestSave();
    pushHistory(canvas);
    this.lastFit.delete(view);
    const state = this.fitted && this.fitted.get(view);
    if (state) state.clear();
    return true;
  }

  /** Any canvas view we can work with, preferring the active one. */
  anyCanvasView() {
    const active = this.activeCanvasView();
    if (active) return active;
    if (this.lastReportView && this.lastReportView.canvas) return this.lastReportView;
    const views = this.canvasViews();
    return views.length ? views[0] : null;
  }

  activeCanvasView() {
    const leaf = this.app.workspace.activeLeaf;
    const view = leaf && leaf.view;
    return view && view.getViewType && view.getViewType() === 'canvas' ? view : null;
  }

  canvasViews() {
    return this.app.workspace
      .getLeavesOfType('canvas')
      .map((leaf) => leaf.view)
      .filter((view) => view && view.canvas);
  }

  attachAll() {
    const views = this.canvasViews();
    for (const view of views) this.attach(view);
    // A canvas opened a moment ago may still be a deferred leaf with no canvas
    // object yet. Look again shortly, a bounded number of times.
    if (views.length === 0) {
      this.misses = (this.misses || 0) + 1;
      if (this.misses <= 5 && !this.retryTimer) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.attachAll();
        }, 700);
      }
    } else {
      this.misses = 0;
    }
  }

  /** Wrap the canvas's own save/load calls so every change re-fits. */
  attach(view) {
    const canvas = view && view.canvas;
    if (!canvas || this.states.has(view)) return;
    const state = { view: view, restores: [] };
    const wrap = (key) => {
      const original = canvas[key];
      if (typeof original !== 'function') return;
      const plugin = this;
      const wrapper = function (...args) {
        const result = original.apply(this, args);
        if (!view.__cafApplying) plugin.schedule(view);
        return result;
      };
      try {
        canvas[key] = wrapper;
        state.restores.push(() => {
          if (canvas[key] === wrapper) canvas[key] = original;
        });
      } catch (e) {
        /* frozen object: the open/layout triggers still cover us */
      }
    };
    wrap('requestSave');
    wrap('importData');
    this.states.set(view, state);
    this.kick(view);
  }

  /**
   * Opening a canvas renders its nodes after the view exists, so a single pass
   * can arrive before anything is measurable. Try a few times; a pass that has
   * nothing to do costs nothing and writes nothing.
   */
  kick(view) {
    view.__cafKickAt = Date.now();
    if (!this.kicks) this.kicks = new Map();
    const old = this.kicks.get(view);
    if (old) for (const t of old) clearTimeout(t);
    let stopped = false;
    const timers = RETRY_DELAYS.map((delay, index) =>
      setTimeout(() => {
        if (stopped || !this.kicks || this.kicks.get(view) !== timers) return;
        const report = view.__cafReport;
        // Stop as soon as a pass found every text node measurable: there is
        // nothing left to wait for.
        if (index > 0 && report && report.attempts > 0 && report.unmeasurable === 0) {
          stopped = true;
          return;
        }
        this.runPass(view, 'open');
      }, delay)
    );
    this.kicks.set(view, timers);
  }

  /** A late render (or a lazily mounted canvas) still gets a pass. */
  observe(view, state) {
    if (state.observer || typeof MutationObserver === 'undefined') return;
    const target = view.containerEl || (view.canvas && view.canvas.wrapperEl) || null;
    if (!target) return;
    const plugin = this;
    try {
      const observer = new MutationObserver(() => {
        if (!view.__cafApplying) plugin.schedule(view, 800);
      });
      observer.observe(target, { childList: true, subtree: true });
      state.observer = observer;
      state.restores.push(() => observer.disconnect());
    } catch (e) {
      /* no observer available */
    }
  }

  schedule(view, delay) {
    if (!view || !view.canvas) return;
    const previous = this.timers.get(view);
    if (previous) clearTimeout(previous);
    const timer = setTimeout(() => {
      this.timers.delete(view);
      this.runPass(view, 'edit');
    }, typeof delay === 'number' ? delay : 500);
    this.timers.set(view, timer);
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.attachAll();
    for (const view of this.canvasViews()) this.schedule(view, 50);
  }

  /** Desired size for one rendered node: grow to fit, then widen if very tall. */
  async desiredSize(node, diag) {
    const why = (reason) => {
      if (diag) diag.reason = reason;
      return null;
    };
    const padding = this.settings.contentPadding;
    const maxWidth = Math.max(120, Number(this.settings.maxWidth) || DEFAULTS.maxWidth);
    const maxHeight = Math.max(200, Number(this.settings.maxHeight) || DEFAULTS.maxHeight);

    // Everything below is measured in a detached copy of the content, so this
    // method never writes to the canvas and never reads the box it is sizing.
    const natural = this.settings.widen ? naturalWidthOf(node, padding) : 0;
    if (diag) diag.naturalWidth = natural;
    const width = Math.max(node.width, Math.min(chooseWidth({ natural: natural, current: node.width, maxWidth: maxWidth }), maxWidth));
    const needed = heightAtWidth(node, width, padding);

    if (!needed) {
      // The clone could not be measured: fall back to the live box, height only.
      const measured = measureContent(node, padding, maxHeight);
      if (!measured) return why('could not measure: content not rendered yet');
      if (measured.fits) {
        if (diag) diag.reason = 'text already fits';
        return { width: node.width, height: node.height };
      }
      return { width: node.width, height: Math.min(maxHeight, Math.max(node.height, measured.height || node.height)) };
    }

    if (diag) diag.neededHeight = needed;
    const height = Math.min(maxHeight, Math.max(node.height, needed));
    if (width <= node.width && height <= node.height + 4) {
      if (diag) diag.reason = 'text already fits';
      return { width: node.width, height: node.height };
    }
    return { width: width, height: height };
  }

  /** Re-read the canvas and pull apart anything Obsidian left overlapping. */
  separateUntilClean(canvas, report, view) {
    const gap = Number(this.settings.gap) || DEFAULTS.gap;
    const groupPadding = Number(this.settings.groupPadding) || DEFAULTS.groupPadding;
    for (let round = 0; round < 3; round++) {
      const fresh = canvas.getData();
      if (!fresh || !Array.isArray(fresh.nodes)) return;
      const found = findOverlaps(fresh, 1).length;
      if (report) report.rounds.push(found);
      if (found === 0) return;
      const fix = separate(fresh, { gap: gap, groupPadding: groupPadding });
      if (!fix.changed) return;
      const session = this.sessions && this.sessions.get(view);
      if (!session) return;
      const moved = applyFitChanges(canvas, fix.changes, session, {
        maxWidth: Number(this.settings.maxWidth) || DEFAULTS.maxWidth,
        maxHeight: Number(this.settings.maxHeight) || DEFAULTS.maxHeight,
      });
      if (moved.written === 0) return;
    }
  }

  async runPass(view, trigger) {
    if (!this.settings.enabled) return;
    const canvas = view && view.canvas;
    if (!canvas || !canvas.nodes || typeof canvas.getData !== 'function') return;
    if (view.__cafApplying) return;
    view.__cafApplying = true;
    const startedAt = Date.now();
    try {
      const data = canvas.getData();
      if (!data || !Array.isArray(data.nodes)) return;
      if (!this.fitted) this.fitted = new Map();
      let state = this.fitted.get(view);
      if (!state) {
        state = new Map();
        this.fitted.set(view, state);
      }
      if (!this.sessions) this.sessions = new Map();
      let session = this.sessions.get(view);
      if (!session) {
        session = { startSizes: new Map(), writes: new Map(), capped: [], lastSignature: '' };
        for (const raw of data.nodes) {
          if (raw.width > 0 && raw.height > 0) session.startSizes.set(raw.id, { width: raw.width, height: raw.height });
        }
        this.sessions.set(view, session);
      }

      // ---- diagnostics only: this changes no behaviour ----
      const report = view.__cafReport || (view.__cafReport = { attempts: 0, rounds: [], firstMeasurableMs: null, nodes: [] });
      this.lastReportView = view;
      report.attempts += 1;
      report.lastTrigger = trigger || 'change';
      report.rounds = [];
      const entries = new Map();
      for (const raw of data.nodes) {
        const entry = {
          id: raw.id,
          type: raw.type || '',
          status: 'skipped',
          reason: '',
          before: { x: raw.x, y: raw.y, width: raw.width, height: raw.height },
          after: null,
        };
        if (raw.type === 'group') entry.reason = 'group, used as a container';
        else if (!isEligible(raw)) entry.reason = 'not a text or note node';
        entries.set(raw.id, entry);
      }
      const selected = selectForMeasure(data, state);
      const selectedIds = new Set(selected.map((n) => n.id));
      for (const entry of entries.values()) {
        if (!entry.reason && !selectedIds.has(entry.id)) entry.reason = 'text unchanged since its last fit';
      }
      // -----------------------------------------------------

      const sizes = new Map();
      let measurable = 0;
      for (const raw of selected) {
        const node = canvas.nodes.get(raw.id);
        if (!node) continue;
        const diag = entries.get(raw.id);
        const size = await this.desiredSize(node, diag);
        if (size) {
          sizes.set(raw.id, size);
          measurable += 1;
          if (diag) {
            diag.measuredOnAttempt = report.attempts;
            diag.measured = true;
          }
        }
      }
      report.unmeasurable = selected.length - measurable;
      if (report.firstMeasurableMs === null && measurable > 0) {
        report.firstMeasurableMs = Date.now() - (view.__cafKickAt || startedAt);
      }
      report.nodes = Array.from(entries.values());
      const before = snapshotOf(data);
      const plan = planFit(data, {
        symmetry: !!this.settings.symmetry,
        gap: Number(this.settings.gap) || DEFAULTS.gap,
        groupPadding: Number(this.settings.groupPadding) || DEFAULTS.groupPadding,
        desired: (n) => sizes.get(n.id) || null,
      });
      const signature = JSON.stringify(plan.changes.map((c) => [c.id, c.x, c.y, c.width, c.height]).sort());
      report.written = 0;
      // After a revert, leave this canvas alone for a minute instead of fitting
      // and reverting in a loop.
      if (session.revertedAt && Date.now() - session.revertedAt < 60000) {
        report.lastDuration = Date.now() - startedAt;
        report.skippedFor = 'reverted recently';
        return;
      }
      if (plan.changed && signature === session.lastSignature) {
        // The same fit again: a fixed point. Write nothing.
        report.lastDuration = Date.now() - startedAt;
        report.unmeasurable = report.unmeasurable || 0;
        console.log('Canvas Auto-Fit pass', report.lastTrigger, '- identical to the last fit, wrote nothing');
        return;
      }
      if (!plan.changed) {
        report.lastDuration = Date.now() - startedAt;
        console.log('Canvas Auto-Fit pass', report.lastTrigger, 'attempt', report.attempts, '- nothing to change,', report.lastDuration + 'ms');
        return;
      }
      const fit = applyFitChanges(canvas, plan.changes, session, {
        maxWidth: Number(this.settings.maxWidth) || DEFAULTS.maxWidth,
        maxHeight: Number(this.settings.maxHeight) || DEFAULTS.maxHeight,
      });
      report.written = fit.written;
      report.capped = fit.capped;
      const applied = fit.written;
      if (applied > 0) session.lastSignature = signature;
      const writtenIds = new Set(fit.changes.map((c) => c.id));
      const moved = new Map(plan.changes.map((box) => [box.id, box]));
      for (const raw of data.nodes) {
        if (!sizes.has(raw.id)) continue;
        const size = sizes.get(raw.id);
        const box = moved.get(raw.id);
        recordFit(state, raw, box ? { width: box.width, height: box.height } : size);
      }
      for (const box of plan.changes) {
        const entry = entries.get(box.id);
        if (!entry) continue;
        entry.status = 'fitted';
        entry.reason = sizes.has(box.id) ? '' : 'moved to make room';
        entry.after = { x: box.x, y: box.y, width: box.width, height: box.height };
      }
      for (const entry of entries.values()) {
        if (entry.status === 'fitted') continue;
        if (entry.reason) continue;
        entry.reason = sizes.has(entry.id) ? 'needs no growth at this width' : 'nothing measured';
      }
      report.nodes = Array.from(entries.values());
      if (applied > 0) {
        this.separateUntilClean(canvas, report, view);
        const persisted = canvas.getData();
        const leftovers = findOverlaps(persisted, 1);
        if (leftovers.length > 0) {
          // Never leave the canvas worse than it was: put it back and forget
          // the record for this canvas so a later pass can try again.
          const back = restorePlan(before, persisted).filter(
            (c) => writtenIds.has(c.id) && c.width > 0 && c.height > 0
          );
          if (back.length > 0) applyChanges(canvas, back);
          if (typeof canvas.requestSave === 'function') canvas.requestSave();
          state.clear();
          session.lastSignature = signature;
          session.revertedAt = Date.now();
          console.warn('Canvas Auto-Fit: fit reverted, ' + leftovers.length + ' overlapping pair(s) left');
          if (!view.__cafNotified) {
            view.__cafNotified = true;
            try {
              new Notice('Canvas Auto-Fit left this canvas unchanged: it could not fit it without boxes overlapping.');
            } catch (e) {
              /* no notice available */
            }
          }
          return;
        }
        if (!report.fittedOnAttempt) {
          report.fittedOnAttempt = report.attempts;
          report.fittedOnTrigger = report.lastTrigger;
          report.fittedAtMs = Date.now() - (view.__cafKickAt || startedAt);
        }
        this.lastFit.set(view, before);
        if (typeof canvas.requestSave === 'function') canvas.requestSave();
        pushHistory(canvas);
      }
      report.lastDuration = Date.now() - startedAt;
      const fitted = report.nodes.filter((n) => n.status === 'fitted').length;
      console.log('Canvas Auto-Fit pass', report.lastTrigger, 'attempt', report.attempts,
        '- fitted', fitted, 'of', report.nodes.length, '-', report.lastDuration + 'ms',
        '- verify rounds', report.rounds.join('/') || 'none');
    } catch (e) {
      console.error('Canvas Auto-Fit: pass failed', e);
    } finally {
      setTimeout(() => {
        view.__cafApplying = false;
      }, 80);
    }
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
      .setDesc('Keep every text and note node big enough for its text, and keep nodes from overlapping. Runs by itself whenever a canvas opens and after each edit.')
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.enabled).onChange(async (v) => {
          this.plugin.settings.enabled = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Row symmetry')
      .setDesc('Nodes in the same row all take the height of the tallest one, so the row reads even. Turn this off and each node keeps its own content height.')
      .addToggle((t) =>
        t.setValue(!!this.plugin.settings.symmetry).onChange(async (v) => {
          this.plugin.settings.symmetry = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName('Widest a node may grow')
      .setDesc('Long text gets wider up to this width, then keeps growing taller. In pixels.')
      .addText((t) =>
        t.setValue(String(this.plugin.settings.maxWidth)).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isFinite(n) && n >= 120) {
            this.plugin.settings.maxWidth = n;
            await this.plugin.saveSettings();
          }
        })
      );

    new Setting(containerEl)
      .setName('Space between nodes')
      .setDesc('Gap left between nodes when one grows into another. In pixels.')
      .addText((t) =>
        t.setValue(String(this.plugin.settings.gap)).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isFinite(n) && n >= 0) {
            this.plugin.settings.gap = n;
            await this.plugin.saveSettings();
          }
        })
      );

    new Setting(containerEl)
      .setName('Margin inside groups')
      .setDesc('How much room a group keeps around the nodes inside it. In pixels.')
      .addText((t) =>
        t.setValue(String(this.plugin.settings.groupPadding)).onChange(async (v) => {
          const n = parseInt(v, 10);
          if (isFinite(n) && n >= 0) {
            this.plugin.settings.groupPadding = n;
            await this.plugin.saveSettings();
          }
        })
      );
  }
}

module.exports = CanvasAutoFitPlugin;
module.exports.__test = {
  planFit: planFit,
  detectRows: detectRows,
  computeParents: computeParents,
  applySymmetry: applySymmetry,
  resolveOverlaps: resolveOverlaps,
  growGroups: growGroups,
  isEligible: isEligible,
  findOverlaps: findOverlaps,
  formatReport: formatReport,
  RETRY_DELAYS: RETRY_DELAYS,
  cumulativeRetryTimes: cumulativeRetryTimes,
  snapshotOf: snapshotOf,
  restorePlan: restorePlan,
  chooseWidth: chooseWidth,
  widthForNode: widthForNode,
  separate: separate,
  textSignature: textSignature,
  selectForMeasure: selectForMeasure,
  recordFit: recordFit,
  applyChanges: applyChanges,
  applyFitChanges: applyFitChanges,
  pushHistory: pushHistory,
  DEFAULTS: DEFAULTS,
};
