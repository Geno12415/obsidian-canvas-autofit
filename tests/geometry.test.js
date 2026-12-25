'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('./load.js');

/* A real .canvas shape: two text nodes in one row, one below, a nested group,
   and file/link nodes that must never be touched. */
function roadmap() {
  return {
    nodes: [
      { id: 'g1', type: 'group', label: 'Phase 1', x: -40, y: -40, width: 600, height: 360 },
      { id: 'a', type: 'text', text: 'Phase 1 short', x: 0, y: 0, width: 250, height: 80 },
      { id: 'b', type: 'text', text: 'a much longer line of text that wraps', x: 300, y: 0, width: 250, height: 80 },
      { id: 'c', type: 'text', text: 'below the row', x: 0, y: 120, width: 250, height: 80 },
      { id: 'g2', type: 'group', label: 'Inner', x: 0, y: 200, width: 250, height: 100 },
      { id: 'd', type: 'text', text: 'inside the inner group', x: 20, y: 220, width: 120, height: 60 },
      { id: 'img', type: 'file', file: 'photo.png', x: 800, y: 0, width: 200, height: 150 },
      { id: 'pdf', type: 'file', file: 'doc.pdf', x: 800, y: 200, width: 200, height: 150 },
      { id: 'web', type: 'link', url: 'https://example.com', x: 800, y: 400, width: 200, height: 150 },
      { id: 'note', type: 'file', file: 'Note.md', x: 1100, y: 0, width: 250, height: 80 },
    ],
    edges: [{ id: 'e1', fromNode: 'a', toNode: 'b' }],
  };
}

const clone = (v) => JSON.parse(JSON.stringify(v));

function byId(nodes) {
  const m = new Map();
  for (const n of nodes) m.set(n.id, n);
  return m;
}

function overlaps(p, q) {
  const x = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x);
  const y = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y);
  return x > 0 && y > 0;
}

function inside(inner, outer) {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function centreOf(n) {
  return { x: n.x + n.width / 2, y: n.y + n.height / 2 };
}

function containsCentre(group, node) {
  const c = centreOf(node);
  return c.x >= group.x && c.x <= group.x + group.width && c.y >= group.y && c.y <= group.y + group.height;
}

/* Nothing overlaps anything it is not part of. */
function assertNoOverlaps(nodes) {
  const list = nodes.filter((n) => n.type !== 'group');
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const p = list[i];
      const q = list[j];
      if (overlaps(p, q)) assert.fail('overlap between ' + p.id + ' and ' + q.id);
    }
  }
}

function assertGroupsContainChildren(nodes) {
  const parents = G.computeParents(nodes);
  const map = byId(nodes);
  for (const n of nodes) {
    const pid = parents.get(n.id);
    if (!pid) continue;
    assert.ok(inside(n, map.get(pid)), n.id + ' sticks out of group ' + pid);
  }
}

function applyPlan(data, plan) {
  const out = clone(data);
  const map = byId(out.nodes);
  for (const box of plan.changes) Object.assign(map.get(box.id), box);
  return out;
}

test('content fit grows a node and pushes the neighbour instead of overlapping', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: false,
    desired: (n) => (n.id === 'a' ? { width: 250, height: 260 } : null),
  });
  assert.ok(plan.changed);
  const after = applyPlan(data, plan);
  assertNoOverlaps(after.nodes);
  const map = byId(after.nodes);
  assert.equal(map.get('a').height, 260, 'node grew to fit its text');
  assert.ok(map.get('c').y >= map.get('a').y + map.get('a').height, 'c was pushed below a');
});

test('a node the user sized by hand never shrinks', () => {
  const data = roadmap();
  data.nodes[1].height = 500;
  const plan = G.planFit(data, { symmetry: false, desired: () => ({ width: 200, height: 90 }) });
  const after = applyPlan(data, plan);
  const map = byId(after.nodes);
  assert.ok(map.get('a').height >= 500);
  assert.ok(map.get('a').width >= 250);
});

