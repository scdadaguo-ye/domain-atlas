// 模型 + 已保存的位置 → 场景：每个框、便签、连线、文字的确切位置。
// 没有位置的类自动摆放，摆好的结果放在 fresh 里，由命令行写回 layout.yaml。
import { Document, isMap, parseDocument } from 'yaml';
import { BOX, INK, KINDS, MARK, NOTE, QUAL, RULES, SOFT, kindOf, widthOf, wrap } from './style.mjs';
import { InputError, guess, parseYaml } from './model.mjs';
import { Router, hits, merge, segments } from './route.mjs';
import { languageOf, pick } from './text.mjs';

const EDGE = 20, TOP = 80, TAB = 24, GAP = 40;
const SECTIONS = ['classes', 'rules', 'contexts', 'aggregates', 'relations', 'choices', 'legend'];
const near = (a, b) => Math.abs(a - b) < 1;
const right = r => r.x + r.w, bottom = r => r.y + r.h;
const overlaps = (a, b, pad = 0) => a.x < right(b) + pad && right(a) + pad > b.x && a.y < bottom(b) + pad && bottom(a) + pad > b.y;
const inside = (a, b, pad = 0) => a.x >= b.x + pad && a.y >= b.y + pad && right(a) <= right(b) - pad && bottom(a) <= bottom(b) - pad;
const union = list => {
  const x = Math.min(...list.map(r => r.x)), y = Math.min(...list.map(r => r.y));
  return { x, y, w: Math.max(...list.map(right)) - x, h: Math.max(...list.map(bottom)) - y };
};
const middle = r => [r.x + r.w / 2, r.y + r.h / 2];

export function readLayout(src, file = 'layout.yaml') {
  if (!src?.trim()) return {};
  const { doc, lineOf } = parseYaml(src, file);
  const layout = doc.toJS() ?? {}, problems = [], t = pick(languageOf(src));
  if (!isMap(doc.contents)) throw new InputError([`${file}:1 ${t('整个文件应该写成「名称: 内容」', 'the file should be written as "name: content"')}`]);
  for (const { key } of doc.contents.items) if (!SECTIONS.includes(key.value)) problems.push(`${file}:${lineOf(key)} ${t(`不认识「${key.value}」`, `unknown key "${key.value}"`)}${guess(String(key.value), SECTIONS, t)}`);
  for (const part of ['classes', 'rules', 'contexts']) for (const [name, at] of Object.entries(layout[part] ?? {}))
    for (const k of ['x', 'y']) if (!Number.isFinite(at?.[k])) problems.push(`${file}:${lineOf(doc.getIn([part, name], true))} ${t(`「${name}」缺少数字 ${k}`, `"${name}" needs a number for ${k}`)}`);
  if (problems.length) throw new InputError(problems);
  return layout;
}

const flow = (doc, value) => { const n = doc.createNode(value); n.flow = true; return n; };
export function layoutYaml(layout, language) {
  const doc = new Document();
  doc.contents = doc.createNode({});
  for (const [part, value] of Object.entries(layout)) {
    if (part === 'legend') { doc.set(part, flow(doc, value)); continue; }
    const node = doc.createNode({});
    for (const [name, at] of Object.entries(value)) {
      if (!at.lines) { node.set(name, flow(doc, at)); continue; }
      const item = doc.createNode({});
      for (const [k, v] of Object.entries(at)) item.set(k, flow(doc, v));
      node.set(name, item);
    }
    doc.set(part, node);
  }
  doc.commentBefore = pick(language)(' 位置文件：只管摆在哪，不管内容。删掉某一条，工具就会重新自动摆放它。', ' Positions only, no content. Delete an entry and it is placed automatically again.');
  return doc.toString({ lineWidth: 0, flowCollectionPadding: true });
}

// 把新摆的位置并进已有的 layout.yaml，原有内容和注释不动
export function mergeLayout(src, fresh, language) {
  const parts = Object.entries(fresh).filter(([, list]) => Object.keys(list).length);
  if (!src.trim()) return layoutYaml(Object.fromEntries(parts), language);
  const doc = parseDocument(src);
  for (const [part, list] of parts) for (const [name, at] of Object.entries(list)) {
    if (!isMap(doc.get(part))) doc.set(part, doc.createNode({}));
    doc.setIn([part, name], flow(doc, { ...doc.getIn([part, name])?.toJSON(), ...at }));
  }
  return doc.toString({ lineWidth: 0, flowCollectionPadding: true });
}

// ---------- 文字内容 ----------

const bare = label => label.replace(/^\//, '');
export function fieldText(f, options, room, tight, t = pick('zh')) {
  if (!f.type) return f.label;
  if (!options) return `${f.label} : ${f.type}`;
  const optional = f.type.match(/\s*\[[^\]]*\]$/)?.[0] ?? '';
  const write = list => `${f.label} : ${list}${optional}`;
  const tries = [...(tight ? [] : [write(options.join(' | '))]), write(options.join('|'))];
  return tries.find(s => widthOf(s, BOX.size) <= room) ?? write(t('见枚举释义', 'see values'));
}
export const enumOf = (f, enums) => enums.find(e => e.name === f.type?.replace(/\s*\[[^\]]*\]$/, ''));

export function ruleLines(rule, room) {
  const text = `{${rule}}`;
  return text.includes('\n') ? text.split('\n') : wrap(text, room, RULES.size);
}

// ---------- 场景 ----------

