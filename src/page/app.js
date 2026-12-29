const $ = s => document.querySelector(s);
const models = JSON.parse($('#data').textContent);
const paper = $('#paper'), detail = $('#detail'), search = $('#search'), tip = $('#tip');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const t = (zh, en) => model.language === 'zh' ? zh : en; // 跟着当前模型的语言走
const kindName = c => ({
  box: t('类', 'class'), enum: t('枚举', 'enum'), field: t('字段', 'field'), value: t('枚举值', 'enum value'), term: t('词条', 'term'),
  rel: t('关系', 'relation'), context: t('限界上下文', 'bounded context'), multi: t('多个含义', 'several meanings'),
})[c.kind];
const commas = items => items.flatMap((x, i) => [i ? t('、', ', ') : '', x]);

let model, svg, view, current, fitted = true, fromDiagram = false, enumsOff = true; // 枚举区默认收起，点字段就能看到释义

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false && k !== ''));
  return el;
}
const get = key => model.concepts[key];
const urlOf = key => `#${encodeURIComponent(model.id)}${key ? `/${encodeURIComponent(key)}` : ''}`;
const link = (key, text = get(key).name, cls) => h('a', { href: urlOf(key), 'data-ref': key, class: cls }, text);
const rich = segs => (segs ?? []).map(([text, ref]) => ref ? link(ref, text) : text);
const plain = segs => (segs ?? []).map(s => s[0]).join('');
const sep = text => h('span', { class: 'sep' }, text);
const tagClass = key => `tag t${get(get(key).enum).values.indexOf(key) % 7}`;
const typeOf = segs => (segs ?? []).map(([text, ref]) => !ref ? (/^\s*\|\s*$/.test(text) ? sep(text) : text)
  : link(ref, text, get(ref).kind === 'value' && tagClass(ref)));
const tintOf = c => c.tint && `--tint:color-mix(in srgb, ${c.tint[0]} ${c.tint[1] * 100}%, white)`;
const titleOf = c => c.kind === 'field' ? `${get(c.box).name} · ${c.name}` : c.kind === 'value' ? `${get(c.enum).name} · ${c.name}`
  : c.kind === 'rel' ? c.lit.filter(o => o[0] === 'b').map(o => get(model.owners[o]).name).filter((n, i, all) => all.indexOf(n) === i).join(' — ') : c.name;

// 页面上固定的字，切换到另一种语言的模型时要换
function setLabels() {
  document.documentElement.lang = t('zh-CN', 'en');
  const label = (s, zh, en) => $(s).setAttribute('aria-label', t(zh, en));
  label('#stage', '领域模型图', 'Domain model diagram');
  label('.tools', '图的显示', 'Diagram view');
  label('#out', '缩小', 'Zoom out');
  label('#in', '放大', 'Zoom in');
  label('aside', '释义', 'Definitions');
  label('#models', '切换领域', 'Switch domain');
  label('#search', '搜索', 'Search');
  $('#fit').title = t('看全图（快捷键 0）', 'Fit diagram (press 0)');
  search.placeholder = t('搜概念、字段、枚举值', 'Search concepts, fields, values');
}

// ---------- 画布：改 viewBox 缩放，任何倍数下都是矢量 ----------

function size() { // 图上没被面板盖住的那块；居中和适应都按它算
  const p = paper.getBoundingClientRect(), a = $('aside').getBoundingClientRect();
  return { w: a.top < p.bottom ? a.left - p.left : p.width, h: p.height };
}
const whole = () => enumsOff && model.rest ? model.rest : model.view;

