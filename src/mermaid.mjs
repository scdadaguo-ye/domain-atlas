// 导出 Mermaid 类图，方便贴到 GitHub 之类只认 Mermaid 的地方。位置和部分细节会丢。
import { enumOf } from './layout.mjs';

const ARROW = { 关联: '--', 组合: '*--', 聚合: 'o--', 泛化: '<|--', 依赖: '<..' };
const quote = s => s.replace(/"/g, "'").replace(/[\r\n]+\s*/g, '');
const plain = s => s.replace(/[{}~]/g, ' ').replace(/</g, '‹').replace(/>/g, '›').trim(); // 这些符号在 Mermaid 的成员里有别的意思

export function toMermaid(model, glossary) {
  const enums = glossary.sections.flatMap(s => s.terms.filter(t => t.options.length));
  const id = new Map(model.classes.map((c, i) => [c.name, `C${i + 1}`])), out = ['classDiagram'];
  model.contexts.forEach((context, i) => {
    out.push(`  namespace N${i + 1}["${quote(context.name)}"] {`);
    for (const c of model.classes.filter(c => c.context === context.name)) {
      out.push(`    class ${id.get(c.name)}["${quote(c.name)}"] {`);
      if (c.kind) out.push(`      <<${c.kind}>>`);
      for (const f of c.fields) {
        const values = enumOf(f, enums)?.options.map(o => o.name);
        out.push(`      ${plain(`${f.label}${f.type ? ` : ${values && values.length < 6 ? values.join(' | ') : f.type}` : ''}`)}`);
      }
      out.push('    }');
    }
    out.push('  }');
  });
  for (const r of model.relations) {
    const [a, ...rest] = r.ends;
    for (const b of rest) out.push(`  ${id.get(a.name)} ${a.mult ? `"${a.mult}" ` : ''}${ARROW[r.kind]} ${b.mult ? `"${b.mult}" ` : ''}${id.get(b.name)}${r.label ? ` : ${quote(r.label).replace(/[:：]/g, ' ')}` : ''}`);
  }
  for (const c of model.classes) if (c.rules.length) out.push(`  note for ${id.get(c.name)} "${c.rules.map(quote).join('<br>')}"`);
  return `${out.join('\n')}\n`;
}