export function arrange(model, saved, glossary, { panel = true } = {}) {
  const at = part => saved[part] ?? {}, t = pick(model.language);
  const notices = [], fresh = { classes: {}, rules: {} }, shapes = [], texts = [];
  const text = (s, x, y, size, more = {}) => { const el = { tag: 'text', text: s, x, y, size, fill: INK, ...more }; texts.push(el); return el; };
  const enums = glossary.sections.flatMap(s => s.terms.filter(t => t.options.length).map(t => ({ name: t.name, section: s.name, options: t.options })));

  // 框的大小由内容决定
  const boxes = model.classes.map((c, i) => {
    const pin = at('classes')[c.name] ?? {}, head = c.kind ? BOX.head : BOX.plainHead, name = c.name + (c.abstract ? ' {abstract}' : '');
    const list = f => enumOf(f, enums)?.options.map(o => o.name);
    const tight = f => pin.tight?.includes(bare(f.label));
    const room = (pin.w ?? 340) - 2 * BOX.pad + 4;
    const lines = c.fields.map(f => fieldText(f, list(f), room, tight(f), t));
    const w = pin.w ?? Math.ceil(Math.max(160, widthOf(name, 13) + 32, widthOf(`«${c.kind}»`, 11) + 32, ...lines.map(s => widthOf(s, BOX.size) + 2 * BOX.pad + 4)) / 20) * 20;
    return {
      o: `b${i}`, name: c.name, title: name, kind: c.kind, stereo: c.kind && `«${c.kind}»`, abstract: c.abstract, tint: kindOf(c.kind).tint, isEnum: false,
      context: c.context, aggregate: c.aggregate, source: c, lines, head, w,
      h: head + (lines.length ? BOX.first + BOX.line * (lines.length - 1) + BOX.bottom : BOX.bottom), x: pin.x, y: pin.y,
      body: [], fields: [], values: [], notes: [], rels: [],
    };
  });
  const named = new Map(boxes.map(b => [b.name, b]));
  const notes = [];
  for (const b of boxes) {
    if (!b.source.rules.length) continue;
    const pin = at('rules')[b.name] ?? {};
    const w = pin.w ?? Math.max(b.w, Math.min(320, Math.ceil(Math.max(...b.source.rules.flatMap(r => r.split('\n')).map(r => widthOf(`{${r}}`, RULES.size))) / 20) * 20 + 20));
    const groups = b.source.rules.map(r => ruleLines(r, w - 2 * RULES.pad + 4)), count = groups.flat().length;
    const note = { o: `n${notes.length}`, box: b, groups, w, h: Math.max(pin.h ?? 0, RULES.first + RULES.line * (count - 1) + RULES.bottom), x: pin.x, y: pin.y, link: pin.link };
    notes.push(note);
    b.notes.push(note);
  }
  for (const part of ['classes', 'rules']) for (const name of Object.keys(at(part))) if (!named.has(name)) notices.push(t(`layout.yaml 里的「${name}」在模型里没有`, `"${name}" in layout.yaml is not in the model`) + guess(name, [...named.keys()], t));

  place(model, boxes, notes, at('contexts'), fresh);

  // 聚合边界、上下文：包住里面的东西；手工定过大小的，内容放得下就照用
  const aggregates = boxes.filter(b => boxes.some(m => m.aggregate === b.name)).map(root => {
    const members = boxes.filter(b => b === root || b.aggregate === root.name), need = hug(union([...members, ...members.flatMap(b => b.notes)]));
    const pin = at('aggregates')[root.name];
    return { name: root.name, members, path: pin?.path, ...(pin ? (inside(union(members), pin) ? pin : union([pin, need])) : need) };
  });
  const contexts = model.contexts.map((c, i) => {
    const mine = boxes.filter(b => b.context === c.name);
    const all = [...mine, ...mine.flatMap(b => b.notes), ...aggregates.filter(a => named.get(a.name).context === c.name)];
    const pin = at('contexts')[c.name], tab = pin?.tab ?? Math.ceil(widthOf(c.name, 13)) + 20;
    const body = all.length ? union(all) : { x: pin?.x ?? EDGE, y: (pin?.y ?? TOP) + TAB, w: 200, h: 80 };
    const need = { x: body.x - 16, y: body.y - TAB - 16, w: Math.max(body.w + 32, tab + 40), h: body.h + TAB + 32 };
    const box = !pin ? need : inside(body, { ...pin, y: pin.y + TAB, h: pin.h - TAB }) ? pin : union([pin, need]);
    const out = { o: `c${i}`, name: c.name, x: box.x, y: box.y, w: box.w, h: box.h, tab, boxes: mine };
    for (const b of mine) b.context = out;
    return out;
  });

  const { rels, ties } = relate(model, boxes, notes, [...contexts, ...aggregates], saved, notices);

  // ---------- 落到图形上 ----------

  const draw = (svg, more = {}) => shapes.push({ draw: svg, ...more });
  const line = (pts, o, extra = '') => draw(`<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${INK}"${extra}/>`, { o });
  const rect = (r, extra) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${extra}/>`;
  const put = (...a) => { const el = text(...a); shapes.push(el); return el; };
  const frame = (c, zone) => {
    const border = `fill="none" stroke="${INK}" stroke-width="1.2"`;
    draw(rect({ x: c.x, y: c.y, w: c.tab, h: TAB }, border), { o: c.o, zone });
    draw(rect({ x: c.x, y: c.y + TAB, w: c.w, h: c.h - TAB }, border), { o: c.o, zone });
    c.label = put(c.name, c.x + 10, c.y + 17, 13, { bold: true, o: c.o, zone });
  };
  const card = (b, zone) => {
    const cx = b.x + b.w / 2, more = { o: b.o, zone };
    draw(rect({ ...b, h: b.head }, `fill="${b.tint[0]}" fill-opacity="${b.tint[1]}"`), more);
    draw(rect(b, `fill="none" stroke="${INK}"`), more);
    draw(`<line x1="${b.x}" y1="${b.y + b.head}" x2="${right(b)}" y2="${b.y + b.head}" stroke="${INK}"/>`, more);
    if (b.stereo) put(b.stereo, cx, b.y + BOX.stereo, 11, { anchor: 'middle', ...more });
    b.nameEl = put(b.title, cx, b.y + (b.stereo ? BOX.name : BOX.plainName), 13, { anchor: 'middle', bold: true, italic: b.abstract, ...more });
    b.body = b.lines.map((s, i) => put(s, b.x + BOX.pad, b.y + b.head + BOX.first + i * BOX.line, BOX.size, more));
  };

  // 线和字可能走到最外圈的框外面，纸要跟着放大
  const reach = rels.flatMap(r => [...r.lines.flat().map(([x, y]) => ({ x, y, w: 0, h: 0 })), ...r.spots.map(areaOf)]);
  const content = [...contexts, ...boxes, ...notes, ...reach];
  const edge = Math.max(...content.map(right)), legend = drawLegend();
  const wide = Math.max(edge, right(legend ?? { x: 0, w: 0 })), tall = Math.max(...content.map(bottom), legend ? bottom(legend) : 0);
  const zone = panel ? arrangeEnums(enums, wide + 30, TOP, boxes.length, t) : null;
  const left = Math.min(0, Math.floor(Math.min(...content.map(r => r.x))) - 12);
  const rest = [left, 0, wide + EDGE - left, tall + EDGE], view = zone ? [left, 0, right(zone.context) + EDGE - left, Math.max(rest[3], bottom(zone.context) + EDGE)] : rest, side = left + view[2] - EDGE;
  if (zone) zone.context.h = Math.max(zone.context.h, tall - zone.context.y);

  shapes.unshift({ draw: `<rect${left ? ` x="${left}"` : ''} width="${view[2]}" height="${view[3]}" fill="#fff"/>`, pull: true, paper: true });
  put(model.title, EDGE, 38, 24, { bold: true });
  if (model.subtitle) put(model.subtitle, side, 38, 13, { anchor: 'end', fill: SOFT, pull: true });
  draw(`<line x1="${EDGE}" y1="52" x2="${side}" y2="52" stroke="#bbb"/>`, { pull: true });

  for (const a of aggregates) {
    const border = `fill="none" stroke="${SOFT}" stroke-dasharray="6 4"`;
    draw(a.path ? `<path d="${a.path}" ${border}/>` : rect(a, `rx="4" ${border}`));
    put(aggregateLabel(a.name, t), a.x + 8, a.y + 15, 11, { fill: SOFT });
  }
  for (const c of contexts) frame(c);
  for (const x of ties) { line(x.line, x.o, ' stroke-dasharray="5 4"'); if (x.spot) put('{xor}', ...x.spot.at, 11, { anchor: x.spot.anchor, o: x.o }); }
  for (const r of rels) {
    for (const pts of r.drawn) line(pts, r.o, r.kind === '依赖' ? ' stroke-dasharray="5 4"' : r.many && !r.kept ? ' stroke-linecap="square"' : '');
    if (r.mark) draw(r.mark, { o: r.o });
    if (r.qual) {
      draw(rect(r.qual, `fill="none" stroke="${INK}"`), { o: r.o });
      put(`: ${r.qual.key}`, r.qual.x + r.qual.w / 2, r.qual.y + QUAL.text, 11, { anchor: 'middle', o: r.o });
    }
    for (const s of r.spots) put(s.text, ...s.at, 11, { anchor: s.anchor, o: r.o });
  }
  for (const n of notes) {
    if (n.wire) draw(`<polyline points="${n.wire.map(p => p.join(',')).join(' ')}" fill="none" stroke="${SOFT}" stroke-dasharray="2 3"/>`, { o: n.o });
    const R = right(n), f = RULES.fold;
    draw(`<path d="M${n.x},${n.y}H${R - f}L${R},${n.y + f}V${bottom(n)}H${n.x}Z" fill="${NOTE}" fill-opacity=".12" stroke="${NOTE}"/>`, { o: n.o });
    draw(`<path d="M${R - f},${n.y}V${n.y + f}H${R}" fill="none" stroke="${NOTE}"/>`, { o: n.o });
    let row = 0;
    n.groups = n.groups.map(g => g.map(s => put(s, n.x + RULES.pad, n.y + RULES.first + RULES.line * row++, RULES.size, { o: n.o })));
  }
  for (const b of boxes) card(b);
  if (zone) {
    frame(zone.context, true);
    for (const h of zone.headings) put(h.text, h.x, h.y, 13, { fill: SOFT, zone: true });
    for (const b of zone.boxes) {
      card(b, true);
      let i = 0;
      for (const v of b.values) v.els = v.lines.map(() => b.body[i++]);
    }
  }

  const all = zone ? [...boxes, ...zone.boxes] : boxes;
  const stereoNames = Object.fromEntries(all.filter(b => b.stereo).map(b => [b.stereo, t(kindOf(b.kind).name, undefined)])); // 英文界面直接显示构造型
  return {
    boxes: all, contexts: zone ? [...contexts, zone.context] : contexts, notes, rels, ties, texts, shapes, view, rest: zone && rest,
    language: model.language, stereoNames, notices, fresh, crowding: crowding(boxes, notes, contexts, aggregates, rels, t),
  };

  // 图例只列图上用到的东西
  function drawLegend() {
    if (saved.legend === false) return null;
    const used = new Set(boxes.map(b => Object.keys(KINDS).find(k => b.kind === k || b.kind.startsWith(`${k} `)))), kinds = new Set(rels.map(r => r.kind));
    if (enums.length) used.add('enumeration');
    const swatch = k => p => rect({ x: p.x, y: p.y, w: 56, h: 18 }, `fill="${KINDS[k].tint[0]}" fill-opacity="${KINDS[k].tint[1]}" stroke="${INK}"`);
    const stroke = `fill="none" stroke="${INK}"`, dash = (x1, x2, y) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${INK}"/>`;
    const diamond = (p, fill) => `<polygon points="${p.x},${p.y + 8} ${p.x + 8},${p.y + 3} ${p.x + 16},${p.y + 8} ${p.x + 8},${p.y + 13}" fill="${fill}" stroke="${INK}"/>${dash(p.x + 16, p.x + 56, p.y + 8)}`;
    const small = (s, x, y, anchor) => [s, x, y, 9, { anchor }];
    const rows = [
      [true, t('限界上下文', 'Bounded context'), p => rect({ x: p.x, y: p.y - 2, w: 26, h: 8 }, stroke) + rect({ x: p.x, y: p.y + 6, w: 56, h: 12 }, stroke)],
      [aggregates.length, t('聚合边界（单类聚合省略）', 'Aggregate (not drawn for a single class)'), p => rect({ x: p.x, y: p.y, w: 56, h: 18 }, `rx="3" fill="none" stroke="${SOFT}" stroke-dasharray="6 4"`)],
      ...Object.keys(KINDS).filter(k => k !== 'external').map(k => [used.has(k), `«${k}» ${t(KINDS[k].name, KINDS[k].note)}`, swatch(k)]),
      [kinds.has('关联'), t('关联：跨聚合，按 ID 引用', 'Association: across aggregates, by ID'), p => dash(p.x, p.x + 56, p.y + 8), p => [small('1', p.x, p.y + 5), small('0..*', p.x + 56, p.y + 5, 'end')]],
      [kinds.has('组合'), t('组合：部分随整体生灭', 'Composition: part dies with the whole'), p => diamond(p, INK)],
      [kinds.has('聚合'), t('聚合：部分可独立存在', 'Aggregation: part can exist alone'), p => diamond(p, 'none')],
      [kinds.has('泛化'), t('泛化', 'Generalization'), p => `<polygon points="${p.x},${p.y + 8} ${p.x + 14},${p.y + 1} ${p.x + 14},${p.y + 15}" ${stroke}/>${dash(p.x + 14, p.x + 56, p.y + 8)}`],
      [rels.some(r => r.qual), t('限定：键 → 至多一个', 'Qualifier: key → at most one'), p => rect({ x: p.x, y: p.y, w: 26, h: 16 }, stroke) + dash(p.x + 26, p.x + 56, p.y + 8), p => [small(t(':键', ':key'), p.x + 13, p.y + 12, 'middle')]],
      [notes.length, t('约束；/x 为派生属性', 'Rules; /x is a derived field'), p => `<path d="M${p.x},${p.y}H${p.x + 48}L${p.x + 56},${p.y + 8}V${p.y + 18}H${p.x}Z" fill="${NOTE}" fill-opacity=".12" stroke="${NOTE}"/>`, p => [['{…}', p.x + 4, p.y + 13, 9, {}]]],
    ].filter(r => r[0]);
    const pin = saved.legend ?? {}, r = { x: pin.x ?? Math.max(...content.map(right)) + 30, y: pin.y ?? TOP, w: pin.w, h: 36 + 28 * rows.length };
    if (!pin.w) r.w = Math.ceil(Math.max(...rows.map(([, name]) => widthOf(name, 12))) / 10) * 10 + 110;
    draw(rect(r, 'fill="none" stroke="#bbb"'), { o: 'legend' });
    put(t('图例', 'Legend'), r.x + 12, r.y + 22, 13, { bold: true, o: 'legend' });
    rows.forEach(([, name, symbol, labels], i) => {
      const p = { x: r.x + 16, y: r.y + 36 + 28 * i };
      draw(symbol(p), { o: 'legend' });
      for (const [s, x, y, size, more] of labels?.(p) ?? []) put(s, x, y, size, { o: 'legend', ...more });
      put(name, r.x + 86, p.y + 12, 12, { o: 'legend' });
    });
    return r;
  }
}

