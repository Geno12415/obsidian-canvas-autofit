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