test('symmetry on: a whole row takes the tallest height and one top edge', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: true,
    desired: (n) => (n.id === 'a' ? { width: 250, height: 220 } : null),
  });
  const map = byId(applyPlan(data, plan).nodes);
  assert.equal(map.get('a').height, map.get('b').height);
  assert.equal(map.get('a').y, map.get('b').y);
});

test('symmetry off: each node keeps its own content height', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: false,
    desired: (n) => (n.id === 'a' ? { width: 250, height: 220 } : null),
  });
  const map = byId(applyPlan(data, plan).nodes);
  assert.equal(map.get('a').height, 220);
  assert.equal(map.get('b').height, 80, 'b must not be stretched');
});

test('images, PDFs and web nodes are never touched', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: true,
    desired: () => ({ width: 10, height: 10 }),
  });
  const map = byId(applyPlan(data, plan).nodes);
  for (const id of ['img', 'pdf', 'web']) {
    const before = byId(data.nodes).get(id);
    assert.deepEqual(map.get(id), before, id + ' changed');
  }
  assert.equal(G.isEligible(byId(data.nodes).get('note')), true, 'a markdown note node is in scope');
});

test('groups grow to hold their children, recursively, with a margin', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: false,
    groupPadding: 24,
    desired: (n) => (n.id === 'd' ? { width: 400, height: 200 } : null),
  });
  const after = applyPlan(data, plan);
  assertGroupsContainChildren(after.nodes);
  const map = byId(after.nodes);
  assert.ok(map.get('g2').width >= 400 + 24, 'inner group widened around d');
  assert.ok(map.get('g1').width > 600, 'outer group grew with the inner one');
  assertNoOverlaps(after.nodes);
});

test('a canvas that needs nothing stays byte-identical', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'text', text: 'short', x: 0, y: 0, width: 250, height: 120 },
      { id: 'b', type: 'text', text: 'short too', x: 300, y: 0, width: 250, height: 120 },
    ],
    edges: [],
  };
  const before = JSON.stringify(data);
  const plan = G.planFit(data, { symmetry: true, desired: () => null });
  assert.equal(plan.changed, false);
  assert.deepEqual(plan.changes, []);
  assert.equal(JSON.stringify(data), before, 'the input data must never be mutated');
  assert.equal(JSON.stringify(applyPlan(data, plan)), before);
});

test('running twice changes nothing the second time', () => {
  const data = roadmap();
  const desired = (n) => ({ width: n.id === 'd' ? 420 : 250, height: n.id === 'a' ? 240 : 90 });
  const first = G.planFit(data, { symmetry: true, desired });
  const after = applyPlan(data, first);
  const second = G.planFit(after, { symmetry: true, desired });
  assert.equal(second.changed, false, 'second pass must be a no-op: ' + JSON.stringify(second.changes));
  assertNoOverlaps(after.nodes);
  assertGroupsContainChildren(after.nodes);
});

test('one undo puts the canvas back exactly as it was', () => {
  const data = roadmap();
  const plan = G.planFit(data, {
    symmetry: true,
    desired: (n) => ({ width: 260, height: n.id === 'a' ? 300 : 120 }),
  });
  assert.ok(plan.changed);

  // A stand-in for the live canvas: same shape the plugin talks to.
  const live = clone(data);
  const nodes = new Map();
  for (const n of live.nodes) {
    nodes.set(n.id, {
      id: n.id,
      moveAndResize(box) {
        n.x = box.x;
        n.y = box.y;
        n.width = box.width;
        n.height = box.height;
      },
    });
  }
  const history = { data: [JSON.stringify(data)], current: 0 };
  const canvas = {
    nodes: nodes,
    getData: () => live,
    requestSave: () => {},
    requestPushHistory: {
      run: () => {
        history.data.push(JSON.stringify(canvas.getData()));
        history.current = history.data.length - 1;
      },
    },
  };

  const applied = G.applyChanges(canvas, plan.changes);
  assert.ok(applied > 0);
  assert.ok(G.pushHistory(canvas));
  assert.equal(history.data.length, 2, 'the whole fit is one history step');

  // Undo = go back one snapshot, exactly how Obsidian's canvas undo works.
  const undone = JSON.parse(history.data[history.current - 1]);
  assert.equal(JSON.stringify(undone), JSON.stringify(data), 'undo restores the canvas byte for byte');
});

