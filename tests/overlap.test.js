'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('./load.js');

const n = (id, x, y, width, height) => ({ id, type: 'text', text: id, x, y, width, height });

test('a growing node is pushed off its left neighbour', () => {
  const drawn = [n('c1', 0, 620, 240, 80), n('m1', 400, 640, 220, 60)];
  const now = [n('c1', 0, 866, 480, 388), n('m1', 400, 772, 220, 60)];
  T.placeGrowth(now, T.layoutContext(drawn, {}), 'm1', 330, 182);
  assert.deepStrictEqual(T.findOverlaps(now, 0), []);
});

test('no new overlaps on random canvases, drawn ones untouched', async () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let t = 0; t < 300; t++) {
    const nodes = [], area = {};
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (rnd() < 0.35) continue;
      const id = 'n' + r + c;
      nodes.push(n(id, c * 300 + Math.floor(rnd() * 60), r * 160 + Math.floor(rnd() * 70), 200 + Math.floor(rnd() * 40), 60));
      area[id] = 6000 + Math.floor(rnd() * rnd() * 150000);
    }
    const out = await T.plan(nodes, async (o, w) => ({ height: Math.max(40, Math.ceil(area[o.id] / w)), overflowX: 0 }), {});
    assert.deepStrictEqual(T.findOverlaps(out.nodes, 0.5), [], 'canvas ' + t);
  }
  const drawn = [n('a', 0, 0, 240, 120), n('b', 100, 60, 240, 120)];
  assert.strictEqual(T.separateNewOverlaps(drawn, drawn.map((o) => ({ ...o })), {}, new Map()), 0);
});

test('repeated passes keep the 1.5x limit from the drawn width', () => {
  const env = {};
  T.rememberWidths(env, 'p', [n('a', 0, 0, 200, 60)], [n('a', 0, 0, 300, 90)]);
  T.rememberWidths(env, 'p', [n('a', 0, 0, 300, 90)], [n('a', 0, 0, 310, 90)]);
  assert.deepStrictEqual(env.widths.p.a, { base: 200, set: 310 });
});
