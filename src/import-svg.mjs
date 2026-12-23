// 一次性迁移：把手画的 SVG 领域图认成 model.yaml + layout.yaml，枚举释义并进词表。
// 只认本工具早期的画法（标题底色 + 外框的类、折角便签、折线关系），认不出的会列出来。
import { Document } from 'yaml';
import { arrange, fieldText, layoutYaml, ruleLines } from './layout.mjs';
import { readModel } from './model.mjs';
import { parseGlossary } from './glossary.mjs';
import { BOX, RULES } from './style.mjs';

const near = (a, b, t = 1) => Math.abs(a - b) <= t;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : ENTITIES[name] ?? all);

// ---------- SVG ----------

function translate(value) {
  if (!value) return [0, 0];
  const m = value.match(/^\s*translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)\s*$/);
  if (!m) throw new Error(`只支持 translate 变换，遇到 transform="${value}"`);
  return [+m[1], +(m[2] ?? 0)];
}

function pathPoints(d) {
  if (/[^MLHVZ\d\s.,-]/.test(d)) return null; // 曲线和相对坐标不参与识别，照原样显示
  const pts = [];
  let x = 0, y = 0;
  for (const [, cmd, args] of d.matchAll(/([MLHV])([^MLHVZ]*)/g)) {
    const n = (args.match(/-?[\d.]+/g) ?? []).map(Number);
    if (cmd === 'H') x = n.at(-1);
    else if (cmd === 'V') y = n.at(-1);
    else [x, y] = n.slice(-2);
    pts.push([x, y]);
  }
  return pts;
}

function measure(e) {
  const n = k => parseFloat(e.a[k] ?? 0);
  let pts;
  if (e.tag === 'rect') pts = [[n('x'), n('y')], [n('x') + n('width'), n('y') + n('height')]];
  else if (e.tag === 'line') pts = [[n('x1'), n('y1')], [n('x2'), n('y2')]];
  else if (e.tag === 'text') pts = [[n('x'), n('y')]];
  else if (e.tag === 'path') pts = pathPoints(e.a.d ?? '');
  else if (e.tag === 'polyline' || e.tag === 'polygon') {
    const v = (e.a.points ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [];
    pts = v.flatMap((x, i) => i % 2 ? [] : [[x, v[i + 1]]]);
  }
  if (!pts?.length) return;
  e.pts = pts.map(([x, y]) => [x + e.dx, y + e.dy]);
  const xs = e.pts.map(p => p[0]), ys = e.pts.map(p => p[1]);
  e.x = Math.min(...xs); e.y = Math.min(...ys);
  e.w = Math.max(...xs) - e.x; e.h = Math.max(...ys) - e.y;
}

const INHERITED = ['fill', 'stroke', 'stroke-dasharray', 'text-anchor'];

function parseSvg(src) {
  const els = [], stack = [];
  let root;
  const tags = /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  for (const m of src.matchAll(tags)) {
    const [all, close, tag, attrs, self] = m;
    if (!tag) continue;
    if (close) {
      const open = stack.pop();
      if (open?.tag !== tag) throw new Error(`SVG 标签不配对：${all}`);
      if (tag === 'text') {
        // 按 SVG 默认规则折叠空白，字符下标才能和浏览器量到的对上
        open.text = decode(src.slice(open.end, m.index).replace(/<[^>]*>/g, '')).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '');
      }
      continue;
    }
    const parent = stack.at(-1);
    const a = {};
    for (const k of INHERITED) if (parent?.a[k] !== undefined) a[k] = parent.a[k];
    for (const [, k, q1, q2] of attrs.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[k] = decode(q1 ?? q2);
    const [dx, dy] = translate(a.transform);
    const e = {
      tag, a, at: m.index + 1 + tag.length, end: m.index + all.length, text: '',
      dx: (parent?.dx ?? 0) + dx, dy: (parent?.dy ?? 0) + dy,
      skip: parent?.skip || /^(defs|marker|symbol|clipPath|mask|pattern)$/.test(tag),
    };
    if (tag === 'svg' && !root) root = e;
    if (!e.skip) {
      measure(e);
      if (e.pts) els.push(e);
    }
    if (!self) stack.push(e);
  }
  if (!root) throw new Error('不是 SVG 文件');
  if (stack.length) throw new Error(`SVG 标签没有闭合：<${stack.at(-1).tag}>`);
  const view = root.a.viewBox?.trim().split(/[\s,]+/).map(Number)
    ?? [0, 0, parseFloat(root.a.width), parseFloat(root.a.height)];
  if (view.length !== 4 || view.some(Number.isNaN)) throw new Error('SVG 缺少 viewBox');
  return { root, els, view };
}

// ---------- 几何 ----------

const within = (e, r) => e.x >= r.x - 1 && e.y >= r.y - 1 && e.x + e.w <= r.x + r.w + 1 && e.y + e.h <= r.y + r.h + 1;
const onEdge = (r, [x, y]) =>
  x >= r.x - 1 && x <= r.x + r.w + 1 && y >= r.y - 1 && y <= r.y + r.h + 1 &&
  (near(x, r.x) || near(x, r.x + r.w) || near(y, r.y) || near(y, r.y + r.h));
const overlap = (a, al, b, bl) => Math.min(a + al, b + bl) - Math.max(a, b) > 1;
const abut = (a, b) =>
  ((near(a.y + a.h, b.y) || near(a.y, b.y + b.h)) && overlap(a.x, a.w, b.x, b.w)) ||
  ((near(a.x + a.w, b.x) || near(a.x, b.x + b.w)) && overlap(a.y, a.h, b.y, b.h));
const gap = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
function toSegment(p, a, b) {
  const len = gap(a, b) ** 2;
  const t = len && Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len));
  return gap(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
}
const toWire = (p, w) => {
  const pts = w.tag === 'polygon' ? [...w.pts, w.pts[0]] : w.pts;
  return Math.min(...pts.slice(1).map((b, i) => toSegment(p, pts[i], b)));
};
const least = (list, score) => list.reduce((best, x) => (!best || score(x) < score(best) ? x : best), null);

