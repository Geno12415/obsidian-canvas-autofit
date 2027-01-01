'use strict';
// Tests for the current core (plan / write / runPass). Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const G = require('./load.js');

const CFG = Object.assign({}, G.CFG, { symmetry: false });
const clone = (v) => JSON.parse(JSON.stringify(v));
const byId = (nodes) => new Map(nodes.map((n) => [n.id, n]));

// A fake measurement: 8 px per character, 24 px per line, plus a little padding.
function fakeNeed(n, width) {
  if (n.type !== 'text') return Promise.resolve(false);
  const text = n.text || '';
  if (!text.trim()) return Promise.resolve({ empty: true, height: 0, overflowX: 0 });
  const lines = Math.max(1, Math.ceil((text.length * 8) / Math.max(1, width - 16)));
  return Promise.resolve({ height: lines * 24 + 16, overflowX: 0 });
}

function overlaps(p, q) {
  const x = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x);
  const y = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y);
  return x > 0 && y > 0;
}

function assertNoOverlaps(nodes) {
  const list = nodes.filter((n) => n.type !== 'group');
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      if (overlaps(list[i], list[j])) assert.fail('overlap between ' + list[i].id + ' and ' + list[j].id);
}

const long = 'a long line of text that needs more room than the node has right now '.repeat(4);

test('a node whose text fits is never touched', async () => {
  const nodes = [{ id: 'a', type: 'text', text: 'short', x: 0, y: 0, width: 250, height: 80 }];
  const r = await G.plan(nodes, fakeNeed, CFG);
  assert.strictEqual(r.changes.length, 0);
});

test('a node with too much text grows, and the node below is pushed down instead of overlapped', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 },
    { id: 'b', type: 'text', text: 'below', x: 0, y: 120, width: 250, height: 80 },
  ];
  const r = await G.plan(clone(nodes), fakeNeed, CFG);
  const m = byId(r.nodes);
  assert.ok(m.get('a').height > 80, 'a grew');
  assertNoOverlaps(r.nodes);
  assert.ok(m.get('b').y >= m.get('a').y + m.get('a').height, 'b is below a');
});

test('never shrinks a node the user made bigger', async () => {
  const nodes = [{ id: 'a', type: 'text', text: 'short', x: 0, y: 0, width: 400, height: 500 }];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const a = byId(r.nodes).get('a');
  assert.strictEqual(a.width, 400);
  assert.strictEqual(a.height, 500);
});

test('width never passes maxWidth, height never passes maxHeight', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long.repeat(20), x: 0, y: 0, width: 200, height: 60 }];
  const r = await G.plan(nodes, fakeNeed, Object.assign({}, CFG, { maxWidth: 300, maxHeight: 400 }));
  const a = byId(r.nodes).get('a');
  assert.ok(a.width <= 300, 'width ' + a.width);
  assert.ok(a.height <= 400, 'height ' + a.height);
  assert.ok(r.report.capped.includes('a'));
});

test('a group grows to keep containing its note', async () => {
  const nodes = [
    { id: 'g', type: 'group', x: -24, y: -40, width: 300, height: 150 },
    { id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const m = byId(r.nodes);
  const g = m.get('g'), a = m.get('a');
  assert.ok(a.height > 80);
  assert.ok(g.y + g.height >= a.y + a.height + CFG.groupPad, 'group bottom contains the note');
  assert.ok(g.x + g.width >= a.x + a.width + CFG.groupPad, 'group right edge contains the note');
});

test('file, image and link nodes are never touched', async () => {
  const nodes = [
    { id: 'img', type: 'file', file: 'photo.png', x: 0, y: 0, width: 200, height: 150 },
    { id: 'web', type: 'link', url: 'https://example.com', x: 300, y: 0, width: 200, height: 150 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  assert.strictEqual(r.changes.length, 0);
});

test('a node being edited is left alone', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 }];
  const r = await G.plan(nodes, fakeNeed, Object.assign({}, CFG, { skip: ['a'] }));
  assert.strictEqual(r.changes.length, 0);
});

test('row symmetry: nodes in one row take the tallest height', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 },
    { id: 'b', type: 'text', text: 'short', x: 280, y: 0, width: 250, height: 80 },
  ];
  const r = await G.plan(nodes, fakeNeed, Object.assign({}, CFG, { symmetry: true }));
  const m = byId(r.nodes);
  assert.strictEqual(m.get('a').height, m.get('b').height);
});

test('stillAsPlanned drops a node the user moved during the pass', () => {
  const planned = [{ id: 'a', x: 0, y: 0, width: 10, height: 10 }, { id: 'b', x: 50, y: 0, width: 10, height: 10 }];
  const current = [{ id: 'a', x: 5, y: 0, width: 10, height: 10 }, { id: 'b', x: 50, y: 0, width: 10, height: 10 }];
  const changes = [{ id: 'a', x: 0, y: 0, width: 20, height: 20 }, { id: 'b', x: 50, y: 0, width: 20, height: 20 }];
  assert.deepStrictEqual(G.stillAsPlanned(changes, planned, current).map((c) => c.id), ['b']);
});

