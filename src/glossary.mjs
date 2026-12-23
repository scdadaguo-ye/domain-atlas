// 读词表。格式见 skills/domain-atlas/references/format.md。中英文的冒号和括号都认。
import { joinText, languageOf, pick } from './text.mjs';

export function parseGlossary(md) {
  const t = pick(languageOf(md));
  const sections = [], intro = [];
  let term;
  for (const line of md.split(/\r?\n/)) {
    const section = line.match(/^##\s+(.+)/);
    const head = line.match(/^\*\*(.+?)\*\*(?:\s*[（(](.+?)[）)])?[：:]\s*(.*)$/);
    const avoid = line.match(/^_Avoid_[：:]\s*(.+)/);
    // 枚举取值：「- 值：释义」。有中文冒号就按它分，释义里可以随便写英文冒号
    const option = line.match(/^[-*]\s+([^：]+)：(.+)$/) ?? line.match(/^[-*]\s+([^:]+):\s+(.+)$/);
    if (section) {
      sections.push({ name: section[1].trim(), terms: [] });
      term = null;
    } else if (head) {
      if (!sections.length) sections.push({ name: t('词表', 'Glossary'), terms: [] });
      term = { name: head[1], only: head[2], def: head[3], avoid: [], options: [] };
      sections.at(-1).terms.push(term);
    } else if (option && term) {
      term.options.push({ name: option[1].trim(), def: option[2].trim().replace(/\*\*|`/g, '') });
    } else if (avoid && term) {
      term.avoid = avoid[1].split(/,\s*(?![^(（]*[)）])/).flatMap(item => {
        const [, words, why] = item.match(/^(.+?)(?:\s*[（(](.+)[）)])?$/);
        return words.split(' / ').map(word => ({ word: word.trim(), why }));
      });
    } else if (line.trim() && !line.startsWith('#')) {
      const text = line.trim().replace(/\*\*|`/g, '');
      if (term) term.def = joinText(term.def, text);
      else if (!sections.length) intro.push(text);
    }
  }
  if (!sections.some(s => s.terms.length)) throw new Error(t('词表里没有找到「**概念**：释义」格式的词条', 'no entries like "**Term**: definition" found in the glossary'));
  return { intro: intro.reduce(joinText, ''), sections };
}
