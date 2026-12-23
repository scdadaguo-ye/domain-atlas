#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { relate } from './concepts.mjs';
import { parseGlossary } from './glossary.mjs';
import { importSvg } from './import-svg.mjs';
import { arrange, mergeLayout, readLayout } from './layout.mjs';
import { toMermaid } from './mermaid.mjs';
import { InputError, readModel } from './model.mjs';
import { exportSvg, interactiveSvg } from './svg.mjs';

const HELP = `domain-atlas：用 YAML 描述领域模型，生成可交互的网页和 SVG

  domain-atlas init <目录>                    新建一个能直接跑的小例子
  domain-atlas build <目录>... [-o 输出目录]   生成网页、SVG 和 Mermaid；给多个目录就合成一个网页
  domain-atlas check <目录>...                只检查，不生成
  domain-atlas import <旧图.svg> <词表.md> -o <目录>   把早期手画的 SVG 转成 YAML

  --theme paper|classic   网页外观，默认 paper`;

const here = path => fileURLToPath(new URL(path, import.meta.url));
const read = path => readFileSync(path, 'utf8');
const show = path => relative(process.cwd(), path) || '.';
const FATAL = ['重名', '排版'];

export function load(target) {
  const file = existsSync(target) && statSync(target).isDirectory() ? join(target, 'model.yaml') : target;
  if (!existsSync(file)) throw new InputError([`找不到 ${show(file)}`]);
  const dir = dirname(resolve(file)), layoutFile = join(dir, 'layout.yaml');
  const model = readModel(read(file), show(file));
  model.id ??= basename(dir);
  const glossaryFile = resolve(dir, model.glossary ?? 'GLOSSARY.md');
  if (!existsSync(glossaryFile)) throw new InputError([`${show(file)}:1 找不到词表 ${show(glossaryFile)}`]);
  const words = () => { try { return parseGlossary(read(glossaryFile)); } catch (e) { throw new InputError([`${show(glossaryFile)}:1 ${e.message}`]); } };
  const layoutSource = existsSync(layoutFile) ? read(layoutFile) : '', layout = readLayout(layoutSource, show(layoutFile));
  const glossary = words(), scene = arrange(model, layout, glossary), info = relate(scene, glossary);
  return { dir, model, layoutFile, layoutSource, scene, info, words };
}

function report({ model, info }) {
  console.log(`\n${model.name}：${Object.entries(info.stats).map(([k, n]) => `${k} ${n}`).join('，')}`);
  for (const [kind, list] of Map.groupBy(info.issues, i => i.kind)) {
    console.log(`  ${FATAL.includes(kind) ? '✗' : '·'} ${kind}（${list.length}）`);
    for (const i of list) console.log(`      ${i.text}`);
  }
  return info.issues.filter(i => FATAL.includes(i.kind)).length;
}

// 新摆的位置写回 layout.yaml，下次不会乱跑
function remember({ scene, layoutFile, layoutSource }) {
  const names = new Set(Object.values(scene.fresh).flatMap(Object.keys));
  if (!names.size) return;
  writeFileSync(layoutFile, mergeLayout(layoutSource, scene.fresh));
  console.log(`  自动摆放了 ${names.size} 个类，位置已存进 ${show(layoutFile)}`);
}

export function webpage(projects, theme) {
  const js = read(here('page/app.js'));
  const data = projects.map(({ model, scene, info: { paint, ...info } }) => ({
    id: model.id, name: model.name, view: scene.view, rest: scene.rest, ...interactiveSvg(scene, paint), ...info,
  }));
  const parts = {
    // 只允许这一段脚本执行，数据里夹带的脚本不会跑
    csp: `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${createHash('sha256').update(js).digest('base64')}'`,
    css: read(here('page/base.css')) + read(here(`page/${theme}.css`)), js,
    data: JSON.stringify(data).replace(/</g, '\\u003c'),
  };
  return read(here('page/index.html')).replace(/\{\{(\w+)\}\}/g, (_, k) => parts[k]);
}