function show(v) {
  view = v;
  svg.setAttribute('viewBox', `${v.x} ${v.y} ${paper.clientWidth / v.k} ${paper.clientHeight / v.k}`);
  $('#scale').textContent = `${Math.round(v.k * 100)}%`;
}
function frame([x, y, w, hh], pad = 16, max = 1.3) {
  const s = size();
  const k = Math.max(.05, Math.min(max, (s.w - 2 * pad) / w, (s.h - 2 * pad) / hh));
  return { x: x + w / 2 - s.w / k / 2, y: y + hh / 2 - s.h / k / 2, k };
}
let flight;
function fly(to) {
  cancelAnimationFrame(flight);
  if (calm.matches || document.hidden) return show(to);
  const from = view, t0 = performance.now(), s = size();
  const mid = v => [v.x + s.w / v.k / 2, v.y + s.h / v.k / 2];
  const [ax, ay] = mid(from), [bx, by] = mid(to);
  const step = now => {
    const t = Math.min(1, (now - t0) / 380), e = 1 - (1 - t) ** 3;
    const k = from.k * (to.k / from.k) ** e;
    show({ x: ax + (bx - ax) * e - s.w / k / 2, y: ay + (by - ay) * e - s.h / k / 2, k });
    if (t < 1) flight = requestAnimationFrame(step);
  };
  flight = requestAnimationFrame(step);
}
function zoom(factor, cx = size().w / 2, cy = size().h / 2) {
  cancelAnimationFrame(flight);
  fitted = false;
  const k = Math.max(.1, Math.min(6, view.k * factor));
  show({ x: view.x + cx / view.k - cx / k, y: view.y + cy / view.k - cy / k, k });
}
function fit() { fitted = true; fly(frame(whole())); }

const at = e => { const r = paper.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
// 滑动就是移动画面；图的边缘最多移到画面中间，免得惯性一下滑没影
function pan(dx, dy) {
  cancelAnimationFrame(flight);
  fitted = false;
  const [x, y, w, hh] = whole(), s = size(), cx = s.w / view.k / 2, cy = s.h / view.k / 2;
  const move = (now, by, from, to) => Math.max(Math.min(now, from), Math.min(Math.max(now, to), now + by));
  show({ ...view, x: move(view.x + cx, dx / view.k, x, x + w) - cx, y: move(view.y + cy, dy / view.k, y, y + hh) - cy });
}
// 触控板双指张合，浏览器报成按着 Ctrl 的滚轮；鼠标按住 Ctrl 或 ⌘ 滚也是缩放
paper.addEventListener('wheel', e => {
  e.preventDefault();
  hideTip();
  const unit = e.deltaMode === 1 ? 16 : 1;
  if (e.ctrlKey || e.metaKey) zoom(Math.exp(-Math.max(-25, Math.min(25, e.deltaY * unit)) * (e.ctrlKey ? .012 : .004)), ...at(e));
  else pan(e.deltaX * unit, e.deltaY * unit);
}, { passive: false });
// Safari 的双指张合是另一套事件；触屏上的由下面的指针事件处理，不重复算
let pinched = 1;
paper.addEventListener('gesturestart', e => { e.preventDefault(); pinched = 1; });
paper.addEventListener('gesturechange', e => {
  e.preventDefault();
  if (pointers.size) return;
  hideTip();
  zoom(e.scale / pinched, ...at(e));
  pinched = e.scale;
});

const pointers = new Map();
let travelled = 0;
paper.addEventListener('pointerdown', e => {
  if (e.button) return;
  if (!pointers.size) travelled = 0;
  pointers.set(e.pointerId, at(e));
});
paper.addEventListener('pointermove', e => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  const p = at(e);
  travelled += Math.hypot(p[0] - last[0], p[1] - last[1]);
  if (travelled < 4) return;
  hideTip();
  cancelAnimationFrame(flight);
  if (!paper.hasPointerCapture(e.pointerId)) paper.setPointerCapture(e.pointerId); // 按下就捕获会让点击落不到图形上
  paper.classList.add('dragging');
  fitted = false;
  const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(last[0] - other[0], last[1] - other[1]), now = Math.hypot(p[0] - other[0], p[1] - other[1]);
    if (was > 0 && now > 0) zoom(now / was, (p[0] + other[0]) / 2, (p[1] + other[1]) / 2);
  }
  const share = other ? 2 : 1;
  show({ ...view, x: view.x - (p[0] - last[0]) / view.k / share, y: view.y - (p[1] - last[1]) / view.k / share });
  pointers.set(e.pointerId, p);
});
for (const type of ['pointerup', 'pointercancel']) paper.addEventListener(type, e => {
  pointers.delete(e.pointerId);
  if (!pointers.size) paper.classList.remove('dragging');
});

