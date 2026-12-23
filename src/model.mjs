// 读 model.yaml：转成普通对象，并把写错的地方连行号一起报出来。
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { KINDS } from './style.mjs';
import { KEYWORDS, LANGUAGES, languageOf, pick } from './text.mjs';

const RELATIONS = ['关联', '组合', '聚合', '泛化', '依赖'];
const KEYS = {
  top: ['id', 'name', 'language', 'title', 'subtitle', 'glossary', 'contexts', 'relations'],
  class: ['kind', 'abstract', 'aggregate', 'fields', 'rules'],
};
export const englishOf = keyword => Object.keys(KEYWORDS).find(k => KEYWORDS[k] === keyword);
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
export function guess(name, options, t) {
  const near = options.map(o => [distance(name, o) + Math.abs(name.length - o.length) * 0.1, o]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] < Math.max(1, Math.floor(name.length / 2)) + 1 ? t(`，是不是「${near[1]}」？`, `, did you mean "${near[1]}"?`) : '';
}

const SYNTAX = {
  DUPLICATE_KEY: ['同一层里有重复的名称', 'duplicate name at the same level'],
  TAB_AS_INDENT: ['缩进不能用 Tab，请用空格', 'indent with spaces, not tabs'],
  BAD_INDENT: ['缩进不对', 'wrong indentation'],
  MISSING_CHAR: ['少了一个符号（引号、括号或逗号）', 'a quote, bracket or comma is missing'],
  BAD_FLOW_IN_BLOCK: ['括号没有配对', 'unbalanced brackets'],
};

// 只管语法：返回 YAML 文档和「节点 → 行号」
export function parseYaml(src, file) {
  const counter = new LineCounter(), t = pick(languageOf(src));
  const doc = parseDocument(src, { lineCounter: counter });
  if (doc.errors.length) throw new InputError(doc.errors.map(e =>
    `${file}:${counter.linePos(e.pos[0]).line} ${SYNTAX[e.code] ? t(...SYNTAX[e.code]) : `${t('YAML 语法错误：', 'YAML syntax error: ')}${e.message.split('\n')[0]}`}`));
  return { doc, lineOf: node => node?.range ? counter.linePos(node.range[0]).line : 1 };
}