test('a wider canvas with many nodes stays tidy', () => {
  const nodes = [{ id: 'g', type: 'group', label: 'All', x: -60, y: -60, width: 900, height: 700 }];
  const desired = {};
  let i = 0;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const id = 'n' + i;
      nodes.push({ id, type: 'text', text: 'text ' + i, x: col * 220, y: row * 150, width: 200, height: 90 });
      desired[id] = { width: 200, height: 90 + ((i * 37) % 220) };
      i++;
    }
  }
  const data = { nodes, edges: [] };
  const plan = G.planFit(data, { symmetry: true, groupPadding: 24, desired: (n) => desired[n.id] || null });
  const after = applyPlan(data, plan);
  assertNoOverlaps(after.nodes);
  assertGroupsContainChildren(after.nodes);
  const again = G.planFit(after, { symmetry: true, groupPadding: 24, desired: (n) => desired[n.id] || null });
  assert.equal(again.changed, false);
});

test('an Arabic roadmap canvas with RTL text and three groups stays tidy', () => {
  const data = {
    nodes: [
      { id: 'root', type: 'group', label: 'خريطة الطريق', x: -80, y: -80, width: 1200, height: 900 },
      { id: 'q1', type: 'group', label: 'الربع الأول', x: 0, y: 0, width: 520, height: 320 },
      { id: 't1', type: 'text', text: 'توسيع قاعدة العملاء في القاهرة والجيزة', x: 20, y: 20, width: 220, height: 90 },
      { id: 't2', type: 'text', text: 'إطلاق النسخة الثانية', x: 280, y: 20, width: 220, height: 90 },
      { id: 't3', type: 'text', text: 'مراجعة الأهداف', x: 20, y: 200, width: 220, height: 90 },
      { id: 'q2', type: 'group', label: 'الربع الثاني', x: 600, y: 0, width: 520, height: 320 },
      { id: 't4', type: 'text', text: 'تقرير نصف سنوي', x: 620, y: 20, width: 220, height: 90 },
      { id: 'shot', type: 'file', file: 'لقطة.png', x: 620, y: 200, width: 200, height: 120 },
    ],
    edges: [],
  };
  const tall = { t1: 260, t3: 140, t4: 180 };
  const plan = G.planFit(data, {
    symmetry: true,
    groupPadding: 20,
    gap: 20,
    desired: (n) => (tall[n.id] ? { width: 240, height: tall[n.id] } : null),
  });
  const after = applyPlan(data, plan);
  assertNoOverlaps(after.nodes);
  assertGroupsContainChildren(after.nodes);
  const map = byId(after.nodes);
  assert.equal(map.get('t1').height, map.get('t2').height, 'the row is even');
  const shotBefore = byId(data.nodes).get('shot');
  assert.equal(map.get('shot').width, shotBefore.width, 'image size untouched');
  assert.equal(map.get('shot').height, shotBefore.height, 'image size untouched');
  const again = G.planFit(after, {
    symmetry: true,
    groupPadding: 20,
    gap: 20,
    desired: (n) => (tall[n.id] ? { width: 240, height: tall[n.id] } : null),
  });
  assert.equal(again.changed, false);
});

test('the result does not depend on the order nodes appear in the file', () => {
  const data = roadmap();
  const desired = (n) => ({ width: 250, height: n.id === 'a' ? 240 : 90 });
  const a = G.planFit(data, { symmetry: true, desired });
  const shuffled = { nodes: data.nodes.slice().reverse(), edges: data.edges };
  const b = G.planFit(shuffled, { symmetry: true, desired });
  const key = (plan) =>
    plan.changes
      .slice()
      .sort((p, q) => (p.id < q.id ? -1 : 1))
      .map((c) => [c.id, c.x, c.y, c.width, c.height].join(':'))
      .join('|');
  assert.equal(key(a), key(b));
});

