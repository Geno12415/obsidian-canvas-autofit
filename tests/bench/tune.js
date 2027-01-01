'use strict';
const { execFileSync } = require('child_process');
const G = require('../load.js');
const { refs } = require('./refs.js');
const { metrics } = require('./metrics.js');
const CH = 8, LINE = 27, PADV = 32, PADH = 32;
const heightAt = (text, w) => text.split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length * CH / Math.max(1, w - PADH))), 0) * LINE + PADV;
const need = (n, w) => n.type !== 'text' ? Promise.resolve(false) : !(n.text || '').trim() ? Promise.resolve({ empty: true, height: 0, overflowX: 0 }) : Promise.resolve({ height: heightAt(n.text, w), overflowX: 0 });
const J = (m) => 1e6 * (m.overlaps + m.unfit) + 400 * m.colBroken + 100 * m.rowBroken + 150 * m.gapChanged + 0.5 * m.dist + 2000 * (m.area - 1) + 600 * m.tall + 400 * m.drift;
(async () => {
  const all = refs();
  const res = [];
  for (const rhythm of [1, 3]) for (const dist of [0.3, 1, 3]) for (const area of [2000, 6000]) for (const drift of [300, 800, 1500]) {
    let tot = 0; const agg = {};
    for (const nodes of Object.values(all)) {
      if (!nodes.length) continue;
      const r = await G.plan(nodes, need, Object.assign({}, G.CFG, { symmetry: false, weights: { dist, area, drift }, rhythm }));
      const m = metrics(nodes, r.nodes, null);
      tot += J(m);
      for (const k of Object.keys(m)) agg[k] = +((agg[k] || 0) + m[k]).toFixed(2);
    }
    res.push(Object.assign({ w: rhythm + '|' + dist + '/' + area + '/' + drift, J: Math.round(tot) }, agg));
  }
  res.sort((a, b) => a.J - b.J);
  console.table(res.slice(0, 8));
  let tot = 0;
  for (const nodes of Object.values(all)) { if (!nodes.length) continue; const r = await G.plan(nodes, need, Object.assign({}, G.CFG, { symmetry: false, layout: 'strip' })); tot += J(metrics(nodes, r.nodes, null)); }
  console.log('strip (1.0.23) J =', Math.round(tot));
})();