// ---------- 识别 ----------

function recognize({ els }, issues) {
  const rects = els.filter(e => e.tag === 'rect');
  const texts = els.filter(e => e.tag === 'text' && e.text.trim());
  const hollow = r => !r.o && r.a.fill === 'none';

  // 图例不参与识别，只记位置
  const legendTitle = texts.find(t => t.text.trim() === '图例');
  const legend = legendTitle && least(rects.filter(r => within(legendTitle, r)), r => r.w * r.h);
  if (legend) for (const e of els) if (within(e, legend)) e.o = 'legend';

  // 类和枚举：标题底色 + 外框，两个矩形左上角和宽度相同
  const boxes = [];
  for (const r of rects) {
    if (!hollow(r)) continue;
    const head = rects.find(h => !h.o && h.a.fill !== 'none' && near(h.x, r.x) && near(h.y, r.y) && near(h.w, r.w) && h.h < r.h);
    if (!head) continue;
    const o = `b${boxes.length}`;
    const mine = els.filter(e => !e.o && /^(rect|line|text)$/.test(e.tag) && within(e, r));
    for (const e of mine) e.o = o;
    const lines = mine.filter(e => e.text.trim()).sort((a, b) => a.y - b.y);
    const title = lines.filter(t => t.y <= r.y + head.h);
    const nameEl = title.findLast(t => !t.text.startsWith('«'));
    if (!nameEl) { issues.push({ kind: '没认出来', text: `有一个框没有名称（图上 ${r.x}, ${r.y}）` }); continue; }
    const stereo = title.find(t => t.text.startsWith('«'))?.text.trim() ?? '';
    boxes.push({
      o, x: r.x, y: r.y, w: r.w, h: r.h, nameEl, stereo, isEnum: /enum/i.test(stereo),
      name: nameEl.text.replace(/\{.*\}/, '').trim(), abstract: nameEl.text.includes('{abstract}'),
      tint: [head.a.fill, +(head.a['fill-opacity'] ?? 1)],
      body: lines.filter(t => !title.includes(t)), fields: [], values: [], notes: [], rels: [],
    });
  }

  // 限界上下文：小标签压在大框左上角
  const contexts = [];
  for (const tab of rects) {
    if (!hollow(tab)) continue;
    const label = texts.find(t => !t.o && within(t, tab));
    const frame = label && rects.find(f => hollow(f) && f !== tab && near(f.x, tab.x) && near(f.y, tab.y + tab.h) && f.w > tab.w && f.h > tab.h);
    if (!frame) continue;
    const c = { tab: tab.w, o: `c${contexts.length}`, name: label.text.trim(), label, x: tab.x, y: tab.y, w: frame.w, h: tab.h + frame.h };
    for (const e of [tab, frame, label]) e.o = c.o;
    c.boxes = boxes.filter(b => within(b, c));
    for (const b of c.boxes) b.context = c;
    contexts.push(c);
  }

  // 限定符：写着「: 键」的小框
  const quals = [];
  for (const t of texts) {
    if (t.o || !/^\s*:/.test(t.text)) continue;
    const r = least(rects.filter(r => hollow(r) && within(t, r)), r => r.w * r.h);
    if (r) quals.push(Object.assign(r, { key: t.text.replace(/^\s*:\s*/, ''), keyEl: t }));
  }

  // 约束便签：有底色、第一行以 { 开头
  const notes = [];
  for (const e of els) {
    if (e.o || e.a.fill === 'none' || !/^(path|rect|polygon)$/.test(e.tag)) continue;
    const lines = texts.filter(t => !t.o && within(t, e)).sort((a, b) => a.y - b.y);
    if (!lines[0]?.text.trim().startsWith('{')) continue;
    const note = { o: `n${notes.length}`, x: e.x, y: e.y, w: e.w, h: e.h, lines };
    for (const m of els) if (!m.o && within(m, e)) m.o = note.o;
    notes.push(note);
  }

  // 连线：便签引线先摘掉，剩下的按端点拼成关系
  const ends = w => w.tag === 'polygon' ? w.pts : [w.pts[0], w.pts.at(-1)];
  let wires = els.filter(e => !e.o && /^(polyline|polygon|line)$/.test(e.tag) && e.pts.length > 1);
  for (const w of wires) {
    if (w.tag === 'polygon') continue;
    const [a, b] = ends(w);
    for (const [p, q] of [[a, b], [b, a]]) {
      const note = notes.find(n => onEdge(n, p)), box = boxes.find(x => onEdge(x, q));
      if (note && box) { w.o = note.o; note.box = box; box.notes.push(note); }
    }
  }
  for (const n of notes) if (!n.box) issues.push({ kind: '没认出来', text: `这条约束没有引线连到类：${n.lines[0].text}` });

  // 两端都落在别的线中段的，是关系之间的约束（如 {xor}），不能把两条关系并成一条
  wires = wires.filter(w => !w.o);
  const ties = [];
  const midway = (p, self) => !boxes.some(b => onEdge(b, p)) &&
    wires.find(o => o !== self && o.tag !== 'polygon' && toWire(p, o) <= 1 && !o.pts.some(v => gap(v, p) <= 1));
  for (const w of wires) {
    if (w.tag === 'polygon') continue;
    const over = ends(w).map(p => midway(p, w));
    if (over.every(Boolean)) ties.push({ o: `x${ties.length}`, wires: [w], over });
  }
  for (const t of ties) t.wires[0].o = t.o;

  const parts = [...wires.filter(w => !w.o), ...quals];
  const joined = (a, b) => {
    const probe = (x, y) => !quals.includes(x) && ends(x).some(p => quals.includes(y) ? onEdge(y, p) : toWire(p, y) <= 1);
    return probe(a, b) || probe(b, a);
  };
  const rels = [], seen = new Set();
  for (const start of parts) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (const a of group) for (const b of parts) if (!seen.has(b) && joined(a, b)) { seen.add(b); group.push(b); }

    const contacts = [];
    const touch = (box, p, extra) => {
      if (!contacts.some(c => c.box === box && gap(c.p, p) <= 2)) contacts.push({ box, p, ...extra });
    };
    let head, arrow;
    for (const w of group) {
      if (quals.includes(w)) {
        const box = boxes.find(b => abut(w, b));
        if (box) touch(box, [w.x + w.w / 2, w.y + w.h / 2], { qual: w.key, slot: w });
        continue;
      }
      for (const p of ends(w)) {
        const box = boxes.find(b => onEdge(b, p));
        if (box) { touch(box, p); if (w.tag === 'polygon') head = { box, w }; }
      }
      if (w.tag === 'polyline' && w.pts.length === 3) arrow = boxes.find(b => onEdge(b, w.pts[1])) ?? arrow;
    }
    if (contacts.length < 2) {
      if (group.some(w => w.tag !== 'line')) issues.push({ kind: '没认出来', text: `有一条线没认出两端连着谁（图上 ${start.x}, ${start.y}）` });
      continue;
    }
    const lines = group.filter(w => !quals.includes(w));
    const kind = head ? (head.w.pts.length === 3 ? '泛化' : head.w.a.fill === 'none' ? '聚合' : '组合')
      : lines.some(w => w.a['stroke-dasharray']) ? '依赖' : '关联';
    const main = head?.box ?? arrow;
    if (main) contacts.sort((a, b) => (b.box === main) - (a.box === main));
    const rel = { o: `r${rels.length}`, kind, directed: !!main, ends: contacts, wires: lines };
    for (const w of group) { w.o = rel.o; if (w.keyEl) w.keyEl.o = rel.o; }
    for (const box of new Set(contacts.map(c => c.box))) box.rels.push(rel);
    rels.push(rel);
  }

  // 线旁边的字：基数归到最近的一端，其余当作关系名
  for (const t of texts) {
    if (t.o) continue;
    const s = t.text.trim(), p = t.pts[0];
    const mult = s.match(/^(?:\d+|N|\*)(?:\.\.(?:\d+|N|\*))?(?=\s|$)/)?.[0];
    const score = r => Math.min(...r.wires.map(w => toWire(p, w)));
    const r = least([...rels, ...ties], score);
    if (!r || score(r) > (mult ? 15 : 30)) continue;
    t.o = r.o;
    (r.words ??= []).push(t);
    if (mult && r.ends) {
      const end = least(r.ends, c => gap(c.p, p));
      end.mult = mult;
      end.role = s.slice(mult.length).trim();
      end.word = t;
    } else { r.label = s; r.labelWord = t; }
  }
  for (const t of ties) t.rels = t.over.map(w => rels.find(r => r.wires.includes(w))).filter(Boolean);

  return { boxes, contexts, notes, rels, ties, texts, legend };
}