test('a fit never balloons: no node ends up taller than the tallest content', () => {
  const nodes = [{ id: 'g', type: 'group', x: -60, y: -60, width: 900, height: 700 }];
  const desired = {};
  let i = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const id = 'n' + i;
      nodes.push({ id, type: 'text', x: col * 220, y: row * 150, width: 200, height: 90 });
      desired[id] = { width: 200, height: 90 + ((i * 53) % 260) };
      i++;
    }
  }
  const data = { nodes, edges: [] };
  const plan = G.planFit(data, { symmetry: true, groupPadding: 24, desired: (n) => desired[n.id] || null });
  const tallest = Math.max(...Object.values(desired).map((d) => d.height));
  const types = byId(nodes);
  for (const box of plan.changes) {
    if (types.get(box.id).type === 'group') continue; // a group spans its children on purpose
    assert.ok(box.height <= tallest, box.id + ' grew to ' + box.height + ', taller than any content (' + tallest + ')');
  }
  assertNoOverlaps(applyPlan(data, plan).nodes);
});

/* ---- runaway-growth guards (the defect reported on the real canvas) ---- */

function fakeRun(data, state, measure) {
  const sizes = new Map();
  for (const raw of G.selectForMeasure(data, state)) {
    const size = measure(raw);
    if (size) sizes.set(raw.id, size);
  }
  const plan = G.planFit(data, { symmetry: true, groupPadding: 24, desired: (n) => sizes.get(n.id) || null });
  const after = applyPlan(data, plan);
  const moved = new Map(plan.changes.map((b) => [b.id, b]));
  for (const raw of data.nodes) {
    if (!sizes.has(raw.id)) continue;
    const box = moved.get(raw.id);
    G.recordFit(state, raw, box ? { width: box.width, height: box.height } : sizes.get(raw.id));
  }
  return after;
}

test('ten runs on the same canvas leave it byte-identical after the first', () => {
  let data = roadmap();
  const state = new Map();
  const measure = (n) => (n.id === 'a' ? { width: 250, height: 240 } : null);
  const once = fakeRun(data, state, measure);
  const baseline = JSON.stringify(once);
  assert.notEqual(baseline, JSON.stringify(data), 'the first run must actually change something');
  for (let i = 0; i < 10; i++) {
    data = fakeRun(data, state, measure);
    assert.equal(JSON.stringify(data), baseline, 'run ' + (i + 2) + ' changed the canvas');
  }
});

test('a measure that always asks for more cannot make the canvas grow twice', () => {
  // Text nodes only: a note node is re-checked each pass by design, and the
  // real measurement reports "fits" for it, so it cannot grow twice either.
  let data = roadmap();
  data.nodes = data.nodes.filter((n) => n.type !== 'file');
  const state = new Map();
  // This is the shape of the old bug: every measurement reports "still too short".
  const greedy = (n) => ({ width: n.width, height: n.height + 50 });
  const once = fakeRun(data, state, greedy);
  const baseline = JSON.stringify(once);
  for (let i = 0; i < 10; i++) {
    data = fakeRun(data, state, greedy);
    assert.equal(JSON.stringify(data), baseline, 'run ' + (i + 2) + ' grew again');
  }
});

test('edited text is measured again and the node grows once more', () => {
  let data = roadmap();
  const state = new Map();
  const measure = (n) => (n.id === 'a' ? { width: 250, height: 240 } : null);
  data = fakeRun(data, state, measure);
  const fitted = byId(data.nodes).get('a').height;
  data = clone(data);
  byId(data.nodes).get('a').text = 'now the text is much longer than it was before';
  const after = fakeRun(data, state, (n) => (n.id === 'a' ? { width: 250, height: 400 } : null));
  assert.ok(byId(after.nodes).get('a').height > fitted, 'changed text must grow the node');
});

test('no node may pass the height ceiling', () => {
  const data = roadmap();
  const plan = G.planFit(data, { symmetry: false, maxHeight: 1000, desired: () => ({ width: 250, height: 99999 }) });
  const types = byId(data.nodes);
  for (const box of plan.changes) {
    if (types.get(box.id).type === 'group') continue; // a group spans its children on purpose
    assert.ok(box.height <= 1000, box.id + ' = ' + box.height);
  }
});