test('repairOverlaps separates overlapping nodes and finishes quickly on a big canvas', () => {
  const nodes = [];
  for (let i = 0; i < 80; i++) nodes.push({ id: 'n' + i, type: 'text', x: (i % 8) * 50, y: Math.floor(i / 8) * 40, width: 120, height: 80 });
  assert.ok(G.findOverlaps(nodes, 0).length > 0);
  const t = Date.now();
  G.repairOverlaps(nodes, CFG);
  assert.ok(Date.now() - t < 2000, 'took ' + (Date.now() - t) + ' ms');
  assert.strictEqual(G.findOverlaps(nodes, 0).length, 0);
});

test('settings: 0 is a real value for gap and group margin', () => {
  const c = G.coreConfigOf({ enabled: true, gap: 0, groupPad: 0, maxWidth: 'abc' });
  assert.strictEqual(c.gap, 0);
  assert.strictEqual(c.groupPad, 0);
  assert.strictEqual(c.maxWidth, 640, 'bad value falls back to default');
  assert.strictEqual(G.coreConfigOf({ maxWidth: 50 }).maxWidth, 640, 'below minimum falls back');
});

test('measure cache keeps the newest entries and stays bounded', () => {
  const env = {};
  for (let i = 0; i < G.MEASURE_CACHE_MAX + 50; i++) G.cachePut(env, 'k' + i, { height: i });
  assert.strictEqual(env.measureCache.size, G.MEASURE_CACHE_MAX);
  assert.strictEqual(G.cacheGet(env, 'k0'), undefined, 'oldest dropped');
  assert.deepStrictEqual(G.cacheGet(env, 'k' + (G.MEASURE_CACHE_MAX + 49)), { height: G.MEASURE_CACHE_MAX + 49 });
  assert.notStrictEqual(G.hashText('كتاب'), G.hashText('كتب'));
});

test('editingIds handles isEditing as a boolean or a method', () => {
  const node = (id, isEditing) => ({ id, isEditing, getData: () => ({ type: 'text' }) });
  const canvas = { nodes: new Map([['a', node('a', true)], ['b', node('b', () => true)], ['c', node('c', false)]]) };
  assert.deepStrictEqual(G.editingIds(canvas).sort(), ['a', 'b']);
});

test('write makes one history entry and resizes only existing nodes', () => {
  const moved = [];
  let saves = 0, pushes = 0;
  const canvas = {
    history: { data: [] },
    pushHistory: () => { pushes++; },
    getData: () => ({ nodes: [] }),
    nodes: new Map([['a', { moveAndResize: (b) => moved.push(b) }]]),
    requestSave: () => { saves++; },
    requestPushHistory: { run: () => { pushes++; } },
  };
  G.write(canvas, [{ id: 'a', x: 1, y: 2, width: 3, height: 4 }, { id: 'gone', x: 0, y: 0, width: 1, height: 1 }]);
  assert.strictEqual(moved.length, 1);
  assert.strictEqual(saves, 1);
  assert.strictEqual(pushes, 2); // the fresh-canvas snapshot plus the flush
});

// A canvas view stub for runPass, with every measurement already cached so no DOM is needed.
function fakeView(nodes) {
  const live = new Map(nodes.map((n) => [n.id, { id: n.id, moveAndResize: (b) => Object.assign(data.find((d) => d.id === n.id), b) }]));
  const data = clone(nodes);
  return {
    containerEl: { offsetWidth: 800 },
    file: { path: 'test.canvas' },
    canvas: {
      nodes: live,
      getData: () => ({ nodes: clone(data) }),
      requestSave: () => {},
      history: { data: [1] },
    },
    data,
  };
}

// A cache that already "knows" every measurement: 160 px for a long text, 40 px for a short one.
function primedCache() {
  return {
    size: 0,
    has: () => true,
    get: (key) => ({ height: Number(key.split(':')[0]) > 50 ? 160 : 40, overflowX: 0 }),
    delete: () => true,
    set: () => {},
    clear: () => {},
  };
}

test('runPass writes from cached measurements without rendering anything', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 }];
  const view = fakeView(nodes);
  const env = { measureCache: primedCache(), unloaded: false };
  let rendered = 0;
  env.MarkdownRenderer = { render: async () => { rendered++; } };
  const report = await G.runPass(env, view, Object.assign({}, CFG), () => null);
  assert.ok(report, 'a report came back');
  assert.strictEqual(rendered, 0, 'everything came from the cache');
  assert.ok(view.data[0].height > 80, 'the node was resized');
});

test('runPass writes nothing after the plugin was disabled mid-pass', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long, x: 0, y: 0, width: 250, height: 80 }];
  const view = fakeView(nodes);
  const env = { measureCache: primedCache(), unloaded: true };
  const report = await G.runPass(env, view, Object.assign({}, CFG), () => null);
  assert.strictEqual(report, null);
  assert.strictEqual(view.data[0].height, 80);
});

