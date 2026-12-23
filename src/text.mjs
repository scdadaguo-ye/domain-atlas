// 中英文文案：两种说法成对写在用到的地方，t('中文', 'English') 按语言取一种。

export const LANGUAGES = ['en', 'zh'];
export const pick = language => (zh, en) => language === 'zh' ? zh : en;

const HAN = /\p{Script=Han}/u;
// 关系关键词中英文都能写，内部统一用中文这一套
export const KEYWORDS = {
  association: '关联', composition: '组合', aggregation: '聚合', generalization: '泛化', dependency: '依赖',
  multiplicity: '基数', qualifier: '限定', label: '名称', xor: '二选一',
};
const ZH_KEYS = new RegExp(`(${Object.values(KEYWORDS).join('|')})(?=\\s*:)`, 'g');

// 文件是什么语言：写了 language 就听它的，否则看内容里有没有汉字（注释和关键词不算）
export function languageOf(src) {
  const said = src.match(/^language:\s*["']?(\w+)/m)?.[1];
  if (LANGUAGES.includes(said)) return said;
  return HAN.test(src.replace(/(^|\s)#.*$/gm, '').replace(ZH_KEYS, '')) ? 'zh' : 'en';
}

// 命令行自己的话（帮助、找不到文件）没有模型可参考，跟系统语言走
export function systemLanguage(env = process.env) {
  const set = [env.LC_ALL, env.LC_MESSAGES, env.LANG].find(Boolean);
  return /^zh/i.test(set && !/^(C|POSIX)\b/.test(set) ? set : Intl.DateTimeFormat().resolvedOptions().locale) ? 'zh' : 'en';
}

// 接上折开的两段：英文之间补空格，中文直接连
export const joinText = (a, b) => a + (/[!-~]$/.test(a) && /^[!-~]/.test(b) ? ' ' : '') + b;

// 按词匹配：英文不匹配半个单词（Order 不算出现在 Reorder 里），中文照旧
export const wordPattern = (word, plural = '') => {
  const body = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
  return `${/^\w/.test(word) ? '(?<!\\w)' : ''}${body}${/\w$/.test(word) ? `${plural}(?!\\w)` : ''}`;
};
