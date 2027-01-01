'use strict';
// node tests/bench/run.js  -> one line of design-damage numbers per reference canvas
const G = require('../load.js');
const { refs } = require('./refs.js');
const { metrics } = require('./metrics.js');
const CH = 8, LINE = 27, PADV = 32, PADH = 32; // rough phone font metrics
const heightAt = (text, w) => text.split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length * CH / Math.max(1, w - PADH))), 0) * LINE + PADV;
const need = (n, w) => {
  if (n.type !== 'text') return Promise.resolve(false);
  if (!(n.text || '').trim()) return Promise.resolve({ empty: true, height: 0, overflowX: 0 });
  return Promise.resolve({ height: heightAt(n.text, w), overflowX: 0 });
};
(async () => {
  const all = refs(); const rows = []; const tot = {};
  for (const [name, nodes] of Object.entries(all)) {
    if (!nodes.length) continue;
    const r = await G.plan(nodes, need, Object.assign({}, G.CFG, { symmetry: false }, JSON.parse(process.env.CFG || '{}')));
    const needs = new Map(nodes.filter((n) => n.type === 'text' && (n.text || '').trim()).map((n) => [n.id, (w) => heightAt(n.text, w)]));
    const m = metrics(nodes, r.nodes, needs);
    rows.push(Object.assign({ canvas: name }, m));
    for (const k of Object.keys(m)) tot[k] = +((tot[k] || 0) + m[k]).toFixed(2);
    if (process.env.DUMP === name) console.log(JSON.stringify(r.nodes.map((n) => [n.id, n.x, n.y, n.width, n.height])));
  }
  rows.push(Object.assign({ canvas: 'TOTAL' }, tot));
  console.table(rows);
})();