// ---------- 自动摆放 ----------

const HUG = { x: 16, y: 28, w: 32, h: 40 }; // 聚合边界比里面的内容大出多少
const aggregateLabel = (name, t) => t(`聚合：${name}`, `Aggregate: ${name}`);
const hug = r => ({ x: r.x - HUG.x, y: r.y - HUG.y, w: r.w + HUG.w, h: r.h + HUG.h });
const add = (list, n, gap) => list.slice(0, n).reduce((s, v) => s + v + gap, 0);

// 大小相近的排成格子，列对齐
function grid(items, gapX, gapY) {
  const n = items.length, columns = n < 4 ? n : Math.ceil(Math.sqrt(n)), widths = Array(columns).fill(0), heights = [];
  items.forEach((c, i) => { const row = Math.floor(i / columns); widths[i % columns] = Math.max(widths[i % columns], c.w); heights[row] = Math.max(heights[row] ?? 0, c.h); });
  return { w: add(widths, columns, gapX) - gapX, h: add(heights, heights.length, gapY) - gapY, spots: items.map((_, i) => [add(widths, i % columns, gapX), add(heights, Math.floor(i / columns), gapY)]) };
}
// 大小差很多的一行行码下去，整体接近横幅
function shelf(items, gapX, gapY) {
  const area = items.reduce((s, b) => s + (b.w + gapX) * (b.h + gapY), 0), limit = Math.max(...items.map(b => b.w), Math.sqrt(area * 1.7));
  let x = 0, y = 0, tall = 0, wide = 0;
  const spots = items.map(b => {
    if (x && x + b.w > limit) { x = 0; y += tall + gapY; tall = 0; }
    const spot = [x, y];
    x += b.w + gapX;
    tall = Math.max(tall, b.h);
    wide = Math.max(wide, x - gapX);
    return spot;
  });
  return { w: wide, h: y + tall, spots };
}

