// 读 model.yaml：转成普通对象，并把写错的地方连行号一起报出来。
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { KINDS } from './style.mjs';

export const RELATIONS = ['关联', '组合', '聚合', '泛化', '依赖'];
const KEYS = {
  top: ['id', 'name', 'title', 'subtitle', 'glossary', 'contexts', 'relations'],
  class: ['kind', 'abstract', 'aggregate', 'fields', 'rules'],
  relation: [...RELATIONS, '基数', '限定', '名称', '二选一'],
};
const MULT = /^(\d+|N|\*)(\.\.(\d+|N|\*))?(?=\s|$)/;

export class InputError extends Error {
  constructor(problems) { super(problems.join('\n')); this.problems = problems; }
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
export function guess(name, options) {
  const near = options.map(o => [distance(name, o) + Math.abs(name.length - o.length) * 0.1, o]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] < Math.max(1, Math.floor(name.length / 2)) + 1 ? `，是不是「${near[1]}」？` : '';
}

const SYNTAX = {
  DUPLICATE_KEY: '同一层里有重复的名称', TAB_AS_INDENT: '缩进不能用 Tab，请用空格', BAD_INDENT: '缩进不对',
  MISSING_CHAR: '少了一个符号（引号、括号或逗号）', BAD_FLOW_IN_BLOCK: '括号没有配对',
};

// 只管语法：返回 YAML 文档和「节点 → 行号」
export function parseYaml(src, file) {
  const counter = new LineCounter();
  const doc = parseDocument(src, { lineCounter: counter });
  if (doc.errors.length) throw new InputError(doc.errors.map(e =>
    `${file}:${counter.linePos(e.pos[0]).line} ${SYNTAX[e.code] ?? `YAML 语法错误：${e.message.split('\n')[0]}`}`));
  return { doc, lineOf: node => node?.range ? counter.linePos(node.range[0]).line : 1 };
}

export function readModel(src, file = 'model.yaml') {
  const { doc, lineOf } = parseYaml(src, file);
  const problems = [];
  const bad = (node, text) => { problems.push([lineOf(node), text]); };
  const entries = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return [];
    if (!isMap(node)) { bad(node, `${what}应该写成「名称: 内容」`); return []; }
    return node.items.map(({ key, value }) => [String(key.value ?? key), key, value]);
  };
  const items = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return [];
    if (!isSeq(node)) { bad(node, `${what}应该写成列表`); return []; }
    return node.items;
  };
  const text = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return undefined;
    if (!isScalar(node)) { bad(node, `${what}应该是一段文字；含有 [ ] { } 时请加引号`); return undefined; }
    return typeof node.value === 'number' ? node.source : String(node.value);
  };
  const known = (list, [name, key], what) => {
    if (list.includes(name)) return true;
    bad(key, `${what}不认识「${name}」${guess(name, list)}（可以写：${list.join('、')}）`);
    return false;
  };

  const model = { contexts: [], classes: [], relations: [] };
  const top = entries(doc.contents, '整个文件');
  for (const e of top) if (known(KEYS.top, e, '最外层') && !['contexts', 'relations'].includes(e[0])) model[e[0]] = text(e[2], e[0]);
  const part = name => top.find(e => e[0] === name)?.[2];
  if (!model.name) bad(doc.contents, '缺少 name（领域名称）');
  if (!part('contexts')) bad(doc.contents, '缺少 contexts（限界上下文）');

  const byName = new Map();
  const aggregates = [];
  for (const [context, , body] of entries(part('contexts'), 'contexts ')) {
    model.contexts.push({ name: context });
    for (const [name, key, value] of entries(body, `上下文「${context}」`)) {
      if (byName.has(name)) { bad(key, `类「${name}」重复了，第 ${byName.get(name).line} 行已经有一个`); continue; }
      const c = { name, context, kind: '', abstract: false, fields: [], rules: [], line: lineOf(key) };
      byName.set(name, c);
      model.classes.push(c);
      for (const e of entries(value, `类「${name}」`)) {
        const [prop, , v] = e;
        if (!known(KEYS.class, e, `类「${name}」里`)) continue;
        if (prop === 'kind') {
          c.kind = text(v, 'kind') ?? '';
          if (c.kind && !Object.keys(KINDS).some(k => c.kind === k || c.kind.startsWith(`${k} `))) bad(v, `kind 不认识「${c.kind}」${guess(c.kind, Object.keys(KINDS))}（可以写：${Object.keys(KINDS).filter(k => k !== 'enumeration').join('、')}）`);
          if (c.kind === 'enumeration') bad(v, `枚举不用写成类：把「${name}」和它的取值写进词表，字段类型写「${name}」就行`);
        } else if (prop === 'abstract') c.abstract = v?.value === true;
        else if (prop === 'aggregate') { c.aggregate = text(v, 'aggregate'); aggregates.push([c, v]); }
        else if (prop === 'fields') for (const [label, fieldKey, type] of entries(v, `「${name}」的 fields `)) c.fields.push({ label, type: text(type, `字段「${label}」的类型`), line: lineOf(fieldKey) });
        else if (prop === 'rules') for (const rule of items(v, `「${name}」的 rules `)) {
          const s = text(rule, '约束');
          if (s) c.rules.push(s.replace(/\n+$/, ''));
        }
      }
    }
  }
  const names = [...byName.keys()];
  for (const [c, node] of aggregates) {
    if (!byName.has(c.aggregate)) bad(node, `聚合根「${c.aggregate}」不存在${guess(c.aggregate, names)}`);
    else if (c.aggregate === c.name) bad(node, `「${c.name}」不用写 aggregate: 自己，写在它的成员上就行`);
  }

  for (const node of items(part('relations'), 'relations ')) {
    const props = entries(node, '关系').filter(e => known(KEYS.relation, e, '关系里'));
    const kinds = props.filter(e => RELATIONS.includes(e[0]));
    if (kinds.length !== 1) { if (isMap(node)) bad(node, `每条关系要写且只写一种类型：${RELATIONS.join('、')}`); continue; }
    const [kind, , list] = kinds[0];
    const get = key => props.find(e => e[0] === key)?.[2];
    const ends = items(list, `「${kind}」后面`).map(n => {
      const name = text(n, '类名');
      if (name !== undefined && !byName.has(name)) bad(n, `类「${name}」不存在${guess(name, names)}`);
      return { name };
    });
    const many = kind === '泛化' || kind === '依赖';
    if (ends.length < 2 || (!many && ends.length > 2)) bad(list, `「${kind}」要写${many ? '两个以上' : '两个'}类，现在是 ${ends.length} 个`);
    const card = items(get('基数'), '基数');
    if (card.length && card.length !== ends.length) bad(get('基数'), `基数要和类一一对应：${ends.length} 个类，写了 ${card.length} 个基数`);
    card.forEach((n, i) => {
      const s = text(n, '基数');
      if (s === undefined || !ends[i]) return;
      const m = s.match(MULT);
      if (!m) return bad(n, `基数「${s}」看不懂，可以写 1、0..1、0..*、1..*，后面可以空格接角色名`);
      ends[i].mult = m[0];
      ends[i].role = s.slice(m[0].length).trim();
    });
    const qual = text(get('限定'), '限定');
    if (qual && ends[0]) ends[0].qual = qual;
    model.relations.push({ kind, ends, label: text(get('名称'), '名称'), group: text(get('二选一'), '二选一'), line: lineOf(node) });
  }
  const groups = Map.groupBy(model.relations.filter(r => r.group), r => r.group);
  for (const [group, list] of groups) if (list.length !== 2) problems.push([list[0].line, `「二选一: ${group}」要正好出现在两条关系上，现在是 ${list.length} 条`]);

  if (problems.length) throw new InputError(problems.sort((a, b) => a[0] - b[0]).map(([line, s]) => `${file}:${line} ${s}`));
  const seen = new Map();
  for (const r of model.relations) {
    const key = r.ends.map(e => e.name).join('—'), n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    r.key = n > 1 ? `${key}（${n}）` : key;
  }
  return model;
}