test('opening a canvas with never-fitted nodes fits them', () => {
  const data = roadmap();
  const state = new Map(); // a fresh open: nothing recorded yet
  const after = fakeRun(data, state, (n) => ({ width: n.width, height: n.height + 120 }));
  const map = byId(after.nodes);
  const before = byId(data.nodes);
  assert.ok(map.get('a').height > before.get('a').height, 'a was not fitted on open');
  assert.ok(map.get('c').height > before.get('c').height, 'c was not fitted on open');
  assert.equal(state.size > 0, true, 'the fit must be recorded');
});

test('a stale record cannot block a real fit', () => {
  const data = roadmap();
  const state = new Map();
  // What 1.0.0 left behind: a record whose text matches but whose size is a lie.
  G.recordFit(state, byId(data.nodes).get('a'), { width: 250, height: 9000 });
  const after = fakeRun(data, state, (n) => (n.id === 'a' ? { width: 250, height: 300 } : null));
  assert.equal(byId(after.nodes).get('a').height, 300, 'the node kept the bogus size instead of being fitted');
});

test('a node already at the recorded size is not measured or touched again', () => {
  const data = roadmap();
  const state = new Map();
  const first = fakeRun(data, state, (n) => ({ width: n.width, height: n.height + 40 }));
  const second = fakeRun(first, state, (n) => {
    if (n.type === 'text') throw new Error('an unchanged text node must not be measured again');
    return null;
  });
  assert.equal(JSON.stringify(second), JSON.stringify(first));
});

test('a canvas whose nodes already fit stays byte-identical', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'text', text: 'short', x: 0, y: 0, width: 250, height: 120 },
      { id: 'b', type: 'text', text: 'short too', x: 300, y: 0, width: 250, height: 120 },
    ],
    edges: [],
  };
  const before = JSON.stringify(data);
  const state = new Map();
  const after = fakeRun(data, state, () => ({ width: 0, height: 0 }));
  assert.equal(JSON.stringify(after), before);
});

/* ---- width fitting and the overlap guarantee ---- */

test('chooseWidth: narrowest width that shows the text, never narrower, capped', () => {
  assert.equal(G.chooseWidth({ natural: 900, current: 250, maxWidth: 640 }), 640);
  assert.equal(G.chooseWidth({ natural: 300, current: 250, maxWidth: 640 }), 300);
  assert.equal(G.chooseWidth({ natural: 200, current: 250, maxWidth: 640 }), 250);
  assert.equal(G.chooseWidth({ natural: 0, current: 250, maxWidth: 640 }), 250);
});

test('a long paragraph gets wider, not taller, and pushes its neighbour right', () => {
  const data = {
    nodes: [
      { id: 'p', type: 'text', text: 'one very long paragraph', x: 0, y: 0, width: 250, height: 90 },
      { id: 'n', type: 'text', text: 'neighbour', x: 300, y: 0, width: 250, height: 90 },
    ],
    edges: [],
  };
  const plan = G.planFit(data, { symmetry: false, gap: 24, maxWidth: 640, desired: (x) => (x.id === 'p' ? { width: 640, height: 90 } : null) });
  const map = byId(applyPlan(data, plan).nodes);
  assert.equal(map.get('p').width, 640, 'the paragraph widened');
  assert.equal(map.get('p').height, 90, 'the paragraph did not get taller');
  assert.ok(map.get('n').x >= 640 + 24, 'the neighbour moved right');
  assert.deepEqual(G.findOverlaps(applyPlan(data, plan), 0), []);
});

test('a node already at max width grows in height instead', () => {
  const data = {
    nodes: [{ id: 'p', type: 'text', x: 0, y: 0, width: 640, height: 120 }],
    edges: [],
  };
  const plan = G.planFit(data, { symmetry: false, maxWidth: 640, desired: () => ({ width: 640, height: 320 }) });
  const map = byId(applyPlan(data, plan).nodes);
  assert.equal(map.get('p').width, 640);
  assert.equal(map.get('p').height, 320);
});