const refAt = el => el.closest?.('[data-ref]')?.dataset.ref ?? model.owners[el.closest?.('[data-o]')?.dataset.o];
paper.addEventListener('click', e => {
  if (travelled >= 4) return;
  hideTip();
  const key = refAt(e.target);
  if (key === current || (!key && !current)) return;
  fromDiagram = true;
  location.hash = urlOf(key);
});

// ---------- 图上高亮 ----------

const NS = 'http://www.w3.org/2000/svg';
function shape(tag, attrs) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}
const hitRect = o => svg.querySelector(`rect.hit[data-o="${o}"]`);
const boundsOf = o => {
  const els = [...svg.querySelectorAll(`[data-o="${o}"]`)].filter(e => !(enumsOff && e.dataset.z !== undefined));
  const inv = svg.getScreenCTM().inverse(); // 屏幕坐标换回图坐标，任何 translate 都适用
  return els.map(e => e.getBoundingClientRect()).filter(r => r.width || r.height).map(r => {
    const a = new DOMPoint(r.left, r.top).matrixTransform(inv), b = new DOMPoint(r.right, r.bottom).matrixTransform(inv);
    return [a.x, a.y, b.x, b.y];
  });
};
const refsOnDiagram = key => svg.querySelectorAll(`.word[data-ref="${CSS.escape(key)}"]`);

function coverWords() {
  // 嵌在别的网页里还没露面时，浏览器不排版，量不到字；等真正画出来再盖
  if (!svg.querySelector('text')?.getNumberOfChars()) { const waiting = svg; requestAnimationFrame(() => { if (waiting === svg) coverWords(); }); return; }
  for (const text of svg.querySelectorAll('[data-t]')) for (const [from, to, ref] of model.covers[text.dataset.t].toReversed()) {
    const a = text.getExtentOfChar(from), b = text.getExtentOfChar(to - 1);
    const word = shape('rect', { class: 'word', x: a.x, y: a.y, width: b.x + b.width - a.x, height: a.height, 'data-ref': ref });
    for (const k of ['o', 'z']) if (text.dataset[k] !== undefined) word.dataset[k] = text.dataset[k];
    text.after(word);
  }
}

function highlight(key) {
  svg.querySelector('.picked')?.remove();
  svg.querySelectorAll('.mark').forEach(e => e.classList.remove('mark'));
  const c = key && get(key);
  const box = c?.o && hitRect(c.o), drawn = box && !(enumsOff && box.dataset.z !== undefined); // 枚举可能没画，或画了但收起
  const alike = c?.kind === 'term' ? [...c.fields, ...c.values] : c?.kind === 'enum' && !drawn ? c.uses ?? [] : [];
  const spots = c && c.kind !== 'context' ? [key, ...alike].flatMap(k => [...refsOnDiagram(k)]) : [];
  const lit = new Set(c?.lit ?? spots.map(e => e.closest('[data-o]')?.dataset.o).filter(Boolean));
  svg.classList.toggle('focus', lit.size > 0);
  svg.querySelectorAll('[data-o]').forEach(e => e.classList.toggle('lit', lit.has(e.dataset.o)));
  if (!c) return;
  if (drawn) {
    const n = k => +box.getAttribute(k);
    box.after(shape('rect', { class: 'picked', x: n('x') - 4, y: n('y') - 4, width: n('width') + 8, height: n('height') + 8, ...(box.dataset.z !== undefined && { 'data-z': '' }) }));
  } else for (const s of spots) s.classList.add('mark');
  const focus = drawn ? [c.o, ...c.lit.filter(o => o[0] === 'n')] : [...lit];
  const spans = focus.flatMap(boundsOf);
  return spans.length && [
    Math.min(...spans.map(s => s[0])), Math.min(...spans.map(s => s[1])),
    Math.max(...spans.map(s => s[2])), Math.max(...spans.map(s => s[3])),
  ];
}