test('a wide note keeps a wide shape: it widens into free space instead of becoming a tall strip', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long, x: 0, y: 0, width: 240, height: 80 }];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const a = byId(r.nodes).get('a');
  assert.ok(a.width > 240, 'widened, got ' + a.width);
  assert.ok(a.width / a.height > 1, 'still wider than tall: ' + a.width + 'x' + a.height);
});

test('a note in a column keeps its width so the column stays straight', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long, x: 0, y: 0, width: 240, height: 80 },
    { id: 'b', type: 'text', text: 'short', x: 0, y: 200, width: 240, height: 80 },
    { id: 'c', type: 'text', text: 'short', x: 0, y: 400, width: 240, height: 80 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const m = byId(r.nodes);
  assert.strictEqual(m.get('a').width, 240);
  assertNoOverlaps(r.nodes);
});

test('a tall narrow note keeps its tall proportions', async () => {
  const nodes = [{ id: 'a', type: 'text', text: long, x: 0, y: 0, width: 200, height: 400 }];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const a = byId(r.nodes).get('a');
  assert.ok(a.height >= a.width, 'still taller than wide: ' + a.width + 'x' + a.height);
});

test('shrink: a selected note gets only as tall as its text, nothing else moves', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: 'short', x: 0, y: 0, width: 240, height: 500 },
    { id: 'b', type: 'text', text: 'short', x: 300, y: 0, width: 240, height: 500 },
  ];
  const r = await G.shrinkPlan(nodes, fakeNeed, Object.assign({}, CFG, { only: new Set(['a']) }));
  const m = byId(r.nodes);
  assert.ok(m.get('a').height < 100, 'a shrank to ' + m.get('a').height);
  assert.strictEqual(m.get('b').height, 500);
  assert.strictEqual(r.changes.length, 1);
});

test('fit selection: notes outside the selection keep their size', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long, x: 0, y: 0, width: 240, height: 80 },
    { id: 'b', type: 'text', text: long, x: 0, y: 600, width: 240, height: 80 },
  ];
  const r = await G.plan(nodes, fakeNeed, Object.assign({}, CFG, { skip: new Set(['b']) }));
  assert.strictEqual(byId(r.nodes).get('b').height, 80);
});

test('a packed row: a long note widens and pushes its right neighbour over instead of becoming a tall strip', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long.repeat(2), x: 0, y: 0, width: 220, height: 60 },
    { id: 'b', type: 'text', text: 'short', x: 250, y: 0, width: 220, height: 60 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const m = byId(r.nodes);
  const a = m.get('a');
  assert.ok(a.width > 300, 'widened to ' + a.width);
  assert.ok(a.height / a.width < 1.8, 'not a tall strip: ' + a.width + 'x' + a.height);
  assert.ok(m.get('b').x >= a.x + a.width, 'b pushed right');
  assertNoOverlaps(r.nodes);
});

test('local push: growing down moves only the card underneath, not the cards under its neighbours', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long.repeat(2), x: 0, y: 0, width: 240, height: 80 },
    { id: 'b', type: 'text', text: 'short', x: 280, y: 0, width: 240, height: 80 },
    { id: 'a2', type: 'text', text: 'short', x: 0, y: 120, width: 240, height: 80 },
    { id: 'b2', type: 'text', text: 'short', x: 280, y: 120, width: 240, height: 80 },
    { id: 'a3', type: 'text', text: 'short', x: 0, y: 240, width: 240, height: 80 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const m = byId(r.nodes);
  assert.strictEqual(m.get('b2').y, 120, 'the neighbour column stays');
  assert.ok(m.get('a2').y > 120, 'the card under it moved down');
  assert.strictEqual(m.get('a2').y - (m.get('a').y + m.get('a').height), 40, 'keeps the 40 px spacing it was drawn with');
  assertNoOverlaps(r.nodes);
});

test('local push: a card pushed right takes its column with it', async () => {
  const nodes = [
    { id: 'a', type: 'text', text: long.repeat(2), x: 0, y: 0, width: 220, height: 60 },
    { id: 'b', type: 'text', text: 'short', x: 250, y: 0, width: 220, height: 60 },
    { id: 'b2', type: 'text', text: 'short', x: 250, y: 100, width: 220, height: 60 },
    { id: 'wall', type: 'text', text: 'short', x: -250, y: 0, width: 220, height: 400 },
  ];
  const r = await G.plan(nodes, fakeNeed, CFG);
  const m = byId(r.nodes);
  assert.ok(m.get('b').x > 250, 'b pushed right');
  assert.strictEqual(m.get('b2').x, m.get('b').x, 'column stays straight');
  assert.strictEqual(m.get('wall').x, -250, 'the node on the other side stays');
  assertNoOverlaps(r.nodes);
});