function place(model, boxes, notes, frames, fresh) {
  const isPlaced = r => r.x !== undefined;
  const pinned = boxes.some(isPlaced);
  const linked = b => model.relations.filter(r => r.ends.some(e => e.name === b.name)).flatMap(r => r.ends.map(e => e.name)).filter(n => n !== b.name);
  const settle = (r, x, y, part) => { r.x = Math.round(x); r.y = Math.round(y); fresh[part][r.box?.name ?? r.name] = { x: r.x, y: r.y, ...(part === 'rules' && { w: r.w }) }; };
  // 便签默认贴在类下面
  const cell = b => { const n = b.notes.find(n => !isPlaced(n)); return { b, n, w: Math.max(b.w, n?.w ?? 0), h: b.h + (n ? 24 + n.h : 0) }; };
  const drop = (c, x, y) => { settle(c.b, x, y, 'classes'); if (c.n) settle(c.n, x, y + c.b.h + 24, 'rules'); };
  const rootOf = b => b.aggregate ?? (boxes.some(m => m.aggregate === b.name) ? b.name : undefined);

  const busy = () => [...boxes, ...notes].filter(isPlaced);
  // 已经摆好的聚合框、上下文框现在占多大
  const clusters = list => [...Map.groupBy(list.filter(b => isPlaced(b) && rootOf(b)), rootOf)].map(([root, l]) => ({ root, ...hug(union([...l, ...l.flatMap(b => b.notes.filter(isPlaced))])) }));
  const extent = name => {
    const list = boxes.filter(b => b.context === name && isPlaced(b));
    if (frames[name] || !list.length) return frames[name];
    const r = union([...list, ...list.flatMap(b => b.notes.filter(isPlaced)), ...clusters(list)]);
    return { x: r.x - 16, y: r.y - TAB - 16, w: r.w + 32, h: r.h + TAB + 32 };
  };
  const blocks = [];
  for (const { name } of model.contexts) {
    const mine = boxes.filter(b => b.context === name), todo = mine.filter(b => !isPlaced(b));
    if (!todo.length) continue;
    const frame = frames[name];
    if (frame || todo.length < mine.length) { // 上下文里已经有位置的类：新类就近找空位，不进别人的聚合框
      for (const b of todo) {
        const area = extent(name), neighbours = model.contexts.filter(c => c.name !== name).map(c => extent(c.name)).filter(Boolean);
        const c = cell(b), pals = linked(b).map(n => boxes.find(x => x.name === n)).filter(isPlaced).map(middle);
        const goal = pals.length ? [pals.reduce((s, p) => s + p[0], 0) / pals.length, pals.reduce((s, p) => s + p[1], 0) / pals.length] : [area.x, area.y];
        const others = clusters(boxes).filter(a => a.root !== rootOf(b));
        let best;
        for (let y = area.y + TAB + 20; y < bottom(area) + 1200; y += 20) for (let x = area.x + 20; x + c.w <= right(area) + c.w + 80; x += 20) {
          const r = { x, y, w: c.w, h: c.h };
          if (busy().some(o => overlaps(r, o, 24)) || others.some(o => overlaps(r, o, 12))) continue;
          const spill = Math.max(0, bottom(r) - bottom(area) + 12) + Math.max(0, right(r) - right(area) + 12); // 撑大上下文不如待在里面
          const grown = spill ? union([area, { x: x - 16, y, w: c.w + 32, h: c.h + 16 }]) : area;
          const far = Math.hypot(x + c.w / 2 - goal[0], y + c.h / 2 - goal[1]) + (spill && 400 + spill * 3) + (neighbours.some(o => overlaps(grown, o, 12)) ? 1e5 : 0);
          if (!best || far < best.far) best = { x, y, far };
        }
        drop(c, best.x, best.y);
      }
      continue;
    }
    // 整个上下文都是新的：同一个聚合排成一块，再把各块码进上下文
    const groups = [...Map.groupBy(order(todo, linked), b => rootOf(b) ?? b).entries()].map(([root, list]) => {
      const cells = list.map(cell), inner = grid(cells, 100, 70), pad = typeof root === 'string' ? HUG : { x: 0, y: 0, w: 0, h: 0 };
      return { cells, w: inner.w + pad.w, h: inner.h + pad.h, spots: inner.spots.map(([x, y]) => [x + pad.x, y + pad.y]) };
    });
    const inner = shelf(groups, 100, 70);
    blocks.push({
      w: inner.w + 32, h: inner.h + TAB + 32,
      cells: groups.flatMap((g, i) => g.cells.map((c, k) => [c, inner.spots[i][0] + g.spots[k][0] + 16, inner.spots[i][1] + g.spots[k][1] + TAB + 16])),
    });
  }
  if (blocks.length) {
    const top = pinned ? Math.max(...[...busy(), ...Object.values(frames)].map(r => r.y + (r.h ?? 0))) + 60 : TOP;
    const { spots } = shelf(blocks, GAP, GAP);
    blocks.forEach((b, i) => { for (const [c, x, y] of b.cells) drop(c, EDGE + spots[i][0] + x, top + spots[i][1] + y); });
  }
  for (const n of notes) if (!isPlaced(n)) settle(n, n.box.x, bottom(n.box) + 24, 'rules');
}