// ---------- 面板 ----------

const section = (title, ...kids) => h('section', null, title && h('h2', null, title), ...kids);
const list = (cls, items) => h('ul', { class: cls }, items.map(i => h('li', null, i)));
const avoid = term => term?.avoid.length ? h('p', { class: 'quiet' }, t('别叫：', 'Avoid: '),
  term.avoid.flatMap((a, i) => [i ? sep(t('、', ', ')) : '', h('s', null, a.word), a.why ? t(`（${a.why}）`, ` (${a.why})`) : ''])) : null;
const defOf = term => term ? [h('p', null, rich(term.def)), avoid(term)] : [];
const valueRows = (enumKey, on) => h('dl', { class: 'pairs' }, get(enumKey).values.flatMap(k => [
  h('dt', { class: k === on && 'on' }, k === on ? h('span', { class: tagClass(k) }, get(k).name) : link(k, undefined, tagClass(k))),
  h('dd', { class: k === on && 'on' }, rich(get(k).def)),
]));

function appearances(key) {
  const c = get(key), seen = new Map();
  for (const e of refsOnDiagram(key)) {
    const o = e.closest('[data-o]')?.dataset.o, owner = model.owners[o];
    if (!owner || owner === key || owner === c.box || owner === c.enum) continue;
    const place = o[0] === 'n' ? t('约束', 'rules') : o[0] === 'r' ? t('关系', 'relations') : '';
    seen.set(owner, new Set(seen.get(owner)).add(place));
  }
  return seen.size ? section(t('图上还出现在', 'Also appears in'), h('p', null, commas([...seen].map(([k, places]) =>
    [link(k, titleOf(get(k))), places.has('') ? '' : t(`的${[...places].join('和')}`, ` (${[...places].join(', ')})`)])))) : null;
}

