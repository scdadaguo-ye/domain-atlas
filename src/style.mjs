// 画图用的全部样式都在这里：颜色、字号、间距。改外观只动这个文件。

export const INK = '#222', SOFT = '#777', NOTE = '#e0a000';
export const FONT = 'PingFang SC, Microsoft YaHei, sans-serif';

// 构造型 → 标题底色、中文名、图例里的英文说明（构造型本身就是英文，不用再译名称）
export const KINDS = {
  'aggregate root': { tint: ['#e0a000', 0.35], name: '聚合根', note: 'changed as one unit' },
  entity: { tint: ['#2a9d5c', 0.22], name: '实体（有标识）', note: 'has an identity' },
  'value object': { tint: ['#2a6fdb', 0.18], name: '值对象（不可变）', note: 'immutable' },
  'domain event': { tint: ['#d9480f', 0.16], name: '领域事件（已发生的事实）', note: 'something that happened' },
  'domain service': { tint: ['#7048e8', 0.14], name: '领域服务（无状态）', note: 'stateless' },
  'read model': { tint: ['#777', 0.18], name: '读模型（投影，只读）', note: 'derived, read-only' },
  external: { tint: ['#777', 0.1], name: '外部系统', note: 'owned by another system' },
  enumeration: { tint: ['#777', 0.06], name: '枚举（点字段看取值）', note: 'click a field for its values' },
};
export const PLAIN = { tint: ['#e0a000', 0.15] }; // 没写构造型的类，一般是泛化出来的子类
export const kindOf = kind => KINDS[kind] ?? KINDS[Object.keys(KINDS).find(k => kind.startsWith(`${k} `))] ?? PLAIN;

export const BOX = { head: 40, plainHead: 26, stereo: 15, name: 32, plainName: 18, first: 16, line: 18, bottom: 12, pad: 8, size: 12 };
export const RULES = { first: 18, line: 16, bottom: 12, pad: 6, size: 11.5, fold: 10 };
export const MARK = { 组合: 16, 聚合: 16, 泛化: 14, 依赖: 0, 关联: 0 }; // 线头图形占的长度
export const QUAL = { h: 24, text: 16 };

// 苹方 32–126 号字符在 100px 下的宽度；其余字符按全角算
const ASCII = [33,33,43,60,60,97,73,24,33,33,51,61,26,61,26,50,60,40,60,60,60,60,60,55,60,60,26,26,61,61,61,54,86,66,68,73,71,64,58,75,72,24,52,69,59,88,72,77,64,77,68,63,62,71,64,93,64,66,62,33,50,33,52,50,33,56,59,55,59,56,37,59,56,26,27,53,24,86,56,59,59,59,37,51,36,56,48,76,51,50,49,33,20,33,50];
const NARROW = { '·': 50, '≥': 79, '≤': 79, '≠': 79, '∈': 79, '−': 82, '×': 61, 'Σ': 60, '«': 57, '»': 57, '–': 60 };
export function widthOf(text, size) {
  let sum = 0;
  for (const ch of text) sum += ASCII[ch.codePointAt(0) - 32] ?? NARROW[ch] ?? 100;
  return sum * size / 100;
}

// 折行：尽量断在标点后面，不拆英文单词；续行缩进一个全角空格
export function wrap(text, max, size) {
  if (widthOf(text, size) <= max) return [text];
  const out = [];
  let rest = text;
  while (rest) {
    const lead = out.length ? '　' : '';
    if (widthOf(lead + rest, size) <= max) { out.push(lead + rest); break; }
    const chars = [...rest];
    let end = 1;
    while (end < chars.length && widthOf(lead + chars.slice(0, end + 1).join(''), size) <= max) end++;
    let cut = end;
    for (let i = end; i > end * 0.5; i--) if (/[，；。：、,;)）]/.test(chars[i - 1])) { cut = i; break; }
    if (cut === end) while (cut > 1 && /[\w.]/.test(chars[cut - 1]) && /[\w.]/.test(chars[cut] ?? '')) cut--;
    if (cut <= 1) cut = end;
    out.push(lead + chars.slice(0, cut).join('').trimEnd());
    rest = chars.slice(cut).join('').trimStart();
  }
  return out;
}