test('dense canvas, neighbours on all four sides: no two rectangles intersect', () => {
  const nodes = [];
  let i = 0;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      nodes.push({
        id: 'd' + i,
        type: 'text',
        text: 'cell ' + i,
        x: col * 240,
        y: row * 170,
        width: 200 + (i % 3) * 20,
        height: 90 + (i % 4) * 15,
      });
      i++;
    }
  }
  nodes.push({ id: 'ring', type: 'group', label: 'All', x: -60, y: -60, width: 1100, height: 800 });
  nodes.push({ id: 'inner', type: 'group', label: 'Quad', x: -20, y: -20, width: 520, height: 380 });
  nodes.push({ id: 'img', type: 'file', file: 'a.png', x: 1000, y: 100, width: 200, height: 150 });
  const data = { nodes, edges: [] };
  const desired = (n) => ({ width: 200 + ((n.id.length * 97) % 420), height: 90 + ((n.id.charCodeAt(1) * 37) % 240) });
  const plan = G.planFit(data, { symmetry: true, gap: 24, groupPadding: 24, maxWidth: 640, desired });
  const after = applyPlan(data, plan);
  assert.deepEqual(G.findOverlaps(after, 0), []);
  const again = G.planFit(after, { symmetry: true, gap: 24, groupPadding: 24, maxWidth: 640, desired });
  assert.equal(again.changed, false, 'second run: ' + JSON.stringify(again.changes.slice(0, 3)));
});

test('positions Obsidian nudged out of place are pulled apart again', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'text', x: 0, y: 0, width: 300, height: 100 },
      { id: 'b', type: 'text', x: 320, y: 0, width: 300, height: 100 },
    ],
    edges: [],
  };
  // What a snapping grid can do to a good plan: two boxes land on each other.
  const snapped = clone(data);
  for (const n of snapped.nodes) n.width = 320;
  snapped.nodes[1].x = 240;
  assert.deepEqual(G.findOverlaps(snapped, 0).length > 0, true, 'the fixture must start overlapping');
  const fix = G.separate(snapped, { gap: 24, groupPadding: 24 });
  assert.deepEqual(G.findOverlaps(applyPlan(snapped, fix), 0), []);
});

/* ---- horizontal clipping ---- */

test('widthForNode: add room for clipped text, refuse to call a capped node fitted', () => {
  assert.equal(G.widthForNode({ natural: 250, current: 250, maxWidth: 640, hOverflow: 0 }), 250);
  assert.equal(G.widthForNode({ natural: 250, current: 250, maxWidth: 640, hOverflow: 120, padding: 0 }), 370);
  assert.equal(G.widthForNode({ natural: 640, current: 640, maxWidth: 640, hOverflow: 90 }), null);
});

test('a node whose text is clipped grows until nothing runs past the edge', () => {
  // The text needs 400px; the measurement reports the remaining overflow.
  const needs = 400;
  let data = {
    nodes: [{ id: 'x', type: 'text', text: 'metlife-roadmap.canvas and more words', x: 0, y: 0, width: 200, height: 90 }],
    edges: [],
  };
  const state = new Map();
  const run = (canvasData) => {
    const node = canvasData.nodes[0];
    const width = G.widthForNode({
      natural: 0,
      current: node.width,
      maxWidth: 640,
      hOverflow: Math.max(0, needs - node.width),
      padding: 0,
    });
    if (width === null) return canvasData;
    const desired = (n) => (n.id === 'x' ? { width: width, height: node.height } : null);
    const plan = G.planFit(canvasData, { symmetry: false, desired: desired });
    const after = applyPlan(canvasData, plan);
    G.recordFit(state, node, { width: width, height: node.height });
    return after;
  };
  data = run(data);
  assert.equal(byId(data.nodes).get('x').width, needs, 'the node grew to the width its text needs');
  const baseline = JSON.stringify(data);
  for (let i = 0; i < 9; i++) {
    data = run(data);
    assert.equal(JSON.stringify(data), baseline, 'run ' + (i + 2) + ' changed a fitted node');
  }
});

test('a token longer than the max width is never recorded as fitted', () => {
  const width = G.widthForNode({ natural: 900, current: 640, maxWidth: 640, hOverflow: 260 });
  assert.equal(width, null);
});