const CARDS = {
  box: c => [
    h('div', { class: 'lead' }, c.term ? defOf(c.term) : c.related
      ? [h('p', null, link(c.related), t('：', ': '), rich(get(c.related).term?.def)), h('p', { class: 'quiet' }, t(`词表没有单独的「${c.name}」，这是最接近的词条。`, `The glossary has no entry for "${c.name}"; this is the closest one.`))]
      : h('p', { class: 'quiet' }, t('词表里没有这个概念的释义。', 'The glossary does not define this concept.'))),
    c.fields.length && section(t('字段', 'Fields'), h('dl', { class: 'pairs props' }, c.fields.flatMap(k => {
      const f = get(k);
      return [h('dt', null, link(k, f.label)), h('dd', null, typeOf(f.type))];
    }))),
    c.rules.length && section(t('约束', 'Rules'), list('rules', c.rules.map(rich))),
    c.rels.length && section(t('关系', 'Relations'), list('stack', c.rels.map(k => get(k).say.filter(s => s.some(x => x[1] === c.selfKey)).map(s => h('p', null, rich(s)))))),
    c.context && h('section', { class: 'where' }, h('h2', null, t('所在上下文', 'Context')), h('p', null, link(c.context))),
  ],
  enum: (c, on) => [
    (c.term || c.related) && h('div', { class: 'lead' }, c.term ? defOf(c.term) : h('p', { class: 'quiet' }, t('相关词条：', 'Related: '), link(c.related))),
    section(t('取值', 'Values'), valueRows(c.selfKey, on)),
    c.uses?.length && section(t('用在', 'Used by'), h('p', null, commas(c.uses.map(k => link(k, titleOf(get(k))))))),
  ],
  value: c => [
    h('div', { class: 'lead' }, h('p', null, rich(c.def)),
      c.term && [h('p', null, t('词表：', 'Glossary: '), rich(c.term.def)), avoid(c.term)]),
    ...CARDS.enum({ ...get(c.enum), selfKey: c.enum, term: null, related: null }, c.selfKey),
  ],
  field: c => [
    h('div', { class: 'lead' }, c.term ? defOf(c.term) : h('p', { class: 'quiet' },
      c.enum ? t('取值含义见下。', 'See the values below.') : t('词表没有单独解释这个字段。', 'The glossary does not define this field.'),
      c.hint?.length ? [t('相关词条：', ' Related: '), rich(c.hint)] : '')),
    c.enum ? section(t('取值', 'Values'), valueRows(c.enum)) : c.type.length ? section(t('类型', 'Type'), h('p', null, rich(c.type))) : null,
    section(t('属于', 'Belongs to'), h('p', null, link(c.box))),
  ],
  term: c => [
    h('div', { class: 'lead' }, defOf(c.term)),
    c.values.length && section(t('在图上是枚举值', 'Enum value on the diagram'), h('dl', { class: 'pairs' }, c.values.flatMap(k =>
      [h('dt', null, link(k, get(get(k).enum).name)), h('dd', null, plain(get(k).def))]))),
    c.fields.length && section(t('在图上是字段', 'Field on the diagram'), h('p', null, commas(c.fields.map(k => link(k, titleOf(get(k))))))),
  ],
  multi: c => [
    h('div', { class: 'lead' }, h('p', null, t('这个词在图上有几种含义，这里分不清指哪一个：', 'This word has several meanings on the diagram, and it is unclear which one is meant here:'))),
    section('', h('dl', { class: 'pairs' }, c.options.flatMap(k => [h('dt', null, link(k, get(get(k).enum).name)), h('dd', null, rich(get(k).def))]))),
  ],
  rel: c => [
    h('div', { class: 'lead' }, c.say.map(s => h('p', null, rich(s)))),
    c.ties.length > 0 && section(t('同时受约束', 'Constrained by'), c.ties.map(x => h('p', null, t(`${x.label}：和 `, `${x.label}: either this or `), x.others.map(k => link(k, titleOf(get(k)))), t(' 二选一', '')))),
  ],
  context: c => [
    section(t('图上的类', 'Classes on the diagram'), h('p', null, commas(c.boxes.map(k => link(k))))),
    c.terms.length && section(t('词表', 'Glossary'), h('p', null, commas(c.terms.map(k => link(k))))),
  ],
};

const parentOf = c => c.kind === 'field' ? c.box : c.kind === 'value' ? c.enum : c.context;
function renderDetail(key) {
  const c = { ...get(key), selfKey: key };
  const stereo = c.stereo ? `${c.stereo} ${(c.stereoName ?? '').replace(/^枚举.*/, '枚举')}` : c.kind === 'rel' ? c.rel
    : c.kind === 'term' ? `${kindName(c)} · ${c.term.section}${c.only ? t(` · 用于${c.only}`, ` · for ${c.only}`) : ''}` : kindName(c);
  const tint = tintOf(c) ?? tintOf(get(c.enum ?? c.box) ?? {});
  const parent = parentOf(c);
  return [
    h('nav', { class: 'crumbs', 'aria-label': t('位置', 'Breadcrumb') }, h('a', { href: urlOf() }, t('全部概念', 'All concepts')),
      parent ? h('span', null, link(parent)) : c.kind === 'term' && h('span', null, c.term.section)),
    h('article', { class: 'card' },
      h('header', { style: tint }, h('span', { class: 'glyph', 'aria-hidden': 'true' }), h('p', null, stereo), h('h1', { class: c.abstract && 'abstract' }, titleOf(c)),
        c.kind === 'rel' && c.label && h('p', null, c.label)),
      ...CARDS[c.kind](c).filter(Boolean),
      appearances(key) ?? ''),
    c.absent && h('p', { class: 'quiet absent' }, t('图上没有出现这个词。', 'This term does not appear on the diagram.')),
  ];
}