// ---------- 转成 YAML ----------

const round = p => p.map(v => Math.round(v * 10) / 10);

export function importSvg({ svg, glossary: md, id, name, glossaryPath, schema }) {
  const issues = [], parsed = parseSvg(svg), { boxes, contexts, rels, ties, texts, legend } = recognize(parsed, issues);
  if (!boxes.length) throw new Error('图上没有认出任何类');
  const drawn = boxes.filter(b => b.isEnum), classes = boxes.filter(b => !b.isEnum);
  const valuesOf = b => b.body.reduce((list, el) => {
    const m = el.text.match(/^\s*([^：]+)：(.*)$/);
    if (m) list.push({ name: m[1].trim(), def: m[2] }); else if (list.length) list.at(-1).def += el.text.trim();
    return list;
  }, []);
  const enums = drawn.map(b => ({ name: b.name, options: valuesOf(b), group: texts.filter(t => !t.o && near(t.x, b.x) && t.y < b.y).sort((p, q) => q.y - p.y)[0]?.text.trim() }));
  const merged = mergeEnums(md, enums), glossary = parseGlossary(merged);

  // 聚合边界：虚线框 + 「聚合：X」
  const outlines = texts.filter(t => /^聚合：/.test(t.text)).map(t => {
    const e = least(parsed.els.filter(e => !e.o && /^(rect|path)$/.test(e.tag) && e.a['stroke-dasharray'] && within(t, e)), e => e.w * e.h);
    return e && { root: t.text.slice(3).trim(), e };
  }).filter(Boolean);
  const inOutline = (b, e) => {
    if (e.tag === 'rect') return within(b, e);
    const [x, y] = [b.x + b.w / 2, b.y + b.h / 2]; // 多边形：看中心点在不在里面
    return e.pts.reduce((odd, p, i) => { const q = e.pts.at(i - 1); return (p[1] > y) !== (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0] ? !odd : odd; }, false);
  };

  const model = { id, name, title: undefined, subtitle: undefined, glossary: glossaryPath, contexts: {}, relations: [] };
  const layout = { classes: {}, rules: {}, contexts: {}, aggregates: {}, relations: {}, choices: {} };
  const top = texts.filter(t => !t.o && t.y < 60);
  const title = top.find(t => t.a['text-anchor'] !== 'end')?.text, subtitle = top.find(t => t.a['text-anchor'] === 'end')?.text;
  if (title && title !== `${name}领域模型`) model.title = title;
  model.subtitle = subtitle;

  const reading = (a, b) => Math.abs(a.y - b.y) > 60 ? a.y - b.y : a.x - b.x; // 按看图的顺序写：从上到下、从左到右
  for (const c of contexts.toSorted(reading)) {
    const mine = classes.filter(b => b.context === c).sort((a, b) => a.y - b.y || a.x - b.x);
    if (!mine.length) continue;
    model.contexts[c.name] = Object.fromEntries(mine.map(b => {
      const at = { x: b.x, y: b.y, w: b.w }, tight = [], room = b.w - 2 * BOX.pad + 4;
      const fields = b.body.map(el => {
        const m = el.text.match(/^\s*(.+?) : (.+)$/);
        if (!m) return [el.text, null];
        const [, label, type] = m, suffix = type.match(/\s*\[[^\]]*\]$/)?.[0] ?? '', list = type.slice(0, type.length - suffix.length).split('|').map(s => s.trim());
        const plain = label.replace(/^\//, ''), hits = enums.filter(e => list.length > 1 ? e.options.length === list.length && e.options.every((o, i) => o.name === list[i]) : e.name === plain);
        const found = hits.find(e => e.name.startsWith(b.name) || e.name.includes(plain)) ?? hits[0];
        for (const narrow of [false, true]) if (found && fieldText({ label, type: found.name + suffix }, found.options.map(o => o.name), room, narrow) === el.text) {
          if (narrow) tight.push(plain);
          return [label, found.name + suffix];
        }
        return [label, type];
      });
      if (tight.length) at.tight = tight;
      layout.classes[b.name] = at;
      const outline = outlines.find(o => o.root !== b.name && inOutline(b, o.e));
      const rules = b.notes.flatMap(n => {
        const need = RULES.first + RULES.line * (n.lines.length - 1) + RULES.bottom, wire = parsed.els.find(e => e.tag === 'polyline' && e.o === n.o);
        const [p, q] = wire.pts, spot = Math.round(near(p[0], q[0]) ? p[0] : p[1]);
        layout.rules[b.name] = { x: n.x, y: n.y, w: n.w, ...(n.h > need && { h: n.h }), link: spot };
        const groups = [];
        for (const l of n.lines) { if (l.text.startsWith('{') || !groups.length) groups.push([]); groups.at(-1).push(l.text); }
        return groups.map(g => {
          const whole = g.map(s => s.trim()).join(''), joined = whole.replace(/^\{/, '').replace(/\}$/, '');
          const again = ruleLines(joined, n.w - 2 * RULES.pad + 4); // 自动折行折得一样，就不用记住断在哪
          return again.length === g.length && again.every((s, i) => s === g[i]) ? joined : g.join('\n').replace(/^\{/, '').replace(/\}$/, '');
        });
      });
      return [b.name, {
        ...(b.stereo && { kind: b.stereo.replace(/[«»]/g, '') }), ...(b.abstract && { abstract: true }), ...(outline && { aggregate: outline.root }),
        ...(fields.length && { fields: Object.fromEntries(fields) }), ...(rules.length && { rules }),
      }];
    }));
    layout.contexts[c.name] = { x: c.x, y: c.y, w: c.w, h: c.h, tab: c.tab };
  }
  for (const { root, e } of outlines) layout.aggregates[root] = { x: e.x, y: e.y, w: e.w, h: e.h, ...(e.tag === 'path' && { path: shift(e.a.d, e.dx, e.dy) }) };
  if (legend) layout.legend = { x: legend.x, y: legend.y, w: legend.w };

  const keys = new Map(), SIZE = { 组合: 16, 聚合: 16 };
  for (const r of rels) {
    const ends = r.ends.map(e => e.box.name), item = { [r.kind]: ends };
    if (r.ends.some(e => e.mult)) item['基数'] = r.ends.map((e, i) => e.mult ? (e.role ? `${e.mult} ${e.role}` : /^\d+$/.test(e.mult) ? +e.mult : e.mult) : r.kind === '组合' && !i ? 1 : null);
    const [q] = r.ends.filter(e => e.qual);
    if (q && q !== r.ends[0]) { ends.reverse(); item['基数']?.reverse(); r.ends.reverse(); }
    if (q) item['限定'] = q.qual;
    if (r.label) item['名称'] = r.label;
    const tie = ties.find(t => t.rels.includes(r));
    if (tie) item['二选一'] = `${ends[0] === ends[1] ? ends[0] : tie.rels[0].ends.map(e => e.box.name).find(n => tie.rels[1].ends.some(e => e.box.name === n))}对应谁`;
    model.relations.push(item);
    const base = ends.join('—'), n = (keys.get(base) ?? 0) + 1;
    keys.set(base, n);
    r.key = n > 1 ? `${base}（${n}）` : base;

    const lines = r.wires.filter(w => w.tag !== 'polygon' && !(r.kind === '依赖' && w.pts.length === 3)).map(w => w.pts.map(round));
    const tip = r.directed && round(r.ends[0].p);
    if (r.ends.length === 2) { // 理成从第一端到第二端
      let [line] = lines;
      const start = q ? null : round(r.ends[0].p), gap = p => start ? Math.hypot(p[0] - start[0], p[1] - start[1]) : (near(p[0], q.slot.x) || near(p[0], q.slot.x + q.slot.w) || near(p[1], q.slot.y) || near(p[1], q.slot.y + q.slot.h)) && p[0] >= q.slot.x - 1 && p[0] <= q.slot.x + q.slot.w + 1 && p[1] >= q.slot.y - 1 && p[1] <= q.slot.y + q.slot.h + 1 ? 0 : 1;
      if (gap(line[0]) > gap(line.at(-1))) line = [...line].reverse();
      if (SIZE[r.kind]) line = [tip, ...line.slice(1)]; // 补上菱形占的那一截
      layout.relations[r.key] = { lines: [line] };
    } else {
      const i = lines.findIndex(l => l.some(p => Math.hypot(p[0] - tip[0], p[1] - tip[1]) <= 15));
      let [first] = lines.splice(i, 1);
      if (Math.hypot(first.at(-1)[0] - tip[0], first.at(-1)[1] - tip[1]) < Math.hypot(first[0][0] - tip[0], first[0][1] - tip[1])) first = [...first].reverse();
      layout.relations[r.key] = { lines: [[tip, ...first.slice(1)], ...lines] };
    }
    if (q) layout.relations[r.key].qualifier = [q.slot.x, q.slot.y, q.slot.w];
  }
  for (const t of ties) layout.choices[model.relations[rels.indexOf(t.rels[0])]['二选一']] = { line: t.wires[0].pts.map(round) };

  // 文字位置和默认规则算出来的不一样，才记下来
  const compact = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === 'object' && !Object.keys(v).length)));
  const write = () => ({ model: modelYaml(compact(model), schema), layout: layoutYaml(compact(layout), 'zh') });
  const scene = arrange(readModel(write().model), layout, glossary);
  for (const [i, r] of rels.entries()) {
    const labels = {}, spots = scene.rels[i].spots, word = t => [t.x, t.y, ...(t.a['text-anchor'] && t.a['text-anchor'] !== 'start' ? [t.a['text-anchor']] : [])];
    const differs = (s, t) => !s || !near(s.at[0], t.x, 0.6) || !near(s.at[1], t.y, 0.6) || (s.anchor ?? 'start') !== (t.a['text-anchor'] ?? 'start');
    r.ends.forEach((e, k) => { if (e.word && differs(spots.filter(s => s.text !== r.label)[r.ends.slice(0, k).filter(x => x.word).length], e.word)) labels[k] = word(e.word); });
    if (r.labelWord && differs(spots.find(s => s.text === r.label), r.labelWord)) labels.name = word(r.labelWord);
    if (Object.keys(labels).length) layout.relations[r.key].labels = labels;
  }
  return { ...write(), glossary: merged, issues: issues.map(i => i.text), added: enums.length };
}