// shortcut: 按格子排，不求线最短；类多到二三十个、初稿要大改时，再换成按关系优化的排法
// 有关系的类排在一起：从关系最多的开始，沿关系往外走
function order(list, linked) {
  const left = [...list].sort((a, b) => linked(b).length - linked(a).length), out = [];
  while (left.length) {
    const queue = [left.shift()];
    for (const b of queue) {
      out.push(b);
      for (const n of linked(b)) { const i = left.findIndex(x => x.name === n); if (i >= 0) queue.push(...left.splice(i, 1)); }
    }
  }
  return out;
}

// ---------- 关系 ----------

const facing = (p, b) => near(p[0], b.x) ? [-1, 0] : near(p[0], right(b)) ? [1, 0] : near(p[1], b.y) ? [0, -1] : near(p[1], bottom(b)) ? [0, 1] : null;

// 保存过的线：端点跟着框的边走；框挪得太远接不上了，就交给自动走线
function reattach(pts, end, box, qual) {
  const p = pts[end ? pts.length - 1 : 0], q = pts[end ? pts.length - 2 : 1];
  const flat = near(p[1], q[1]), away = Math.sign(flat ? q[0] - p[0] : q[1] - p[1]);
  const target = qual ?? box, room = 6;
  if (flat ? p[1] < target.y + room || p[1] > bottom(target) - room : p[0] < target.x + room || p[0] > right(target) - room) return null;
  const snapped = flat ? [away > 0 ? right(target) : target.x, p[1]] : [p[0], away > 0 ? bottom(target) : target.y];
  const left = flat ? (q[0] - snapped[0]) * away : (q[1] - snapped[1]) * away;
  if (left < 18) return null;
  const out = pts.map(x => [...x]);
  out[end ? pts.length - 1 : 0] = snapped;
  return out;
}

