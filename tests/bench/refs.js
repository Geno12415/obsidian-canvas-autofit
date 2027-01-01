'use strict';
// Reference canvases for the layout bench: common ways people lay out a canvas.
// Each has one or more notes with more text than fits, placed where growth is hard.
const AR = 'التعلم من غير تطبيق زي إنك تتعلم السباحة من كتاب. لازم تجرب وتغلط وتصلّح، وكل ساعة تطبيق بتعلّمك أكتر من عشر ساعات كورسات. ';
const L = (k) => AR.repeat(k);
const S = 'عنوان قصير';
let uid = 0;
const t = (x, y, w, h, text, id) => ({ id: id || 'n' + (++uid), type: 'text', text: text || S, x, y, width: w, height: h });
const g = (x, y, w, h, label, id) => ({ id: id || 'g' + (++uid), type: 'group', label: label || 'group', x, y, width: w, height: h });

function refs() {
  uid = 0;
  const out = {};
  // 1. the test canvas sent to the user
  out.testCanvas = require('fs').existsSync(__dirname + '/test.canvas')
    ? JSON.parse(require('fs').readFileSync(__dirname + '/test.canvas', 'utf8')).nodes : [];
  // 2. kanban: 4 columns of cards, one long card mid-column
  {
    const n = [];
    for (let c = 0; c < 4; c++) {
      n.push(t(c * 300, -80, 260, 60, 'عمود ' + (c + 1), 'h' + c));
      for (let r = 0; r < 4; r++) n.push(t(c * 300, r * 100, 260, 80, c === 1 && r === 1 ? L(3) : S + ' ' + r, 'k' + c + r));
    }
    out.kanban = n;
  }
  // 3. grid 3x3 with a long centre
  {
    const n = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
      n.push(t(c * 290, r * 160, 250, 120, r === 1 && c === 1 ? L(2) : S, 'c' + r + c));
    out.grid = n;
  }
  // 4. flowchart: a centred vertical chain with side branches
  {
    const n = [];
    for (let i = 0; i < 5; i++) n.push(t(300, i * 140, 240, 80, i === 2 ? L(2) : 'خطوة ' + (i + 1), 'f' + i));
    n.push(t(20, 140, 200, 80, 'فرع يسار', 'fl'));
    n.push(t(620, 280, 200, 80, 'فرع يمين', 'fr'));
    out.flowchart = n;
  }
  // 5. mind map: centre with branches on both sides
  {
    const n = [t(400, 240, 260, 100, 'الفكرة الرئيسية', 'm0')];
    const ys = [40, 240, 440];
    ys.forEach((y, i) => n.push(t(60, y, 240, 80, i === 1 ? L(2) : 'فرع ' + i, 'ml' + i)));
    ys.forEach((y, i) => n.push(t(760, y, 240, 80, i === 0 ? L(1) : 'فرع ' + i, 'mr' + i)));
    out.mindmap = n;
  }
  // 6. timeline: two rows of small cards
  {
    const n = [];
    for (let i = 0; i < 6; i++) n.push(t(i * 230, 0, 200, 100, i === 1 || i === 4 ? L(1) : 'سنة ' + (2020 + i), 'tl' + i));
    for (let i = 0; i < 6; i++) n.push(t(i * 230, 180, 200, 100, 'حدث ' + i, 'tb' + i));
    out.timeline = n;
  }
  // 7. nested groups
  {
    out.nested = [
      g(0, 0, 640, 520, 'A', 'gA'),
      t(24, 24, 280, 80, S, 'a1'), t(328, 24, 280, 80, S, 'a2'),
      g(24, 140, 592, 300, 'B', 'gB'),
      t(48, 164, 250, 80, L(2), 'b1'), t(322, 164, 250, 80, S, 'b2'),
      t(48, 268, 250, 80, S, 'b3'),
      g(700, 0, 400, 300, 'C', 'gC'),
      t(724, 24, 340, 100, S, 'c1'),
      t(0, 600, 300, 80, 'تحت الجروب', 'u1'),
    ];
  }
  // 8. study sheet: a wide title, then three masonry columns
  {
    const n = [t(0, 0, 900, 80, 'ملخص المحاضرة', 'title')];
    const cols = [[120, 80, 160], [80, 200, 80], [160, 80, 120]];
    cols.forEach((hs, c) => {
      let y = 120;
      hs.forEach((h, r) => { n.push(t(c * 310, y, 280, h, c === 0 && r === 0 ? L(2) : S, 's' + c + r)); y += h + 30; });
    });
    out.masonry = n;
  }
  // 9. sparse: lots of room, nothing should move
  out.sparse = [t(0, 0, 240, 80, L(2), 'p1'), t(1200, 0, 240, 80, S, 'p2'), t(0, 1400, 240, 80, S, 'p3')];
  // 10. dense mosaic (seeded)
  {
    let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const n = []; let y = 0;
    for (let r = 0; r < 4; r++) {
      let x = 0, rowH = 0;
      for (let c = 0; c < 4; c++) {
        const w = 180 + Math.round(rnd() * 120), h = 60 + Math.round(rnd() * 100);
        n.push(t(x, y, w, h, rnd() < 0.2 ? L(1 + Math.round(rnd() * 2)) : S, 'z' + r + c));
        x += w + 40; rowH = Math.max(rowH, h);
      }
      y += rowH + 40;
    }
    out.mosaic = n;
  }
  return out;
}
module.exports = { refs };
