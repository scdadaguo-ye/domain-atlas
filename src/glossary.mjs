// 读词表。格式见 skills/domain-atlas/references/format.md

export function parseGlossary(md) {
  const sections = [], intro = [];
  let term;
  for (const line of md.split(/\r?\n/)) {
    const section = line.match(/^##\s+(.+)/);
    const head = line.match(/^\*\*(.+?)\*\*(?:（(.+?)）)?：\s*(.*)$/);
    const avoid = line.match(/^_Avoid_:\s*(.+)/);
    const option = line.match(/^[-*]\s+([^：]+)：(.+)$/); // 枚举取值：「- 值：释义」
    if (section) {
      sections.push({ name: section[1].trim(), terms: [] });
      term = null;
    } else if (head) {
      if (!sections.length) sections.push({ name: '词表', terms: [] });
      term = { name: head[1], only: head[2], def: head[3], avoid: [], options: [] };
      sections.at(-1).terms.push(term);
    } else if (option && term) {
      term.options.push({ name: option[1].trim(), def: option[2].trim().replace(/\*\*|`/g, '') });
    } else if (avoid && term) {
      term.avoid = avoid[1].split(/,\s*/).flatMap(item => {
        const [, words, why] = item.match(/^(.+?)(?:（(.+)）)?$/);
        return words.split(' / ').map(word => ({ word: word.trim(), why }));
      });
    } else if (line.trim() && !line.startsWith('#')) {
      const text = line.trim().replace(/\*\*|`/g, '');
      if (term) term.def += text;
      else if (!sections.length) intro.push(text);
    }
  }
  if (!sections.some(s => s.terms.length)) throw new Error('词表里没有找到「**概念**：释义」格式的词条');
  return { intro: intro.join(''), sections };
}
