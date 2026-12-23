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
import { LANGUAGES, pick, systemLanguage } from './text.mjs';

let say = pick(systemLanguage()); // 命令行自己的话；具体模型的提示用模型的语言

const help = () => say(`domain-atlas：用 YAML 描述领域模型，生成可交互的网页和 SVG

  domain-atlas init <目录>                    新建一个能直接跑的小例子
  domain-atlas build <目录>... [-o 输出目录]   生成网页、SVG 和 Mermaid；给多个目录就合成一个网页
  domain-atlas check <目录>...                只检查，不生成
  domain-atlas import <旧图.svg> <词表.md> -o <目录>   把早期手画的 SVG 转成 YAML

  --theme paper|classic   网页外观，默认 paper
  --lang en|zh            提示和 init 例子用什么语言，默认跟随系统
                          （图和网页的语言看 model.yaml，可以写 language: en 指定）`,
`domain-atlas: describe a domain model in YAML, get a clickable web page and SVG

  domain-atlas init <dir>                      create a small example that builds right away
  domain-atlas build <dir>... [-o <out dir>]   write the web page, SVG and Mermaid; several directories make one page
  domain-atlas check <dir>...                  check only, write nothing
  domain-atlas import <old.svg> <glossary.md> -o <dir>   convert an early hand-drawn SVG (Chinese only) to YAML

  --theme paper|classic   look of the web page, default paper
  --lang en|zh            language of messages and of the init example, default: system language
                          (diagram and page follow model.yaml; set "language: en" there to force one)`);

const here = path => fileURLToPath(new URL(path, import.meta.url));
// 用网址而不是安装目录：装在 npx 缓存里时相对路径会失效
const SCHEMA = 'https://raw.githubusercontent.com/scdadaguo-ye/domain-atlas/main/schema/model.schema.json';
const read = path => readFileSync(path, 'utf8');
const show = path => relative(process.cwd(), path) || '.';

export function load(target) {
  const file = existsSync(target) && statSync(target).isDirectory() ? join(target, 'model.yaml') : target;
  if (!existsSync(file)) throw new InputError([say(`找不到 ${show(file)}`, `${show(file)} not found`)]);
  const dir = dirname(resolve(file)), layoutFile = join(dir, 'layout.yaml');
  const model = readModel(read(file), show(file));
  model.id ??= basename(dir);
  const glossaryFile = resolve(dir, model.glossary ?? 'GLOSSARY.md');
  if (!existsSync(glossaryFile)) throw new InputError([`${show(file)}:1 ${pick(model.language)('找不到词表', 'glossary not found:')} ${show(glossaryFile)}`]);
  const words = () => { try { return parseGlossary(read(glossaryFile)); } catch (e) { throw new InputError([`${show(glossaryFile)}:1 ${e.message}`]); } };
  const layoutSource = existsSync(layoutFile) ? read(layoutFile) : '', layout = readLayout(layoutSource, show(layoutFile));
  const glossary = words(), scene = arrange(model, layout, glossary), info = relate(scene, glossary);
  return { dir, model, layoutFile, layoutSource, scene, info, words };
}

function report({ model, info }) {
  const t = pick(model.language), stats = Object.entries(info.stats);
  console.log(`\n${t(`${model.name}：${stats.map(([k, n]) => `${k} ${n}`).join('，')}`, `${model.name}: ${stats.map(([k, n]) => `${k} ${n}`).join(', ')}`)}`);
  for (const [kind, list] of Map.groupBy(info.issues, i => i.kind)) {
    console.log(`  ${list[0].fatal ? '✗' : '·'} ${kind}${t(`（${list.length}）`, ` (${list.length})`)}`);
    for (const i of list) console.log(`      ${i.text}`);
  }
  return info.issues.filter(i => i.fatal).length;
}

