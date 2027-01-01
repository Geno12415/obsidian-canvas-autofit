'use strict';
// How much a fit changed the design. Lower is better everywhere.
const notes = (ns) => ns.filter((n) => n.type !== 'group');
const ov = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
const bbox = (ns) => {
  const xs = ns.map((n) => n.x), ys = ns.map((n) => n.y);
  const x2 = ns.map((n) => n.x + n.width), y2 = ns.map((n) => n.y + n.height);
  return (Math.max(...x2) - Math.min(...xs)) * (Math.max(...y2) - Math.min(...ys));
};
function metrics(before, after, need) {
  const A = new Map(after.map((n) => [n.id, n]));
  const nb = notes(before), na = notes(after);
  let overlaps = 0;
  for (let i = 0; i < na.length; i++) for (let j = i + 1; j < na.length; j++) if (ov(na[i], na[j]) && !ov(nb.find((x) => x.id === na[i].id), nb.find((x) => x.id === na[j].id))) overlaps++;
  let moved = 0, dist = 0;
  for (const b of before) { const a = A.get(b.id); if (a.x !== b.x || a.y !== b.y) { moved++; dist += Math.abs(a.x - b.x) + Math.abs(a.y - b.y); } }
  let rowBroken = 0, colBroken = 0, flips = 0;
  for (let i = 0; i < nb.length; i++) for (let j = i + 1; j < nb.length; j++) {
    const p = nb[i], q = nb[j], P = A.get(p.id), Q = A.get(q.id);
    if (Math.abs(p.y - q.y) <= 2 && Math.abs(P.y - Q.y) > 2) rowBroken++;
    if (Math.abs(p.x - q.x) <= 2 && Math.abs(P.x - Q.x) > 2) colBroken++;
    if (p.x + p.width <= q.x && !(P.x + P.width <= Q.x + 0.5) && !(P.y + P.height <= Q.y || Q.y + Q.height <= P.y)) flips++;
    if (p.y + p.height <= q.y && !(P.y + P.height <= Q.y + 0.5) && !(P.x + P.width <= Q.x || Q.x + Q.width <= P.x)) flips++;
  }
  // spacing rhythm: neighbours stacked or side by side with a small gap keep that gap
  let gapChanged = 0;
  for (const p of nb) for (const q of nb) {
    if (p === q) continue;
    const P = A.get(p.id), Q = A.get(q.id);
    const gv = q.y - (p.y + p.height), gh = q.x - (p.x + p.width);
    const hx = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x) > 0;
    const vx = Math.min(p.y + p.height, q.y + q.height) - Math.max(p.y, q.y) > 0;
    if (hx && gv >= 0 && gv <= 80 && Math.abs((Q.y - (P.y + P.height)) - gv) > 4) gapChanged++;
    if (vx && gh >= 0 && gh <= 80 && Math.abs((Q.x - (P.x + P.width)) - gh) > 4) gapChanged++;
  }
  const area = bbox(na) / bbox(nb);
  const fill = (ns) => ns.reduce((s, n) => s + n.width * n.height, 0) / bbox(ns);
  const emptyAdded = fill(nb) - fill(na); // how much emptier the canvas got
  let tall = 0, drift = 0, grown = 0, unfit = 0;
  for (const b of nb) {
    const a = A.get(b.id);
    if (need && need.has(b.id) && a.height + 1 < need.get(b.id)(a.width)) unfit++;
    if (a.width === b.width && a.height === b.height) continue;
    grown++;
    if (a.height / a.width > 2) tall++;
    const target = Math.min(1.8, Math.max(0.6, b.width / b.height));
    drift += Math.abs(Math.log(a.width / a.height / target));
  }
  return { overlaps, unfit, moved, dist: Math.round(dist), rowBroken, colBroken, gapChanged, flips, area: +area.toFixed(2), emptyAdded: +emptyAdded.toFixed(2), tall, drift: +(grown ? drift / grown : 0).toFixed(2) };
}
module.exports = { metrics };