function shift(d, dx, dy) {
  return d.replace(/([MLHV])([^MLHVZ]*)/g, (_, cmd, args) => {
    const n = args.match(/-?[\d.]+/g).map(Number);
    return cmd + (cmd === 'H' ? n[0] + dx : cmd === 'V' ? n[0] + dy : `${n[0] + dx},${n[1] + dy}`);
  });
}

// 枚举取值写进词表：已有词条就接在后面，没有就加在同名分组的末尾
function mergeEnums(md, enums) {
  const lines = md.replace(/\s+$/, '').split('\n');
  const isHead = l => /^\*\*.+?\*\*(（.+?）)?：/.test(l) || /^##\s/.test(l);
  for (const e of enums) {
    const list = e.options.map(o => `- ${o.name}：${o.def}`);
    const at = lines.findIndex(l => l.startsWith(`**${e.name}**：`));
    if (at >= 0) {
      let end = at + 1;
      while (end < lines.length && !isHead(lines[end])) end++;
      while (!lines[end - 1].trim()) end--;
      lines.splice(end, 0, ...list);
      continue;
    }
    let from = lines.findIndex(l => l.replace(/^##\s+/, '').trim() === e.group && l.startsWith('##'));
    if (from < 0) { lines.push('', `## ${e.group ?? '枚举'}`); from = lines.length - 1; }
    let end = from + 1;
    while (end < lines.length && !/^##\s/.test(lines[end])) end++;
    while (!lines[end - 1].trim()) end--;
    lines.splice(end, 0, '', `**${e.name}**：`, ...list);
  }
  return `${lines.join('\n')}\n`;
}

function modelYaml(model, schema) {
  const doc = new Document(model);
  for (const r of doc.get('relations').items) r.flow = true;
  return `${schema ? `# yaml-language-server: $schema=${schema}\n` : ''}${doc.toString({ lineWidth: 0, flowCollectionPadding: true }).replace(/: null$/gm, ':')}`;
}
