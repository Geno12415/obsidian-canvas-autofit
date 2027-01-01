'use strict';
// node tests/bench/render.js out-dir  -> before/after SVGs of every reference canvas
const fs = require('fs');
const G = require('../load.js');
const { refs } = require('./refs.js');
const CH = 8, LINE = 27, PADV = 32, PADH = 32;
const heightAt = (text, w) => text.split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length * CH / Math.max(1, w - PADH))), 0) * LINE + PADV;
const need = (n, w) => n.type !== 'text' ? Promise.resolve(false) : !(n.text || '').trim() ? Promise.resolve({ empty: true, height: 0, overflowX: 0 }) : Promise.resolve({ height: heightAt(n.text, w), overflowX: 0 });
function svg(title, nodes, long, before) {
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const x1 = Math.min(...xs) - 20, y1 = Math.min(...ys) - 60;
  const x2 = Math.max(...nodes.map((n) => n.x + n.width)) + 20, y2 = Math.max(...nodes.map((n) => n.y + n.height)) + 20;
  const B = new Map((before || []).map((n) => [n.id, n]));
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x1} ${y1} ${x2 - x1} ${y2 - y1}" width="${Math.round((x2 - x1) / 2)}" height="${Math.round((y2 - y1) / 2)}"><rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="#1e1e1e"/>`;
  s += `<text x="${x1 + 10}" y="${y1 + 40}" fill="#fff" font-size="36" font-family="sans-serif">${title}</text>`;
  for (const n of nodes.filter((n) => n.type === 'group')) s += `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" fill="none" stroke="#888" stroke-dasharray="8" stroke-width="3"/>`;
  for (const n of nodes.filter((n) => n.type !== 'group')) {
    const b = B.get(n.id);
    const movedN = b && (b.x !== n.x || b.y !== n.y);
    const fill = long.has(n.id) ? '#5b3fa0' : movedN ? '#a0622f' : '#333';
    s += `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="8" fill="${fill}" stroke="#ddd" stroke-width="3"/>`;
    const need = long.has(n.id) ? heightAt(n.text, n.width) : 0;
    if (need > n.height + 2) s += `<rect x="${n.x}" y="${n.y + n.height}" width="${n.width}" height="${need - n.height}" fill="#f00" opacity="0.35"/>`;
  }
  return s + '</svg>';
}
(async () => {
  const dir = process.argv[2] || '/tmp/bench';
  fs.mkdirSync(dir, { recursive: true });
  const cfgs = JSON.parse(process.env.CFGS || '{"local":{}}');
  for (const [name, nodes] of Object.entries(refs())) {
    if (!nodes.length) continue;
    const long = new Set(nodes.filter((n) => n.type === 'text' && heightAt(n.text || '', n.width) > n.height + 4 && (n.text || '').trim()).map((n) => n.id));
    fs.writeFileSync(`${dir}/${name}-0-before.json`, JSON.stringify({ title: name + ' before', nodes, long: [...long], before: nodes, need: nodes.map((n) => [n.id, long.has(n.id) ? heightAt(n.text, n.width) : 0]) }));
    for (const [label, cfg] of Object.entries(cfgs)) {
      const r = await G.plan(nodes, need, Object.assign({}, G.CFG, { symmetry: false }, cfg));
      fs.writeFileSync(`${dir}/${name}-${label}.json`, JSON.stringify({ title: name + ' ' + label, nodes: r.nodes, long: [...long], before: nodes, need: r.nodes.map((n) => [n.id, long.has(n.id) ? heightAt(n.text, n.width) : 0]) }));
    }
  }
})();