function renderIndex() {
  const row = key => {
    const c = get(key);
    return h('li', null, link(key, [h('span', { class: c.tint ? 'chip' : 'chip plain', style: tintOf(c) }), c.only ? t(`${c.name}（${c.only}）`, `${c.name} (${c.only})`) : c.name], c.absent && 'off'));
  };
  const groups = Map.groupBy(model.issues, i => i.kind);
  return h('div', { class: 'index' },
    h('h1', null, model.name),
    h('p', null, model.intro),
    model.sections.map(s => [h('h2', null, s.name), h('ul', null, s.terms.map(row))]),
    model.extra.length > 0 && [h('h2', null, t('图上有、词表没有单列', 'On the diagram, not in the glossary')), h('ul', null, model.extra.map(row))],
    groups.size > 0 && [h('h2', null, t(`图和词表对不上的地方（${model.issues.length}）`, `Mismatches between diagram and glossary (${model.issues.length})`)), h('dl', { class: 'pairs' }, [...groups].flatMap(([kind, items]) =>
      [h('dt', null, kind), h('dd', null, items.map(i => h('p', null, i.ref ? link(i.ref, i.text) : i.text)))]))]);
}

function find(q) {
  const text = q.trim().toLowerCase();
  const scored = [];
  for (const [key, c] of Object.entries(model.concepts)) {
    if (c.kind === 'rel' || c.kind === 'multi') continue;
    const name = titleOf(c).toLowerCase(), own = c.name.toLowerCase();
    const banned = c.kind !== 'field' && c.kind !== 'value' && c.term?.avoid.find(a => a.word.toLowerCase().includes(text));
    const score = own === text ? 0 : own.startsWith(text) ? 1 : own.includes(text) ? 2 : banned ? 3 : name.includes(text) ? 4
      : summary(c).toLowerCase().includes(text) ? 5 : 9;
    if (score < 9) scored.push([score + ['box', 'enum', 'term', 'context', 'value', 'field'].indexOf(c.kind) / 10, key, c, score === 3 && banned.word]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, 60);
}
const summary = c => plain(c.term?.def ?? c.def) || (c.related ? plain(get(c.related).term?.def) : '')
  || (c.enum ?? (c.kind === 'enum' && c) ? (c.values ?? get(c.enum).values).map(k => get(k).name).join(t('、', ', ')) : plain(c.type));

function renderPanel(turn) { // turn：换到另一个概念时内容从哪边进来；边打字边搜时没有，直接换
  const q = search.value;
  detail.replaceChildren(h('div', { class: turn }, q.trim() ? renderFound(q) : current ? renderDetail(current) : renderIndex()));
  detail.scrollTop = 0;
}
function renderFound(q) {
  const found = find(q);
  $('#status').textContent = t(`找到 ${found.length} 个`, `${found.length} found`);
  if (!found.length) return h('p', { class: 'quiet' }, t(`没有找到「${q.trim()}」。图和词表里都没有这个词。`, `No match for "${q.trim()}" on the diagram or in the glossary.`));
  return h('ul', { class: 'found' }, found.map(([, key, c, banned]) => h('li', null, h('a', { href: urlOf(key) },
    h('b', null, titleOf(c)), h('small', null, banned ? t(`不叫「${banned}」`, `not "${banned}"`) : kindName(c)), h('p', null, summary(c))))));
}

// ---------- 悬停释义 ----------

let tipTimer, hot = [];
function hideTip() {
  clearTimeout(tipTimer);
  tip.hidden = true;
  hot.forEach(e => e.classList.remove('hot'));
  hot = [];
}
function tipBody(key) {
  const c = get(key);
  const lines = c.kind === 'rel' ? c.say.map(s => h('p', null, plain(s)))
    : c.kind === 'multi' ? c.options.map(k => h('p', null, `${get(get(k).enum).name}${t('：', ': ')}${plain(get(k).def)}`))
    : [plain(c.def ?? c.term?.def) && h('p', null, plain(c.def ?? c.term?.def)),
      (c.kind === 'enum' || (c.kind === 'field' && c.enum)) && h('dl', { class: 'pairs' }, get(c.enum ?? key).values.flatMap(k => [h('dt', null, h('span', { class: tagClass(k) }, get(k).name)), h('dd', null, plain(get(k).def))]))];
  const body = lines.filter(Boolean);
  if (!body.length && c.related) body.push(h('p', null, `${get(c.related).name}${t('：', ': ')}${plain(get(c.related).term?.def)}`));
  return body.length && [h('b', null, titleOf(c)), h('small', null, c.stereoName?.replace(/（.*/, '') ?? (c.stereo?.replace(/[«»]/g, '') || kindName(c))), ...body];
}
function showTip(target, key) {
  const body = tipBody(key);
  tip.hidden = !body; // 没有释义的词也要收起，不然上一个词的释义还留着
  if (!body) return;
  tip.replaceChildren(...body);
  tip.scrollTop = 0;
  const at = target.getBoundingClientRect(), width = tip.offsetWidth, height = tip.offsetHeight; // 不用 getBoundingClientRect：入场动画的缩放会让它偏小
  const below = at.bottom + 6 + height < innerHeight, left = Math.max(8, Math.min(innerWidth - width - 8, at.left));
  tip.style.left = `${left}px`;
  tip.style.top = `${below ? at.bottom + 6 : Math.max(8, at.top - height - 6)}px`;
  tip.style.transformOrigin = `${at.left - left}px ${below ? 0 : 100}%`; // 从那个词的方向展开
  tip.style.setProperty('--from', below ? '-4px' : '4px');
}
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch' || pointers.size) return;
  if (tip.contains(e.target)) return clearTimeout(tipTimer); // 指针可以移进提示里
  const word = e.target.closest?.('[data-ref]');
  const o = paper.contains(e.target) && !word && e.target.closest('[data-o]')?.dataset.o;
  const next = word ? [word] : o && /^[br]/.test(o) ? [...svg.querySelectorAll(`.hit[data-o="${o}"]`)] : [];
  if (next[0] && next[0] === hot[0]) return;
  hot.forEach(x => x.classList.remove('hot'));
  hot = next;
  hot.forEach(x => x.classList.add('hot'));
  clearTimeout(tipTimer);
  const key = word?.dataset.ref ?? (o?.[0] === 'r' ? model.owners[o] : null); // 停在框的空白处只描边，不弹
  if (key && get(key)) tipTimer = setTimeout(() => word ? showTip(word, key) : showTip({ getBoundingClientRect: () => new DOMRect(e.clientX, e.clientY, 0, 8) }, key), tip.hidden ? 180 : 60);
  else tipTimer = setTimeout(() => { tip.hidden = true; }, 160);
});
document.documentElement.addEventListener('pointerleave', hideTip);
detail.addEventListener('scroll', hideTip);