function build(targets, { output, theme }) {
  const projects = targets.map(load);
  const ids = projects.map(p => p.model.id), twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new InputError([`有两个模型的 id 都是「${twice}」，在 model.yaml 里改一个`]);
  const out = resolve(output ?? join(projects[0].dir, 'dist'));
  mkdirSync(out, { recursive: true });
  const save = (name, text) => { writeFileSync(join(out, name), text); return show(join(out, name)); };
  const files = [];
  for (const p of projects) {
    report(p);
    remember(p);
    const words = p.words(), placed = existsSync(p.layoutFile) ? readLayout(read(p.layoutFile)) : {};
    files.push(save(`${p.model.id}.svg`, exportSvg(arrange(p.model, placed, words, { panel: false }), p.model)), save(`${p.model.id}.mmd`, toMermaid(p.model, words)));
  }
  files.unshift(save(projects.length > 1 ? 'index.html' : `${projects[0].model.id}.html`, webpage(projects, theme)));
  console.log(`\n已生成\n${files.map(f => `  ${f}`).join('\n')}`);
}
function main() {
  const { positionals: [command, ...rest], values } = parseArgs({
    allowPositionals: true, options: { output: { type: 'string', short: 'o' }, theme: { type: 'string', default: 'paper' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help || !command) return console.log(HELP);
  if (!['paper', 'classic'].includes(values.theme)) throw new InputError([`--theme 只能是 paper 或 classic`]);
  const need = (n, usage) => { if (rest.length < n) throw new InputError([`用法：domain-atlas ${usage}`]); };
  if (command === 'build') { need(1, 'build <目录>...'); return build(rest, values); }
  if (command === 'check') {
    need(1, 'check <目录>...');
    const bad = rest.map(load).map(report).reduce((a, b) => a + b, 0);
    if (bad) process.exitCode = 1;
    return console.log(bad ? `\n有 ${bad} 处要改（标 ✗ 的）` : '\n没有问题');
  }
  const schemaFrom = dir => relative(resolve(dir), here('../schema/model.schema.json'));
  if (command === 'init') {
    need(1, 'init <目录>');
    const [dir] = rest;
    if (existsSync(join(dir, 'model.yaml'))) throw new InputError([`${show(join(dir, 'model.yaml'))} 已经存在，不覆盖`]);
    mkdirSync(dir, { recursive: true });
    cpSync(here('../examples/order/GLOSSARY.md'), join(dir, 'GLOSSARY.md'), { force: false });
    writeFileSync(join(dir, 'model.yaml'), read(here('../examples/order/model.yaml')).replace(/(\$schema=).*/, `$1${schemaFrom(dir)}`));
    return console.log(`已新建 ${show(dir)}。改 model.yaml 和 GLOSSARY.md，然后运行：\n  domain-atlas build ${show(dir)}`);
  }
  if (command === 'import') {
    need(2, 'import <旧图.svg> <词表.md> -o <目录>');
    const dir = values.output;
    if (!dir) throw new InputError(['import 要用 -o 指定输出目录']);
    const clash = ['model.yaml', 'layout.yaml', 'GLOSSARY.md'].find(f => existsSync(join(dir, f)));
    if (clash) throw new InputError([`${show(join(dir, clash))} 已经存在，不覆盖`]);
    const name = read(rest[0]).match(/<text[^>]*>([^<]+?)(?:领域模型)?</)?.[1] ?? basename(resolve(dir));
    const result = importSvg({ svg: read(rest[0]), glossary: read(rest[1]), id: basename(resolve(dir)), name, schema: schemaFrom(dir) });
    mkdirSync(dir, { recursive: true });
    for (const [f, text] of [['model.yaml', result.model], ['layout.yaml', result.layout], ['GLOSSARY.md', result.glossary]]) writeFileSync(join(dir, f), text);
    if (result.issues.length) console.log(`没认出来的：\n${result.issues.map(s => `  ${s}`).join('\n')}`);
    return console.log(`已转成 ${show(dir)}，并把 ${result.added} 个枚举的取值写进了词表副本`);
  }
  throw new InputError([`不认识命令「${command}」\n\n${HELP}`]);
}

export function run() {
  process.stdout.on('error', e => { if (e.code !== 'EPIPE') throw e; }); // 接 | head 之类提前关掉的管道
  try { main(); } catch (e) {
    if (!(e instanceof InputError) && !e.code?.startsWith('ERR_PARSE_ARGS')) throw e;
    console.error(e.message);
    process.exitCode = 1;
  }
}
if (process.argv[1] && here('cli.mjs') === realpathSync(process.argv[1])) run();