/* ---- the persisted-geometry guarantee and undo ---- */

function fakeCanvas(data, opts) {
  const o = opts || {};
  const live = clone(data);
  const nodes = new Map();
  for (const n of live.nodes) {
    nodes.set(n.id, {
      id: n.id,
      moveAndResize(box) {
        if (o.frozen) return; // a canvas that refuses the write
        const snap = (v) => (o.grid ? Math.round(v / o.grid) * o.grid : v);
        n.x = snap(box.x);
        n.y = snap(box.y);
        n.width = snap(box.width);
        n.height = snap(box.height);
      },
    });
  }
  return { nodes: nodes, getData: () => live, requestSave: () => {} };
}

function passOverFake(canvas, opts) {
  const o = opts || {};
  const gap = o.gap || 24;
  const before = G.snapshotOf(canvas.getData());
  const plan = G.planFit(canvas.getData(), {
    symmetry: true,
    gap: gap,
    groupPadding: 24,
    maxWidth: 640,
    desired: o.desired || (() => null),
  });
  const applied = G.applyChanges(canvas, plan.changes);
  if (!applied) return { changed: false, reverted: false };
  for (let round = 0; round < 3; round++) {
    const fresh = canvas.getData();
    if (G.findOverlaps(fresh, 1).length === 0) break;
    const fix = G.separate(fresh, { gap: gap, groupPadding: 24 });
    if (!fix.changed) break;
    if (G.applyChanges(canvas, fix.changes) === 0) break;
  }
  const persisted = canvas.getData();
  if (G.findOverlaps(persisted, 1).length > 0) {
    const back = G.restorePlan(before, persisted);
    if (back.length) G.applyChanges(canvas, back);
    return { changed: true, reverted: true };
  }
  return { changed: true, reverted: false };
}

test('persisted geometry after a write-back has zero intersections', () => {
  const nodes = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const i = row * 5 + col;
      nodes.push({ id: 'n' + i, type: 'text', text: 'box ' + i, x: col * 210, y: row * 160, width: 190, height: 100 });
    }
  }
  nodes.push({ id: 'g', type: 'group', label: 'All', x: -60, y: -60, width: 1150, height: 900 });
  const data = { nodes: nodes, edges: [] };
  // Snap to a 20px grid, the way a canvas with snapping on can move things.
  const canvas = fakeCanvas(data, { grid: 20 });
  const result = passOverFake(canvas, {
    desired: (n) => ({ width: 190 + ((n.id.length * 131) % 380), height: 100 + ((n.id.charCodeAt(1) * 53) % 260) }),
  });
  assert.equal(result.reverted, false, 'the pass must not need a revert');
  assert.deepEqual(G.findOverlaps(canvas.getData(), 0), [], 'persisted boxes must not intersect');
});

test('a canvas that refuses the write is put back exactly as it was', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'text', x: 0, y: 0, width: 200, height: 90 },
      { id: 'b', type: 'text', x: 100, y: 0, width: 200, height: 90 },
    ],
    edges: [],
  };
  const before = JSON.stringify(data);
  const canvas = fakeCanvas(data, { frozen: true });
  const result = passOverFake(canvas, { desired: () => ({ width: 600, height: 400 }) });
  assert.equal(result.reverted, true, 'a pass that cannot be made clean must revert');
  assert.equal(JSON.stringify(canvas.getData()), before);
});

test('undo restores every size and position from the snapshot', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'text', x: 5, y: 7, width: 200, height: 90 },
      { id: 'b', type: 'text', x: 233, y: 11, width: 200, height: 90 },
    ],
    edges: [],
  };
  const before = G.snapshotOf(data);
  const canvas = fakeCanvas(data);
  passOverFake(canvas, { desired: () => ({ width: 600, height: 400 }) });
  assert.notDeepEqual(G.snapshotOf(canvas.getData()), before, 'the fit must have changed something');
  const back = G.restorePlan(before, canvas.getData());
  assert.ok(back.length > 0);
  G.applyChanges(canvas, back);
  assert.deepEqual(G.snapshotOf(canvas.getData()), before, 'undo must restore the exact geometry');
});
