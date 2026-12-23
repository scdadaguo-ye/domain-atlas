// 把场景里的每个词和词表关联起来，得到网页要用的「概念」，并检查用词。
import { enumOf } from './layout.mjs';
import { englishOf } from './model.mjs';
import { joinText, pick, wordPattern } from './text.mjs';

const norm = s => s.replace(/\s+/g, '');
const least = (list, score) => list.reduce((best, x) => (!best || score(x) < score(best) ? x : best), null);

export function relate(scene, glossary) {
  const { boxes, contexts, notes, rels, ties, texts, stereoNames, language } = scene, t = pick(language);
  // fatal：必须改，check 会以 1 退出
  const issues = [...scene.crowding.map(text => ({ kind: t('排版', 'layout'), fatal: true, text })), ...scene.notices.map(text => ({ kind: t('位置文件', 'layout.yaml'), text }))];
  const concepts = {}, owners = {};
  const add = (key, data) => {
    let k = key;
    for (let i = 2; concepts[k]; i++) k = `${key}（${i}）`;
    concepts[k] = data;
    return k;
  };
  const terms = glossary.sections.flatMap(s => s.terms.map(x => Object.assign(x, { section: s.name })));

  const enums = boxes.filter(b => b.isEnum), classes = boxes.filter(b => !b.isEnum);

  for (const b of boxes) owners[b.o] = b.key = add(b.name, { kind: b.isEnum ? 'enum' : 'box' });
  for (const term of terms) {
    const box = !term.only && boxes.find(b => !b.term && norm(b.name) === norm(term.name));
    if (box) { box.term = term; term.key = box.key; }
    else term.key = add(term.only ? `${term.name}（${term.only}）` : term.name, { kind: 'term' });
  }
  const findTerm = n => terms.find(x => !x.only && norm(x.name) === norm(n));

  for (const b of enums) for (const v of b.values) v.key = add(`${b.key}=${v.name}`, { kind: 'value' });

  // 字段对应枚举：类型写的是枚举名最好；直接列出取值的，按取值集合去认
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  for (const b of classes) for (const [i, { label, type }] of b.source.fields.entries()) {
    const f = { label, type, name: label.replace(/^\//, '').replace(/\s+[A-Z]$/, ''), box: b, el: b.body[i] };
    f.key = add(`${b.key}.${f.name}`, { kind: 'field' });
    const options = type?.replace(/\s*\[[^\]]*\]$/, '').split('|').map(s => s.trim()) ?? [];
    const matches = options.length > 1 ? enums.filter(e => same(e.values.map(v => v.name), options)) : [enumOf(f, enums), enums.find(e => norm(e.name) === norm(f.name))].filter(Boolean);
    f.enum = options.length > 1 ? matches.find(e => e.name.startsWith(b.name) || e.name.includes(f.name)) ?? matches[0] : matches[0];
    if (f.enum) (f.enum.uses ??= []).push(f);
    else if (options.length > 1) issues.push({ kind: t('枚举没有释义', 'enum values not explained'), ref: f.key, text: t(`${b.name}.${f.name}：${options.join('、')}`, `${b.name}.${f.name}: ${options.join(', ')}`) });
    f.term = findTerm(f.name) ?? findTerm(b.name + f.name) ?? f.enum?.term;
    b.fields.push(f);
  }

  // ---------- 词 → 概念 ----------

  const named = new Map(), valued = Map.groupBy(enums.flatMap(e => e.values), v => norm(v.name));
  for (const term of terms) named.set(norm(term.name), term);
  for (const b of boxes) if (!named.has(norm(b.name))) named.set(norm(b.name), b);
  const words = [...new Set([...terms, ...boxes, ...enums.flatMap(e => e.values)].map(x => x.name))]
    .filter(w => w.length > 1).sort((a, b) => b.length - a.length).map(w => wordPattern(w, '(?:e?s)?'));
  const lexicon = new RegExp(words.join('|'), 'g');
  const singular = w => [w, w.replace(/s$/, ''), w.replace(/es$/, '')].find(x => named.has(x) || valued.has(x)); // 正文里可能写 Orders

  const family = b => new Set([b, ...b.rels.filter(r => r.kind === '泛化').flatMap(r => r.ends.map(e => e.box))]);
  const enumsOf = b => b.isEnum ? [b] : [...family(b)].flatMap(x => x.fields.map(f => f.enum).filter(Boolean));
  const refTo = values => {
    if (values.length === 1) return values[0].key;
    const key = `${values[0].name}（${values.map(v => v.enum.name).join('／')}）`;
    concepts[key] ??= { kind: 'multi', name: values[0].name, options: values.map(v => v.key), lit: values.flatMap(v => [v.enum.o, ...(v.enum.uses ?? []).map(f => f.box.o)]) };
    return key;
  };

  // 把一段文字切成 [文字, 概念key?]。取值词有歧义：先看本类，再看文中提到的类；还分不清就都列出来
  function link(text, { box, scope = text, self } = {}) {
    const mine = box ? enumsOf(box) : [];
    const out = [];
    let last = 0;
    for (const m of text.matchAll(lexicon)) {
      const w = singular(norm(m[0])), hit = named.get(w);
      let ref;
      if (hit && (!hit.only || hit.only === box?.name)) ref = hit.key;
      else if (valued.has(w)) {
        const all = valued.get(w);
        const isSubject = /^\s*\{?$/.test(text.slice(0, m.index)) && /[：:]/.test(text[m.index + m[0].length]); // 「停用：…」讲的是本类自己
        let pick = all.filter(v => mine.includes(v.enum));
        if (!pick.length && !isSubject) pick = all.filter(v => v.enum.uses?.some(f => scope.includes(f.box.name)));
        if (!pick.length && !isSubject && (all.length > 1 || w.length > 2)) pick = all; // 短词只命中一个枚举时多半是普通用语
        if (pick.length) ref = refTo(pick);
      }
      if (!ref || ref === self) continue;
      if (m.index > last) out.push([text.slice(last, m.index)]);
      out.push([m[0], ref]);
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push([text.slice(last)]);
    return out;
  }
  const entry = (term, box) => term && {
    name: term.name, def: link(term.def, { box, scope: term.name + term.def, self: term.key }), avoid: term.avoid, section: term.section,
  };

  // ---------- 概念详情 ----------

  const paint = new Map(); // 文字元素 → 切好的片段
  for (const c of contexts) {
    c.key = owners[c.o] = add(`〔${c.name}〕`, null);
    paint.set(c.label, [[c.label.text, c.key]]);
  }
  for (const b of classes) for (const f of b.fields) {
    const shown = f.type ? f.el.text.slice(f.label.length + 3) : '', options = f.enum && shown.includes('|');
    const type = !shown ? [] : options
      ? shown.split(/(\s*\|\s*|\s*\[[^\]]*\]$)/).filter(Boolean).map(s => {
        const v = f.enum.values.find(v => v.name === s.trim());
        return v ? [s, v.key] : [s];
      })
      : link(shown, { box: b });
    paint.set(f.el, [[f.label, f.key], [' : '], ...type]);
    concepts[f.key] = {
      kind: 'field', name: f.name, label: f.label, box: b.key, type, enum: f.enum?.key, term: entry(f.term, f.enum),
      hint: f.term ? undefined : link(f.name).filter(s => s[1]), lit: [b.o, f.enum?.o].filter(Boolean),
    };
  }
  for (const e of enums) for (const v of e.values) {
    const def = link(v.def, { box: e }), colon = t('：', ':');
    for (const [i, el] of v.els.entries()) {
      const lead = i ? 0 : el.text.indexOf(colon) + 1;
      paint.set(el, [...(lead ? [[el.text.slice(0, lead - 1), v.key], [colon]] : []), ...link(el.text.slice(lead), { box: e, scope: v.def })]);
    }
    const term = findTerm(v.name) ?? terms.find(x => x.only && x.name === v.name && e.uses?.some(f => f.box.name === x.only));
    concepts[v.key] = {
      kind: 'value', name: v.name, enum: e.key, def, term: entry(term, e), termKey: term?.key,
      lit: [e.o, ...(e.uses ?? []).map(f => f.box.o)].filter(Boolean),
    };
    if (term) (term.values ??= []).push(v.key);
  }
  for (const n of notes) {
    n.rules = n.groups.map(group => {
      const whole = group.map(el => el.text.trim()).reduce(joinText);
      const segs = group.flatMap((el, i) => {
        const bullet = /^\s*·/.test(el.text);
        const s = link(el.text, { box: n.box, scope: bullet ? el.text : whole });
        paint.set(el, s);
        const copy = s.map(x => [...x]);
        if (copy.length) copy[0][0] = copy[0][0].replace(/^\s+/, '');
        if (!i || !copy.length) return copy;
        const before = group[i - 1].text.trimEnd(), gap = joinText(before, copy[0][0]).length > before.length + copy[0][0].length; // 英文折行处补回空格
        return bullet ? [['\n'], ...copy] : gap ? [[' '], ...copy] : copy;
      });
      if (segs.length) {
        segs[0][0] = segs[0][0].replace(/^\{/, '');
        segs.at(-1)[0] = segs.at(-1)[0].replace(/\}$/, '');
      }
      return segs.filter(s => s[0]);
    });
    owners[n.o] = n.box.key;
  }

  const AMOUNT = t({ '1': '恰好 1 个', '0..1': '至多 1 个', '0..*': '任意多个', '*': '任意多个', '1..*': '至少 1 个' },
    { '1': 'exactly one', '0..1': 'at most one', '0..*': 'any number of', '*': 'any number of', '1..*': 'at least one' });
  const amount = m => AMOUNT[m] ?? t(`${m.replace('..', ' 到 ')} 个`, m.replace('..', ' to '));
  const kindName = kind => t(kind, englishOf(kind));
  for (const r of rels) {
    const [a, ...rest] = r.ends, first = rest[0];
    const say = [];
    if (r.kind === '泛化') say.push(...rest.map(e => [[e.box.name, e.box.key], [t(' 是一种 ', ' is a kind of ')], [a.box.name, a.box.key]]));
    else if (r.kind === '依赖') say.push(...rest.map(e => [[e.box.name, e.box.key], [' → '], [a.box.name, a.box.key]]));
    else if (a.box === first.box) say.push([[a.box.name, a.box.key], [t(` 和另一个 ${a.box.name}：${r.label ?? r.kind}${a.mult ? `，每端${amount(a.mult)}` : ''}`,
      ` and another ${a.box.name}: ${r.label ?? kindName(r.kind)}${a.mult ? `, ${amount(a.mult)} at each end` : ''}`)]]);
    else {
      const [verb, back] = { 组合: t(['包含', '对应'], ['contains', 'belongs to']), 聚合: t(['引用', '对应'], ['refers to', 'belongs to']) }[r.kind] ?? t(['对应', '对应'], ['relates to', 'relates to']);
      for (const [p, q] of [[a, first], [first, a]]) if (q.mult) say.push([
        [t('每个 ', 'Each ')], [p.box.name, p.box.key], [`${p.qual ? t(`，按每个${p.qual}，`, `, for each ${p.qual}, `) : ' '}${p === a ? verb : back} ${amount(q.mult)} `],
        [q.box.name, q.box.key], ...(q.role ? [[t(`（${q.role}）`, ` (${q.role})`)]] : []),
      ]);
      if (!say.length) say.push([[a.box.name, a.box.key], [` ${verb} `], [first.box.name, first.box.key]]);
    }
    r.key = owners[r.o] = add(r.ends.map(e => e.box.name).join('—'), null);
    r.say = say;
  }
  for (const r of rels) concepts[r.key] = {
    kind: 'rel', name: r.label ?? kindName(r.kind), rel: kindName(r.kind), label: r.label, say: r.say,
    ties: ties.filter(x => x.rels.includes(r)).map(x => ({ label: x.label, others: x.rels.filter(y => y !== r).map(y => y.key) })),
    lit: [r.o, ...r.ends.map(e => e.box.o), ...ties.filter(x => x.rels.includes(r)).map(x => x.o)],
  };

  for (const b of boxes) {
    const related = b.term ? null : least(
      terms.filter(x => !x.only && norm(b.name).startsWith(norm(x.name))), x => -x.name.length);
    paint.set(b.nameEl, [[b.nameEl.text, b.key]]);
    concepts[b.key] = {
      kind: b.isEnum ? 'enum' : 'box', name: b.name, abstract: b.abstract || undefined, stereo: b.stereo, stereoName: stereoNames[b.stereo],
      tint: b.tint, term: entry(b.term, b), related: related?.key, context: b.context?.key, o: b.o,
      fields: b.fields.map(f => f.key), values: b.values.map(v => v.key), uses: b.uses?.map(f => f.key),
      rules: b.notes.flatMap(n => n.rules), rels: b.rels.map(r => r.key),
      lit: [...new Set([b.o, ...b.notes.map(n => n.o), ...b.rels.flatMap(r => [r.o, ...r.ends.map(e => e.box.o)]),
        ...b.fields.map(f => f.enum?.o), ...(b.uses ?? []).map(f => f.box.o)])].filter(Boolean),
    };
    if (!b.term && !related && !b.isEnum && !/external/.test(b.stereo)) issues.push({ kind: t('词表里没有', 'not in the glossary'), ref: b.key, text: b.name });
  }
  for (const c of contexts) {
    const section = glossary.sections.find(s => c.name.replace(/\s*[（(].*[）)]/, '') === s.name);
    concepts[c.key] = {
      kind: 'context', name: c.name, boxes: c.boxes.map(b => b.key), terms: section?.terms.map(x => x.key) ?? [],
      lit: [c.o, ...c.boxes.flatMap(b => [b.o, ...b.notes.map(n => n.o)])],
    };
  }
  for (const term of terms) if (concepts[term.key].kind === 'term') concepts[term.key] = {
    kind: 'term', name: term.name, only: term.only, term: entry(term), values: term.values ?? [],
    fields: classes.flatMap(b => b.fields).filter(f => f.term === term).map(f => f.key),
  };
  for (const el of texts) if (!paint.has(el) && el.o !== 'legend') paint.set(el, link(el.text));

  // ---------- 用词检查 ----------

  const banned = terms.flatMap(term => term.avoid.filter(a => a.word.length > 2 && !named.has(norm(a.word)))
    .map(a => ({ word: a.word, term, pattern: new RegExp(wordPattern(a.word, '(?:e?s)?'), 'i') })));
  const used = new Set();
  for (const el of texts) {
    if (el.o === 'legend') continue;
    const rest = el.text.replace(lexicon, '\n');
    for (const b of banned) if (b.pattern.test(rest)) issues.push({ kind: t('用了禁用叫法', 'discouraged name used'), ref: b.term.key, text: t(`「${b.word}」应叫「${b.term.name}」：${el.text.trim()}`, `"${b.word}" should be "${b.term.name}": ${el.text.trim()}`) });
    if (!el.zone) for (const [, ref] of paint.get(el) ?? []) if (ref) used.add(ref);
  }
  for (const b of boxes) if (concepts[b.key].related) used.add(concepts[b.key].related);
  for (const { name, key } of terms) {
    if (enums.some(e => e.name === name) && classes.some(b => b.name === name)) issues.push({ kind: t('重名', 'name clash'), fatal: true, ref: key, text: t(`「${name}」既是类又是枚举，请改掉一个`, `"${name}" is both a class and an enum; rename one`) });
    const c = concepts[key];
    if (c.kind === 'term' && !used.has(key) && !c.values.length && !c.fields.length) {
      c.absent = true;
      issues.push({ kind: t('图上没有', 'not on the diagram'), ref: key, text: name });
    }
  }
  for (const e of enums) if (!e.uses && !used.has(e.key)) issues.push({ kind: t('枚举没有字段在用', 'enum not used by any field'), ref: e.key, text: e.name });

  return {
    language, concepts, owners, issues, paint, intro: glossary.intro,
    sections: glossary.sections.map(s => ({ name: s.name, terms: s.terms.map(x => x.key) })),
    extra: boxes.filter(b => !b.term).map(b => b.key),
    stats: Object.fromEntries([[t('类', 'classes'), classes.length], [t('枚举', 'enums'), enums.length], [t('关系', 'relations'), rels.length],
      [t('约束', 'rules'), notes.reduce((n, x) => n + x.rules.length, 0)], [t('词条', 'terms'), terms.length]]),
  };
}