// ---------- 路由：地址就是状态，前进后退、转发链接都能用 ----------

function open(next) {
  model = next;
  paper.innerHTML = model.svg;
  svg = paper.firstElementChild;
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t(`${model.name}领域模型图。图上的概念都能在右侧面板里查到。`, `${model.name} domain model. Every concept on it can be looked up in the side panel.`));
  setLabels();
  svg.querySelectorAll('[data-pull]').forEach(e => { e.dataset.pull = e.getAttribute(PULLED[e.tagName]); });
  coverWords();
  $('#models').value = model.id;
  $('#enums').hidden = !svg.querySelector('[data-z]');
  setEnums(enumsOff);
  show(frame(whole()));
}
const PULLED = { line: 'x2', text: 'x', rect: 'width' };
function setEnums(off) {
  enumsOff = off;
  svg.classList.toggle('no-enums', off);
  svg.querySelectorAll('[data-pull]').forEach(e => { // 白纸、标题横线和右上角日期跟着收回来
    const was = +e.dataset.pull;
    e.setAttribute(PULLED[e.tagName], off && model.rest ? was - (model.view[2] - model.rest[2]) : was);
  });
  $('#enums').textContent = off ? t('展开枚举释义', 'Show enum values') : t('收起枚举释义', 'Hide enum values');
}
// 往里点从右边进来，返回从左边回来。每条历史记下自己是第几步，才分得清前进和后退
let place = -1;
function turnTo(key) {
  const step = history.state?.step ?? place + 1;
  if (!history.state) history.replaceState({ step }, '');
  let up = !key && !!current;
  for (let k = current && parentOf(get(current)); k && !up; k = parentOf(get(k))) up = k === key;
  const back = step < place || up;
  place = step;
  return back ? 'turn back' : 'turn';
}
function route() {
  hideTip();
  const [id, key] = location.hash.slice(1).split('/').map(decodeURIComponent);
  const next = models.find(m => m.id === id) ?? models[0];
  const fresh = next !== model;
  if (fresh) { open(next); current = undefined; } // 上一个概念是别的图里的
  const target = key && get(key) ? key : undefined, turn = turnTo(target);
  current = target;
  search.value = '';
  renderPanel(!fresh && turn);
  document.title = `${current ? `${titleOf(get(current))} · ` : ''}${model.name} · ${t('领域图谱', 'Domain Atlas')}`;
  const area = highlight(current);
  if (area && !fromDiagram) {
    const all = frame(whole());
    let to = frame([area[0], area[1], area[2] - area[0], area[3] - area[1]], 60);
    fitted = to.k < all.k * 1.1; // 目标散在图的两头，放大不了多少，不如看全图
    if (fitted) to = all;
    if (fresh) show(to); else fly(to);
  }
  if (!fromDiagram && !fresh) detail.focus({ preventScroll: true });
  fromDiagram = false;
}
addEventListener('hashchange', route);