// 新摆的位置写回 layout.yaml，下次不会乱跑
function remember({ model, scene, layoutFile, layoutSource }) {
  const names = new Set(Object.values(scene.fresh).flatMap(Object.keys));
  if (!names.size) return;
  writeFileSync(layoutFile, mergeLayout(layoutSource, scene.fresh, model.language));
  console.log(pick(model.language)(`  自动摆放了 ${names.size} 个类，位置已存进 ${show(layoutFile)}`, `  placed automatically: ${names.size}, positions saved to ${show(layoutFile)}`));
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
  if (twice) throw new InputError([say(`有两个模型的 id 都是「${twice}」，在 model.yaml 里改一个`, `two models share the id "${twice}"; change one in its model.yaml`)]);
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
  console.log(`\n${pick(projects[0].model.language)('已生成', 'Written')}\n${files.map(f => `  ${f}`).join('\n')}`);
}
function main() {
  const { positionals: [command, ...rest], values } = parseArgs({
    allowPositionals: true, options: { output: { type: 'string', short: 'o' }, theme: { type: 'string', default: 'paper' }, lang: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.lang && !LANGUAGES.includes(values.lang)) throw new InputError([say('--lang 只能是 en 或 zh', '--lang must be en or zh')]);
  const language = values.lang ?? systemLanguage();
  say = pick(language);
  if (values.help || !command) return console.log(help());
  if (!['paper', 'classic'].includes(values.theme)) throw new InputError([say('--theme 只能是 paper 或 classic', '--theme must be paper or classic')]);
  const need = (n, usage) => { if (rest.length < n) throw new InputError([`${say('用法：', 'Usage: ')}domain-atlas ${usage}`]); };
  if (command === 'build') { need(1, say('build <目录>...', 'build <dir>...')); return build(rest, values); }
  if (command === 'check') {
    need(1, say('check <目录>...', 'check <dir>...'));
    const projects = rest.map(load), t = pick(projects[0].model.language);
    const bad = projects.map(report).reduce((a, b) => a + b, 0);
    if (bad) process.exitCode = 1;
    return console.log(bad ? t(`\n有 ${bad} 处要改（标 ✗ 的）`, `\n${bad} to fix (marked ✗)`) : t('\n没有问题', '\nNothing to fix'));
  }
  const exists = path => say(`${show(path)} 已经存在，不覆盖`, `${show(path)} already exists, not overwritten`);
  if (command === 'init') {
    need(1, say('init <目录>', 'init <dir>'));
    const [dir] = rest, example = `../examples/${say('order', 'shop')}`;
    if (existsSync(join(dir, 'model.yaml'))) throw new InputError([exists(join(dir, 'model.yaml'))]);
    mkdirSync(dir, { recursive: true });
    cpSync(here(`${example}/GLOSSARY.md`), join(dir, 'GLOSSARY.md'), { force: false });
    writeFileSync(join(dir, 'model.yaml'), read(here(`${example}/model.yaml`)).replace(/(\$schema=).*/, `$1${SCHEMA}`));
    return console.log(say(`已新建 ${show(dir)}。改 model.yaml 和 GLOSSARY.md，然后运行：`, `Created ${show(dir)}. Edit model.yaml and GLOSSARY.md, then run:`) + `\n  domain-atlas build ${show(dir)}`);
  }
  if (command === 'import') {
    need(2, say('import <旧图.svg> <词表.md> -o <目录>', 'import <old.svg> <glossary.md> -o <dir>'));
    const dir = values.output;
    if (!dir) throw new InputError([say('import 要用 -o 指定输出目录', 'import needs an output directory: -o <dir>')]);
    const clash = ['model.yaml', 'layout.yaml', 'GLOSSARY.md'].find(f => existsSync(join(dir, f)));
    if (clash) throw new InputError([exists(join(dir, clash))]);
    const name = read(rest[0]).match(/<text[^>]*>([^<]+?)(?:领域模型)?</)?.[1] ?? basename(resolve(dir));
    const result = importSvg({ svg: read(rest[0]), glossary: read(rest[1]), id: basename(resolve(dir)), name, schema: SCHEMA });
    mkdirSync(dir, { recursive: true });
    for (const [f, text] of [['model.yaml', result.model], ['layout.yaml', result.layout], ['GLOSSARY.md', result.glossary]]) writeFileSync(join(dir, f), text);
    if (result.issues.length) console.log(`${say('没认出来的：', 'Not recognised:')}\n${result.issues.map(s => `  ${s}`).join('\n')}`);
    return console.log(say(`已转成 ${show(dir)}，并把 ${result.added} 个枚举的取值写进了词表副本`, `Converted to ${show(dir)}; added the values of ${result.added} enums to the glossary copy`));
  }
  throw new InputError([`${say(`不认识命令「${command}」`, `Unknown command "${command}"`)}\n\n${help()}`]);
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