export function readModel(src, file = 'model.yaml') {
  const { doc, lineOf } = parseYaml(src, file);
  const language = languageOf(src), t = pick(language), word = keyword => t(keyword, englishOf(keyword));
  const problems = [];
  const bad = (node, text) => { problems.push([lineOf(node), text]); };
  const entries = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return [];
    if (!isMap(node)) { bad(node, t(`${what}应该写成「名称: 内容」`, `${what} should be written as "name: content"`)); return []; }
    return node.items.map(({ key, value }) => [String(key.value ?? key), key, value]);
  };
  const items = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return [];
    if (!isSeq(node)) { bad(node, t(`${what}应该写成列表`, `${what} should be a list`)); return []; }
    return node.items;
  };
  const text = (node, what) => {
    if (node === null || node === undefined || (isScalar(node) && node.value === null)) return undefined;
    if (!isScalar(node)) { bad(node, t(`${what}应该是一段文字；含有 [ ] { } 时请加引号`, `${what} should be plain text; quote it if it contains [ ] { }`)); return undefined; }
    return typeof node.value === 'number' ? node.source : String(node.value);
  };
  const known = (list, [name, key], what) => {
    if (list.includes(name)) return true;
    bad(key, t(`${what}不认识「${name}」${guess(name, list, t)}（可以写：${list.join('、')}）`, `unknown key "${name}" ${what}${guess(name, list, t)} (allowed: ${list.join(', ')})`));
    return false;
  };

  const model = { contexts: [], classes: [], relations: [] };
  const top = entries(doc.contents, t('整个文件', 'the file'));
  for (const e of top) if (known(KEYS.top, e, t('最外层', 'at the top level')) && !['contexts', 'relations'].includes(e[0])) model[e[0]] = text(e[2], e[0]);
  if (model.language && !LANGUAGES.includes(model.language)) bad(top.find(e => e[0] === 'language')[2], t(`language 只能是 ${LANGUAGES.join(' 或 ')}`, `language must be ${LANGUAGES.join(' or ')}`));
  model.language = language;
  const part = name => top.find(e => e[0] === name)?.[2];
  if (!model.name) bad(doc.contents, t('缺少 name（领域名称）', 'name (of the domain) is missing'));
  if (!part('contexts')) bad(doc.contents, t('缺少 contexts（限界上下文）', 'contexts (bounded contexts) is missing'));

  const byName = new Map();
  const aggregates = [];
  for (const [context, , body] of entries(part('contexts'), t('contexts ', 'contexts'))) {
    model.contexts.push({ name: context });
    for (const [name, key, value] of entries(body, t(`上下文「${context}」`, `context "${context}"`))) {
      if (byName.has(name)) { bad(key, t(`类「${name}」重复了，第 ${byName.get(name).line} 行已经有一个`, `class "${name}" is already defined on line ${byName.get(name).line}`)); continue; }
      const c = { name, context, kind: '', abstract: false, fields: [], rules: [], line: lineOf(key) };
      byName.set(name, c);
      model.classes.push(c);
      for (const e of entries(value, t(`类「${name}」`, `class "${name}"`))) {
        const [prop, , v] = e;
        if (!known(KEYS.class, e, t(`类「${name}」里`, `in class "${name}"`))) continue;
        if (prop === 'kind') {
          c.kind = text(v, 'kind') ?? '';
          if (c.kind && !Object.keys(KINDS).some(k => c.kind === k || c.kind.startsWith(`${k} `))) {
            const kinds = Object.keys(KINDS).filter(k => k !== 'enumeration'), near = guess(c.kind, kinds, t);
            bad(v, t(`kind 不认识「${c.kind}」${near}（可以写：${kinds.join('、')}）`, `unknown kind "${c.kind}"${near} (allowed: ${kinds.join(', ')})`));
          }
          if (c.kind === 'enumeration') bad(v, t(`枚举不用写成类：把「${name}」和它的取值写进词表，字段类型写「${name}」就行`, `an enum is not a class: define "${name}" and its values in the glossary and use "${name}" as a field type`));
        } else if (prop === 'abstract') c.abstract = v?.value === true;
        else if (prop === 'aggregate') { c.aggregate = text(v, 'aggregate'); aggregates.push([c, v]); }
        else if (prop === 'fields') for (const [label, fieldKey, type] of entries(v, t(`「${name}」的 fields `, `fields of "${name}"`))) c.fields.push({ label, type: text(type, t(`字段「${label}」的类型`, `the type of field "${label}"`)), line: lineOf(fieldKey) });
        else if (prop === 'rules') for (const rule of items(v, t(`「${name}」的 rules `, `rules of "${name}"`))) {
          const s = text(rule, t('约束', 'a rule'));
          if (s) c.rules.push(s.replace(/\n+$/, ''));
        }
      }
    }
  }
  const names = [...byName.keys()];
  for (const [c, node] of aggregates) {
    if (!byName.has(c.aggregate)) { const near = guess(c.aggregate, names, t); bad(node, t(`聚合根「${c.aggregate}」不存在${near}`, `aggregate root "${c.aggregate}" does not exist${near}`)); }
    else if (c.aggregate === c.name) bad(node, t(`「${c.name}」不用写 aggregate: 自己，写在它的成员上就行`, `"${c.name}" should not name itself as aggregate; put it on the members only`));
  }

  const keywords = Object.values(KEYWORDS).map(word);
  for (const node of items(part('relations'), t('relations ', 'relations'))) {
    const props = entries(node, t('关系', 'a relation')).map(([name, ...rest]) => [KEYWORDS[name] ?? name, ...rest])
      .filter(([name, ...rest]) => englishOf(name) || known(keywords, [name, ...rest], t('关系里', 'in a relation')));
    const kinds = props.filter(e => RELATIONS.includes(e[0]));
    if (kinds.length !== 1) { if (isMap(node)) bad(node, t(`每条关系要写且只写一种类型：${RELATIONS.join('、')}`, `a relation needs exactly one type: ${RELATIONS.map(word).join(', ')}`)); continue; }
    const [kind, , list] = kinds[0];
    const get = key => props.find(e => e[0] === key)?.[2];
    const ends = items(list, t(`「${kind}」后面`, `the value of "${word(kind)}"`)).map(n => {
      const name = text(n, t('类名', 'a class name'));
      if (name !== undefined && !byName.has(name)) { const near = guess(name, names, t); bad(n, t(`类「${name}」不存在${near}`, `class "${name}" does not exist${near}`)); }
      return { name };
    });
    const many = kind === '泛化' || kind === '依赖';
    if (ends.length < 2 || (!many && ends.length > 2)) bad(list, t(`「${kind}」要写${many ? '两个以上' : '两个'}类，现在是 ${ends.length} 个`, `"${word(kind)}" needs ${many ? 'at least two' : 'exactly two'} classes, found ${ends.length}`));
    const card = items(get('基数'), word('基数'));
    if (card.length && card.length !== ends.length) bad(get('基数'), t(`基数要和类一一对应：${ends.length} 个类，写了 ${card.length} 个基数`, `multiplicity needs one entry per class: ${ends.length} classes, ${card.length} entries`));
    card.forEach((n, i) => {
      const s = text(n, word('基数'));
      if (s === undefined || !ends[i]) return;
      const m = s.match(MULT);
      if (!m) return bad(n, t(`基数「${s}」看不懂，可以写 1、0..1、0..*、1..*，后面可以空格接角色名`, `cannot read multiplicity "${s}"; use 1, 0..1, 0..* or 1..*, optionally followed by a space and a role name`));
      ends[i].mult = m[0];
      ends[i].role = s.slice(m[0].length).trim();
    });
    const qual = text(get('限定'), word('限定'));
    if (qual && ends[0]) ends[0].qual = qual;
    model.relations.push({ kind, ends, label: text(get('名称'), word('名称')), group: text(get('二选一'), word('二选一')), line: lineOf(node) });
  }
  const groups = Map.groupBy(model.relations.filter(r => r.group), r => r.group);
  for (const [group, list] of groups) if (list.length !== 2) problems.push([list[0].line, t(`「二选一: ${group}」要正好出现在两条关系上，现在是 ${list.length} 条`, `"xor: ${group}" must appear on exactly two relations, found ${list.length}`)]);

  if (problems.length) throw new InputError(problems.sort((a, b) => a[0] - b[0]).map(([line, s]) => `${file}:${line} ${s}`));
  model.title ??= t(`${model.name}领域模型`, `${model.name} domain model`);
  const seen = new Map();
  for (const r of model.relations) {
    const key = r.ends.map(e => e.name).join('—'), n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    r.key = n > 1 ? `${key}（${n}）` : key;
  }
  return model;
}