$('#models').append(...models.map(m => h('option', { value: m.id }, m.name)));
$('#models').hidden = models.length < 2;
$('#models').addEventListener('change', e => { location.hash = `#${encodeURIComponent(e.target.value)}`; });
$('#in').addEventListener('click', () => zoom(1.3));
$('#out').addEventListener('click', () => zoom(1 / 1.3));
$('#fit').addEventListener('click', fit);
$('#enums').addEventListener('click', () => { svg.classList.add('unfold'); setEnums(!enumsOff); highlight(current); if (fitted) fit(); });

search.addEventListener('input', () => renderPanel());
search.addEventListener('keydown', e => {
  if (e.isComposing) return; // 拼音选词时的回车不算
  const first = detail.querySelector('.found a');
  if (first && e.key === 'Enter') first.click();
  if (first && e.key === 'ArrowDown') { e.preventDefault(); first.focus(); }
});
detail.addEventListener('keydown', e => {
  const row = e.target.closest('.found li');
  if (!row || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault();
  (e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling ?? null)?.firstElementChild.focus();
  if (e.key === 'ArrowUp' && !row.previousElementSibling) search.focus();
});
addEventListener('keydown', e => {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (!tip.hidden) hideTip();
    else if (search.value) { search.value = ''; search.dispatchEvent(new Event('input')); }
    else if (current) location.hash = urlOf();
    return;
  }
  if (e.target.matches('input, select')) return;
  if (e.key === '/') { e.preventDefault(); search.focus(); }
  if (e.key === '0') fit();
  if (e.key === '=' || e.key === '+') zoom(1.3);
  if (e.key === '-') zoom(1 / 1.3);
});
new ResizeObserver(() => { if (view) show(fitted ? frame(whole()) : view); }).observe(paper);

route();