function relate(model, boxes, notes, frames, saved, notices) {
  const t = pick(model.language);
  const borders = frames.flatMap(f => { const c = [[f.x, f.y], [right(f), f.y], [right(f), bottom(f)], [f.x, bottom(f)], [f.x, f.y]]; return segments(f.tab ? [...c, [f.x, f.y + TAB], [right(f), f.y + TAB]] : c); });
  const find = name => boxes.find(b => b.name === name), router = new Router([...boxes, ...notes], borders, frames.map(f => f.tab ? { x: f.x, y: f.y, w: f.tab, h: TAB } : { x: f.x + 6, y: f.y + 3, w: widthOf(aggregateLabel(f.name, t), 11) + 4, h: 16 }));
  const pins = saved.relations ?? {};
  for (const key of Object.keys(pins)) if (!model.relations.some(r => r.key === key)) notices.push(t(`layout.yaml 里的关系「${key}」在模型里没有`, `relation "${key}" in layout.yaml is not in the model`));

  const rels = model.relations.map((m, i) => ({
    o: `r${i}`, key: m.key, kind: m.kind, label: m.label, group: m.group, many: m.ends.length > 2, pin: pins[m.key] ?? {},
    ends: m.ends.map(e => ({ ...e, box: find(e.name) })), lines: null,
  }));
  for (const r of rels) for (const b of new Set(r.ends.map(e => e.box))) b.rels.push(r);

  // 先放保存过的线，再放便签引线，最后让其余的线绕开它们
  for (const r of rels) {
    if (!r.pin.lines) continue;
    const [a, b] = r.ends;
    const slot = r.pin.qualifier && a.qual ? pinQualifier(r.pin, a) : undefined;
    if (r.many) { // 多个子类共用主干的线整体照用，任何一端脱开就重走
      const tips = r.pin.lines.flatMap(l => [l[0], l.at(-1)]);
      if (r.ends.every(e => tips.some(p => facing(p, e.box) && p[0] >= e.box.x - 1 && p[0] <= right(e.box) + 1 && p[1] >= e.box.y - 1 && p[1] <= bottom(e.box) + 1))) r.lines = r.pin.lines;
    } else {
      const start = reattach(r.pin.lines[0], 0, a.box, slot);
      const whole = start && reattach(start, 1, b.box);
      if (whole) { r.lines = [whole]; if (slot) r.qual = slot; }
    }
    const now = r.lines?.flat();
    r.kept = now && r.pin.lines.flat().every((p, i) => near(p[0], now[i][0]) && near(p[1], now[i][1])); // 线没动，记下的文字位置才有效
    if (!r.lines) notices.push(t(`「${r.key}」的框挪动了，原来的走线接不上，已自动重走`, `boxes of "${r.key}" moved, so its saved line no longer fits and was rerouted`));
    else { router.add(r.o, r.lines); if (r.qual) router.addQualifier(r.qual); }
  }
  for (const n of notes) {
    n.wire = linkNote(n);
    if (n.wire) router.add(n.o, [n.wire]);
  }
  const distance = r => { const [a, b] = r.ends.map(e => middle(e.box)); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  for (const r of rels.filter(r => !r.lines).sort((a, b) => distance(a) - distance(b))) autoRoute(r, router, notices, t);

  for (const r of rels) {
    const first = r.ends[0], tip = r.lines[0][0], size = MARK[r.kind];
    first.p = tip;
    for (const e of r.ends.slice(1)) e.p = r.many ? r.lines.flatMap(l => [l[0], l.at(-1)]).find(p => p !== tip && facing(p, e.box) && within(p, e.box)) ?? middle(e.box) : r.lines[0].at(-1);
    if (first.box === r.ends[1].box) r.ends[1].p = r.lines[0].at(-1);
    const next = r.lines[0][1], d = [Math.sign(next[0] - tip[0]), Math.sign(next[1] - tip[1])];
    r.dir = d;
    r.drawn = size ? [[[tip[0] + d[0] * size, tip[1] + d[1] * size], ...r.lines[0].slice(1)], ...r.lines.slice(1)] : r.lines;
    if (r.kind === '依赖') r.drawn = r.drawn.map(l => l === r.lines[0] ? [...l].reverse() : l); // 虚线从来源画向目标
    r.mark = marker(r.kind, tip, d);
  }
  const quals = rels.map(r => r.qual).filter(Boolean), done = [];
  const tips = rels.filter(r => r.mark).map(({ ends: [{ p }], dir: d }) => ({ x: Math.min(p[0], p[0] + d[0] * 16) - (d[0] ? 0 : 6), y: Math.min(p[1], p[1] + d[1] * 16) - (d[1] ? 0 : 6), w: d[0] ? 16 : 12, h: d[1] ? 16 : 12 }));
  for (const r of rels) {
    const strokes = [...borders, ...rels.filter(x => x !== r).flatMap(x => x.lines.flatMap(segments))];
    r.spots = spotsOf(r, [...boxes, ...notes, ...quals, ...tips], strokes, done);
    done.push(...r.spots);
  }

  const ties = [];
  for (const [group, pair] of Map.groupBy(rels.filter(r => r.group), r => r.group)) {
    const pin = saved.choices?.[group], line = pin?.line && pair.every(r => r.kept) ? pin.line : tieLine(...pair, [...boxes, ...notes]);
    if (!line) { notices.push(t(`「二选一: ${group}」的两条线没有并排的部分，图上没画 {xor}`, `the two lines of "xor: ${group}" never run side by side, so {xor} is not drawn`)); continue; }
    const [a, b] = line;
    ties.push({ o: `x${ties.length}`, label: '{xor}', rels: pair, line, spot: { at: near(a[1], b[1]) ? [(a[0] + b[0]) / 2, a[1] - 8] : [a[0] + 8, (a[1] + b[1]) / 2], anchor: near(a[1], b[1]) ? 'middle' : undefined } });
  }
  return { rels, ties };
}
const within = (p, b) => p[0] >= b.x - 1 && p[0] <= right(b) + 1 && p[1] >= b.y - 1 && p[1] <= bottom(b) + 1;
const qualWidth = key => Math.ceil((widthOf(`: ${key}`, 11) + 24) / 8) * 8;

function pinQualifier(pin, end) {
  const [x, y, w] = pin.qualifier, box = end.box, q = { key: end.qual, x, y, w: w ?? qualWidth(end.qual), h: QUAL.h };
  // 小框贴着类的哪条边，就跟着那条边走
  if (x >= box.x - 1 && x + q.w <= right(box) + 1) q.y = y + QUAL.h / 2 < box.y + box.h / 2 ? box.y - QUAL.h : bottom(box);
  else if (y >= box.y - 1 && y + q.h <= bottom(box) + 1) q.x = x + q.w / 2 < box.x + box.w / 2 ? box.x - q.w : right(box);
  else return undefined;
  return q;
}

function autoRoute(r, router, notices, t) {
  const [a, ...rest] = r.ends;
  if (rest.length === 1 && rest[0].box === a.box) { // 自己连自己：从底边绕一圈
    const b = a.box, cx = b.x + b.w / 2, y = bottom(b);
    r.lines = [[[cx - 40, y], [cx - 40, y + 22], [cx + 40, y + 22], [cx + 40, y]]];
    return router.add(r.o, r.lines);
  }
  const size = a.qual && { w: qualWidth(a.qual), h: QUAL.h };
  const lines = [];
  let trunk;
  for (const e of rest) {
    let found = router.connect(a.box, e.box, { owner: r.o, qual: size, trunk });
    if (!found) {
      const p = middle(a.box), q = middle(e.box);
      lines.push([p, [q[0], p[1]], q]);
      notices.push(t(`「${r.key}」没找到能走的路，先直连了，挪开挡路的框就好`, `no free path for "${r.key}", drawn as a direct line; move the boxes in its way`));
      continue;
    }
    if (size && !r.qual) {
      const { p, d } = found.port;
      r.qual = { key: a.qual, ...size, x: d[0] ? (d[0] > 0 ? p[0] : p[0] - size.w) : p[0] - size.w / 2, y: d[1] ? (d[1] > 0 ? p[1] : p[1] - size.h) : p[1] - size.h / 2 };
      router.addQualifier(r.qual);
      if (found.port.stub) found = router.connect(a.box, e.box, { owner: r.o, trunk: { ...found.port, cost: 0 } }) ?? found; // 位置定了再走一遍，别穿过自己的限定框
    }
    lines.push(found.line);
    router.add(r.o, [found.line]);
    if (rest.length > 1 && !trunk) {
      const { p, d } = found.port;
      trunk = { p, d, start: p, stub: [p[0] + d[0] * 26, p[1] + d[1] * 26], cost: 0 };
    }
  }
  // 合并后让主干那一段排第一、从父类一端开始，线头图形才画得对
  if (lines.length > 1) {
    const tip = lines[0][0], merged = merge(lines), i = merged.findIndex(l => l.some(p => near(p[0], tip[0]) && near(p[1], tip[1])));
    const [first] = merged.splice(i, 1);
    r.lines = [near(first[0][0], tip[0]) && near(first[0][1], tip[1]) ? first : [...first].reverse(), ...merged];
  } else r.lines = lines;
}

function marker(kind, [x, y], [dx, dy]) {
  const at = (along, side) => `${x + dx * along - dy * side},${y + dy * along + dx * side}`;
  if (kind === '泛化') return `<polygon points="${at(0, 0)} ${at(14, 8)} ${at(14, -8)}" fill="none" stroke="${INK}"/>`;
  if (kind === '依赖') return `<polyline points="${at(10, 5)} ${at(0, 0)} ${at(10, -5)}" fill="none" stroke="${INK}"/>`;
  if (kind === '组合' || kind === '聚合') return `<polygon points="${at(0, 0)} ${at(8, 5)} ${at(16, 0)} ${at(8, -5)}" fill="${kind === '组合' ? INK : 'none'}" stroke="${INK}"/>`;
  return '';
}

// 基数和关系名放哪：先按固定规则，压到框上就换到另一侧
const areaOf = s => { const w = widthOf(s.text, 11); return { x: s.at[0] - (s.anchor === 'end' ? w : s.anchor === 'middle' ? w / 2 : 0), y: s.at[1] - 10, w, h: 13 }; };
function spotsOf(r, solid, strokes, others) {
  const out = [], area = areaOf;
  const clear = s => !solid.some(o => overlaps(area(s), o)) && ![...others, ...out].some(o => overlaps(area(s), area(o)));
  const choose = list => list.find(s => clear(s) && !strokes.some(seg => hits(seg, area(s)))) ?? list.find(clear) ?? list[0];
  const pin = (r.kept && r.pin.labels) || {};
  const fixed = (key, text) => pin[key] && { text, at: pin[key].slice(0, 2), anchor: pin[key][2] };
  r.ends.forEach((e, i) => {
    if (!e.mult || (r.kind === '组合' && !i && e.mult === '1')) return; // 组合的整体一端总是 1，不用画
    const text = e.role ? `${e.mult} ${e.role}` : e.mult, [x, y] = e.p;
    const line = r.lines.find(l => l[0] === e.p || l.at(-1) === e.p) ?? r.lines[0], next = line[0] === e.p ? line[1] : line.at(-2);
    const d = [Math.sign(next[0] - x), Math.sign(next[1] - y)], skip = i ? 0 : MARK[r.kind];
    const list = d[0] ? [y - 6, y + 14].map(ty => ({ text, at: [x + d[0] * (6 + skip), ty], anchor: d[0] > 0 ? undefined : 'end' }))
      : [[6, undefined], [-6, 'end']].map(([dx, anchor]) => ({ text, at: [x + dx, d[1] > 0 ? y + 16 + skip : y - 8 - skip], anchor }));
    out.push(fixed(i, text) ?? choose(list));
  });
  if (r.label) {
    const long = r.lines.flatMap(segments).sort((a, b) => size(b) - size(a));
    out.push(fixed('name', r.label) ?? choose(long.flatMap(([a, b]) => [0.5, 0.3, 0.7].flatMap(t => {
      const x = Math.round(a[0] + (b[0] - a[0]) * t), y = Math.round(a[1] + (b[1] - a[1]) * t);
      return near(a[1], b[1]) ? [16, -8].map(dy => ({ text: r.label, at: [x, y + dy], anchor: 'middle' }))
        : [[8, undefined], [-8, 'end']].map(([dx, anchor]) => ({ text: r.label, at: [x + dx, y + 4], anchor }));
    }))));
  }
  return out;
}
const size = ([a, b]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

// 在两条关系并排的地方连一道，避开中间的框
function tieLine(r1, r2, solid) {
  let best;
  for (const [a, b] of r1.lines.flatMap(segments)) for (const [c, d] of r2.lines.flatMap(segments)) for (const i of [0, 1]) {
    if (!near(a[i], b[i]) || !near(c[i], d[i]) || near(a[i], c[i])) continue;
    const j = 1 - i, lo = Math.max(Math.min(a[j], b[j]), Math.min(c[j], d[j])), hi = Math.min(Math.max(a[j], b[j]), Math.max(c[j], d[j]));
    if (hi - lo <= 24) continue;
    for (const t of [0.5, 0.25, 0.75]) {
      const at = Math.round(lo + (hi - lo) * t), line = [a, c].map(p => i ? [at, p[1]] : [p[0], at]), long = size(line);
      if (!solid.some(o => hits(line, o, 12)) && (!best || long < best.long)) best = { long, line };
    }
  }
  return best?.line;
}

function linkNote(n) {
  const b = n.box;
  const [x1, x2] = [Math.max(n.x, b.x), Math.min(right(n), right(b))], [y1, y2] = [Math.max(n.y, b.y), Math.min(bottom(n), bottom(b))];
  const mid = (lo, hi) => n.link >= lo && n.link <= hi ? n.link : Math.round((lo + hi) / 2);
  if (x2 - x1 > 4) { const x = mid(x1, x2); return n.y >= bottom(b) ? [[x, bottom(b)], [x, n.y]] : [[x, bottom(n)], [x, b.y]]; }
  if (y2 - y1 > 4) { const y = mid(y1, y2); return n.x >= right(b) ? [[right(b), y], [n.x, y]] : [[right(n), y], [b.x, y]]; }
  const x = n.x > right(b) ? right(b) : b.x, y = n.y + Math.min(20, n.h / 2); // 斜对着：拐一个弯
  return [[x, b.y + b.h / 2], [n.x + n.w / 2, b.y + b.h / 2], [n.x + n.w / 2, y < b.y ? bottom(n) : n.y]];
}

// ---------- 枚举区 ----------

function arrangeEnums(enums, x, y, offset, t) {
  if (!enums.length) return null;
  const w = 360, groups = [...Map.groupBy(enums, e => e.section)].map(([name, list]) => ({
    name, list: list.map(e => {
      const values = e.options.map(o => ({ ...o, lines: wrap(`${o.name}${t('：', ': ')}${o.def}`, w - 2 * BOX.pad + 4, BOX.size) }));
      return { e, values, h: BOX.head + BOX.first + BOX.line * (values.flatMap(v => v.lines).length - 1) + BOX.bottom };
    }),
  }));
  const tall = g => 32 + g.list.reduce((s, b) => s + b.h + 10, 0), total = groups.reduce((s, g) => s + tall(g), 0);
  const columns = [[], []];
  let sum = 0;
  for (const g of groups) { columns[sum && sum + tall(g) / 2 > total / 2 ? 1 : 0].push(g); sum += tall(g); }
  const boxes = [], headings = [], used = columns.filter(c => c.length);
  const name = t('枚举释义', 'Enum values'), context = { o: 'cz', name, x, y, tab: Math.ceil(widthOf(name, 13)) + 20, boxes };
  let low = y;
  used.forEach((column, i) => {
    let cy = y + TAB + 38;
    const cx = x + 20 + i * 390;
    column.forEach((g, k) => {
      if (k) cy += 22;
      headings.push({ text: g.name, x: cx, y: cy - 8 });
      for (const b of g.list) {
        const box = { o: `b${offset + boxes.length}`, name: b.e.name, title: b.e.name, kind: 'enumeration', stereo: '«enumeration»', tint: KINDS.enumeration.tint, isEnum: true, context, x: cx, y: cy, w, h: b.h, head: BOX.head, lines: b.values.flatMap(v => v.lines), body: [], fields: [], notes: [], rels: [] };
        box.values = b.values.map(v => ({ ...v, enum: box }));
        boxes.push(box);
        cy += b.h + 10;
      }
    });
    low = Math.max(low, cy);
  });
  return { context: Object.assign(context, { w: 20 + used.length * 390 - 10, h: low + 10 - y }), boxes, headings };
}

// ---------- 排版检查 ----------

function crowding(boxes, notes, contexts, aggregates, rels, t) {
  const out = [], title = r => r.box ? t(`「${r.box.name}」的约束`, `the rules of "${r.box.name}"`) : t(`「${r.name}」`, `"${r.name}"`), solid = [...boxes, ...notes];
  solid.forEach((a, i) => { for (const b of solid.slice(i + 1)) if (overlaps(a, b)) out.push(t(`${title(a)}和${title(b)}重叠了`, `${title(a)} overlaps ${title(b)}`)); });
  contexts.forEach((a, i) => { for (const b of contexts.slice(i + 1)) if (overlaps(a, b)) out.push(t(`上下文${title(a)}和${title(b)}重叠了`, `context ${title(a)} overlaps ${title(b)}`)); });
  for (const a of aggregates) if (!a.path) for (const s of solid) if (!a.members.includes(s.box ?? s) && overlaps(s, a)) out.push(t(`${title(s)}落进了「聚合：${a.name}」的框，但不是它的成员`, `${title(s)} lies inside the aggregate "${a.name}" but is not a member`));
  for (const r of rels) {
    const own = new Set(r.ends.map(e => e.box));
    for (const s of solid) if (!own.has(s) && r.lines.some(l => segments(l).some(seg => hits(seg, s, -1)))) out.push(t(`关系「${r.key}」的线穿过了${title(s)}`, `the line of "${r.key}" crosses ${title(s)}`));
  }
  return out;
}
