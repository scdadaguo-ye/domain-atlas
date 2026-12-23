// 场景 → SVG 文本。给网页用的带标记和透明点击区；导出用的干干净净。
import { FONT } from './style.mjs';
import { pick } from './text.mjs';

export const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function textTag(t, attrs = '') {
  return `<text${attrs} x="${t.x}" y="${t.y}" font-size="${t.size}"${t.bold ? ' font-weight="bold"' : ''}${t.italic ? ' font-style="italic"' : ''}`
    + `${t.anchor ? ` text-anchor="${t.anchor}"` : ''} fill="${t.fill}">${escape(t.text)}</text>`;
}
const open = (view, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(' ')}" font-family="${FONT}"${more}>`;

export function exportSvg(scene, model) {
  const id = (model.id ?? model.name).replace(/[^\w-]/g, '') || 'domain-model';
  const t = pick(model.language), names = model.contexts.map(c => c.name);
  const about = t(`${model.name}：${names.join('、')}，共 ${model.classes.length} 个类、${model.relations.length} 条关系。`,
    `${model.name}: ${names.join(', ')}. ${model.classes.length} classes, ${model.relations.length} relations.`);
  return open(scene.view, ` role="img" aria-labelledby="${id}-title ${id}-desc"`)
    + `<title id="${id}-title">${escape(model.title)}</title><desc id="${id}-desc">${escape(about)}</desc>\n`
    + scene.shapes.map(s => s.draw ?? textTag(s)).join('\n') + '\n</svg>\n';
}

// covers[data-t] = [[起, 止, 概念key], …]：页面据此在文字上盖点击区，文字本身不拆，字距不变
export function interactiveSvg(scene, paint) {
  const covers = [];
  const marks = s => (s.o ? ` data-o="${s.o}"` : '') + (s.zone ? ' data-z=""' : '') + (s.pull ? ' data-pull=""' : '');
  const areas = [
    ...scene.rels.flatMap(r => r.lines.map(l => `<polyline class="hit" data-o="${r.o}" points="${l.join(' ')}" fill="none" stroke="transparent" stroke-width="12"/>`)),
    ...scene.boxes.map(b => `<rect class="hit" data-o="${b.o}"${b.isEnum ? ' data-z=""' : ''} x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="transparent"/>`),
  ].join('');
  const body = scene.shapes.map(s => {
    if (s.draw) return s.draw.replace(/<(\w+)/g, `<$1${marks(s)}`) + (s.paper ? areas : '');
    const spans = [];
    let from = 0;
    for (const [t, ref] of paint.get(s) ?? []) {
      if (ref) spans.push([from, from + t.length, ref]);
      from += t.length;
    }
    return textTag(s, marks(s) + (spans.length ? ` data-t="${covers.push(spans) - 1}"` : ''));
  }).join('');
  return { svg: `${open(scene.view)}${body}</svg>`, covers };
}
