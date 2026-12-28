// 从三份源文件的内容到图和网页，不碰用户的文件。命令行和图库（MCP）都用这一套。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relate } from './concepts.mjs';
import { parseGlossary } from './glossary.mjs';
import { arrange, mergeLayout, readLayout } from './layout.mjs';
import { InputError } from './model.mjs';
import { exportSvg, interactiveSvg } from './svg.mjs';
import { pick } from './text.mjs';

const own = path => readFileSync(new URL(path, import.meta.url), 'utf8');

// model 是 readModel 的结果；names 是报错时显示的文件名
export function compose(model, glossarySource, layoutSource, names = { glossary: 'GLOSSARY.md', layout: 'layout.yaml' }) {
  const words = () => { try { return parseGlossary(glossarySource); } catch (e) { throw new InputError([`${names.glossary}:1 ${e.message}`]); } };
  const layout = readLayout(layoutSource, names.layout), glossary = words(), scene = arrange(model, layout, glossary);
  return { model, layoutSource, scene, info: relate(scene, glossary), words };
}

// 新摆的位置并进 layoutSource，下次不会乱跑。返回新摆了几个
export function settle(p) {
  const count = new Set(Object.values(p.scene.fresh).flatMap(Object.keys)).size;
  if (count) p.layoutSource = mergeLayout(p.layoutSource, p.scene.fresh, p.model.language);
  return count;
}

const summaryOf = ({ model, info }) => Object.entries(info.stats).map(([k, n]) => `${k} ${n}`).join(pick(model.language)('，', ', '));

// 检查结果写成几行字；bad 是必须改的有几处
export function review(p) {
  const { model, info } = p, t = pick(model.language), lines = [`${model.name}${t('：', ': ')}${summaryOf(p)}`];
  for (const [kind, list] of Map.groupBy(info.issues, i => i.kind)) {
    lines.push(`  ${list[0].fatal ? '✗' : '·'} ${kind}${t(`（${list.length}）`, ` (${list.length})`)}`, ...list.map(i => `      ${i.text}`));
  }
  return { text: lines.join('\n'), bad: info.issues.filter(i => i.fatal).length };
}

export function webpage(projects, theme) {
  const js = own('page/app.js');
  const data = projects.map(({ model, scene, info: { paint, ...info } }) => ({
    id: model.id, name: model.name, view: scene.view, rest: scene.rest, ...interactiveSvg(scene, paint), ...info,
  }));
  const parts = {
    // 只允许这一段脚本执行，数据里夹带的脚本不会跑
    csp: `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${createHash('sha256').update(js).digest('base64')}'`,
    css: own('page/base.css') + own(`page/${theme}.css`), js,
    data: JSON.stringify(data).replace(/</g, '\\u003c'),
  };
  return own('page/index.html').replace(/\{\{(\w+)\}\}/g, (_, k) => parts[k]);
}

// 给人直接看的图：不带枚举区
export const picture = p => exportSvg(arrange(p.model, readLayout(p.layoutSource), p.words(), { panel: false }), p.model);

// 图库里存的一整份
export const publication = (p, sources) => ({
  info: { name: p.model.name, intro: p.info.intro, summary: summaryOf(p) },
  files: { ...sources, 'layout.yaml': p.layoutSource, 'index.html': webpage([p], 'paper'), 'preview.svg': picture(p) },
});
