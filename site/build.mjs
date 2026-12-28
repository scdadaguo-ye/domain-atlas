// 生成官网：node site/build.mjs [输出目录]。图、词条和检查结果都由工具从 examples/ 现算，不手抄。
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, webpage } from '../src/cli.mjs';
import { relate } from '../src/concepts.mjs';
import { arrange, readLayout } from '../src/layout.mjs';
import { readModel } from '../src/model.mjs';
import { KINDS } from '../src/style.mjs';
import { escape, exportSvg } from '../src/svg.mjs';
import { pick } from '../src/text.mjs';

const REPO = 'https://github.com/scdadaguo-ye/domain-atlas', HOME = 'https://scdadaguo-ye.github.io/domain-atlas/';
const COLS = [...'ABCDEF'], ROWS = [1, 2, 3, 4];
const here = path => fileURLToPath(new URL(path, import.meta.url));

// ---------- 首屏的图版：图 + 坐标 + 索引 + 词条 ----------

function plate({ model, scene, info: { concepts }, layoutSource, words }, base, t) {
  const drawn = arrange(model, readLayout(layoutSource), words(), { panel: false });
  const left = drawn.view[0], bottom = drawn.view[1] + drawn.view[3];
  const top = Math.min(...drawn.contexts.map(c => c.y)) - 16, right = Math.max(...drawn.contexts.map(c => c.x + c.w)) + 20; // 图例在右边，不要
  const view = [left, top, right - left, bottom - top];
  const cell = (list, at, from, size) => list[Math.floor((at - from) / size * list.length)];

  const items = scene.boxes.map(b => {
    const use = b.uses?.[0], box = drawn.boxes.find(x => x.name === (use?.box ?? b).name);
    const area = use ? { x: box.x, y: box.y + use.el.y - use.box.y - 13, w: box.w, h: 18 } : box; // 枚举指到用它的那个字段
    const col = cell(COLS, area.x + area.w / 2, view[0], view[2]), row = cell(ROWS, area.y + area.h / 2, view[1], view[3]);
    return { key: b.key, area, col, row, c: concepts[b.key] };
  });
  const keys = new Set(items.map(i => i.key));
  const link = (key, body) => `<a href="${base}demo/#${model.id}/${encodeURIComponent(key)}" data-key="${escape(key)}">${body}</a>`;
  const prose = segs => segs.map(([text, ref]) => {
    const to = ref?.split('=')[0]; // 枚举值指到它的枚举
    return keys.has(to) ? link(to, escape(text)) : escape(text);
  }).join('');
  const list = (name, rows) => rows.length ? `<h4>${name}</h4><ul>${rows.map(r => `<li>${prose(r)}</li>`).join('')}</ul>` : '';

  const spots = items.map(({ key, area: a }) => link(key, `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}"/>`).replace('<a ', `<a aria-label="${escape(key)}" `)).join('');
  const svg = exportSvg({ ...drawn, view }, model)
    .replace(/ role="img" aria-labelledby="[^"]*"/, ` role="group" aria-label="${escape(model.title)}"`)
    .replace(/<title.*<\/desc>/, '').replace('</svg>', `${spots}</svg>`);
  const ticks = (kind, list) => `<div class="${kind}" aria-hidden="true">${list.map(x => `<span data-${kind}="${x}">${x}</span>`).join('')}</div>`;

  const index = [...items].sort((a, b) => a.key.localeCompare(b.key, model.language))
    .map(i => `<li>${link(i.key, `<span>${escape(i.key)}</span><i></i><b>${i.col}${i.row}</b>`)}</li>`).join('');
  const entries = items.map(({ key, col, row, c }, i) => `<article data-entry="${escape(key)}" data-at="${col}${row}"${i ? ' hidden' : ''}>
    <h3>${escape(key)}</h3><p class="kind">${escape(t(c.stereoName?.replace(/（.*/, ''), c.stereo.replace(/[«»]/g, '')))}</p>
    ${c.term ? `<p>${prose(c.term.def)}</p>` : `<p>${t('别的团队或公司的系统。', 'A system owned by someone else.')}</p>`}
    ${c.values.length ? `<dl>${c.values.map(v => `<div><dt>${escape(concepts[v].name)}</dt><dd>${prose(concepts[v].def)}</dd></div>`).join('')}</dl>` : ''}
    ${list(t('约束', 'Rules'), c.rules)}${list(t('关系', 'Relations'), c.rels.flatMap(r => concepts[r].say.filter((s, _, all) => all.length === 1 || s.find(x => x[1])[1] === key)))}
    ${c.term?.avoid.length ? `<p class="avoid"><em>${t('不要叫', 'Avoid')}</em> ${c.term.avoid.map(a => escape(a.word)).join(t('、', ', '))}</p>` : ''}
  </article>`).join('');

  return `<figure class="plate wrap">
  <div class="sheet" tabindex="0" role="region" aria-label="${t('示例图', 'Example diagram')}"><div class="map">${ticks('col', COLS)}${ticks('row', ROWS)}${svg}${ticks('row', ROWS)}${ticks('col', COLS)}</div></div>
  <div class="entries" aria-live="polite">${entries}</div>
  <nav class="index" aria-label="${t('索引', 'Index')}"><h2>${t('索引', 'Index')}</h2><ul>${index}</ul></nav>
  <figcaption>${t('自带的订单示例。点图上的框、枚举字段或索引里的词。', 'The bundled shop example. Click a box, an enum field or a word in the index.')} <a href="${base}demo/#${model.id}">${t('打开完整的图', 'Open the full diagram')}</a></figcaption>
</figure>`;
}

// ---------- 其他片段 ----------

let blocks = 0;
const block = (name, text, copy, t) => {
  const id = `code-${++blocks}`;
  const body = name.endsWith('.yaml') ? escape(text).replace(/^(.*\S) +(# .*)\n/gm, '<span class="noted"><span>$1</span><i>$2</i></span>') : escape(text);
  return `<div class="code"><div class="bar"><span>${name}</span>${copy ? copyButton(id, name, t) : ''}</div><pre tabindex="0"><code id="${id}">${body}</code></pre></div>`;
};
const copyButton = (id, what, t) => `<span class="copy"><span role="status"></span><button type="button" data-copy="${id}" aria-label="${t(`复制：${what}`, `Copy: ${what}`)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z"/></svg></button></span>`;

// 示例里第一个上下文的那一段
const firstContext = yaml => {
  const [, second] = [...yaml.matchAll(/^ {2}\S/gm)];
  return yaml.slice(yaml.indexOf('\n') + 1, second.index).trimEnd();
};
const firstSection = md => md.split(/\n(?=## )/).slice(0, 2).join('\n').trim();

// 故意写错两处，看工具怎么说
function mistakes(yaml, p, t) {
  const wrong = yaml.replace(t('至少有一个订单行', 'Has at least one OrderLine'), t('购买单据至少有一行', 'Has at least one item'))
    .replace(t(/^( +)原因:.*$/m, /^( +)reason:.*$/m), t('$&\n$1渠道: 银行卡 | 现金', '$&\n$1channel: Card | Cash'));
  const glossary = p.words(), { issues } = relate(arrange(readModel(wrong), readLayout(p.layoutSource), glossary), glossary);
  if (issues.length !== 2) throw new Error(`官网的检查示例应该正好报 2 处，现在是 ${issues.length} 处`);
  return `$ domain-atlas check ${p.model.id}\n\n${issues.map(i => `· ${i.kind}\n    ${i.text}`).join('\n')}`;
}

const legend = t => Object.entries(KINDS).map(([kind, { tint: [color, alpha], name, note }]) => {
  const [, zh, more] = name.match(/^(.+?)(?:（(.+)）)?$/);
  return `<li><svg viewBox="0 0 56 34" aria-hidden="true"><path d="M.5.5h55v15H.5z" fill="${color}" fill-opacity="${alpha}"/><path d="M.5.5h55v33H.5zM.5 15.5h55"/></svg><span><b>${t(zh, kind)}</b>${t(more ?? '', note)}</span></li>`;
}).join('');

// ---------- 页面 ----------

function page(p, t) {
  const base = t('../', ''), lang = p.model.language, yaml = readFileSync(p.file, 'utf8'), md = readFileSync(p.glossaryFile, 'utf8');
  const doc = `${REPO}/blob/main/`, format = doc + t('skills/domain-atlas/references/format.zh.md', 'skills/domain-atlas/references/format.md');
  const title = t('domain-atlas：用 YAML 生成可点击的领域模型图', 'domain-atlas: clickable domain model diagrams from YAML');
  const intro = t('用 YAML 写模型，用词表写定义。domain-atlas 把图画好，点图上任何一个概念，就能看到它的意思。',
    'Describe your DDD model in YAML and its terms in a glossary. domain-atlas draws the diagram and keeps every definition one click away.');
  const code = (name, text, copy = true) => block(name, text, copy, t);
  return `<!doctype html>
<html lang="${t('zh-CN', 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${intro}">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${intro}"><meta property="og:url" content="${HOME}${t('zh/', '')}">
<link rel="canonical" href="${HOME}${t('zh/', '')}">
<link rel="alternate" hreflang="en" href="${HOME}"><link rel="alternate" hreflang="zh" href="${HOME}zh/"><link rel="alternate" hreflang="x-default" href="${HOME}">
${t('', `<script>/^#(shop|order)(\\/|$)/.test(location.hash) && location.replace('demo/' + location.hash) // the demo used to live here</script>\n`)}<link rel="icon" href="${base}icon.svg">
<link rel="preload" href="${base}fonts/dm-serif-display-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}style.css">
<script type="module" src="${base}main.js"></script>
</head>
<body>
<header class="top">
  <a class="logo" href="./"><img src="${base}icon.svg" alt="" width="22" height="22">domain-atlas</a>
  <nav aria-label="${t('主导航', 'Main')}">
    <a href="${base}demo/#${p.model.id}">${t('演示', 'Demo')}</a>
    <a href="${format}">${t('格式说明', 'Format')}</a>
    <a href="${REPO}">GitHub</a>
    <a href="${t('../', 'zh/')}" lang="${t('en', 'zh-CN')}" hreflang="${t('en', 'zh')}">${t('English', '中文')}</a>
  </nav>
</header>
<main>
<div class="mist">
  <section class="hero wrap">
    <h1>${t('点得开的<br>领域模型图', 'Domain models you can click through')}</h1>
    <div>
      <p>${intro}</p>
      <div class="act">
        <a class="cta" href="${base}demo/#${p.model.id}">${t('打开演示', 'Open the demo')} <span aria-hidden="true">→</span></a>
        <span class="chip"><code id="install">npm install -g ddd-atlas</code>${copyButton('install', t('安装命令', 'install command'), t)}</span>
      </div>
    </div>
  </section>
  ${plate(p, base, t)}
</div>

<section class="wrap">
  <h2>${t('两个文本文件，生成一个网页', 'Two text files in, one web page out')}</h2>
  <div class="pair">${code('model.yaml', firstContext(yaml), false)}${code('GLOSSARY.md', firstSection(md), false)}</div>
  <div class="facts">
    <div><h3>${t('不用管坐标', 'No coordinates to write')}</h3><p>${t('框多大、线怎么走由工具算。摆好的位置会存下来，改内容不会打乱排版。', 'Box sizes and lines are computed. Positions are saved, so editing the model does not reshuffle the diagram.')}</p></div>
    <div><h3>${t('结果是一个 HTML 文件', 'One HTML file')}</h3><p>${t('双击就能开，可以直接发给别人。需要时也能导出 SVG 和 Mermaid。', 'Double-click to open it, or send it to someone. SVG and Mermaid are available on request.')}</p></div>
    <div><h3>${t('不靠 AI，也不联网', 'No AI, no network')}</h3><p>${t('同样的文件，画出来的图永远一样，可以放心提交进仓库。', 'The same files always give the same diagram, so it belongs in your repository.')}</p></div>
  </div>
</section>

<section class="wrap split">
  <div>
    <h2>${t('叫法走样了，它会提醒', 'It notices when the words drift')}</h2>
    <p>${t('在词表里写明哪些叫法不要用，模型里出现了就会指出来。枚举取值没人解释，也会列出来。', 'List the names you don’t want in the glossary, and the check shows where they slipped into the model. Enum values nobody explained are listed too.')}</p>
    <p>${t('这两种只是提醒。真写错了，比如关系指向不存在的类，<code>check</code> 会以 1 退出，可以直接放进 CI。', 'Those two are hints. Real mistakes, such as a relation to a class that doesn’t exist, make <code>check</code> exit with 1, so it works in CI.')}</p>
  </div>
  ${code(t('终端', 'Terminal'), mistakes(yaml, p, t), false)}
</section>

<section class="wrap split">
  <div>
    <h2>${t('只画领域模型', 'It only draws domain models')}</h2>
    <p>${t('Mermaid 什么图都能画。这个只画领域模型，但它懂聚合、枚举、约束和词表，而且东西放哪儿由你定。', 'Mermaid is a general diagram tool. This one knows aggregates, enums, rules and glossaries, and you decide where things go.')}</p>
    <p>${t('两个可以一起用：<code>build --mermaid</code> 会另外写一份 Mermaid，能贴进 GitHub。', 'They work together: <code>build --mermaid</code> also writes a Mermaid file you can paste into GitHub.')}</p>
  </div>
  <div class="legend"><h3>${t('图例', 'Legend')}</h3><ul>${legend(t)}</ul></div>
</section>

<section class="wrap" id="start">
  <h2>${t('画出第一张图', 'Draw your first one')}</h2>
  <ol class="steps">
    <li>${code(t('安装', 'Install'), 'npm install -g ddd-atlas')}<p>${t('需要 Node.js 22 以上。包名是 ddd-atlas，命令是 domain-atlas。', 'Requires Node.js 22 or later. The package is ddd-atlas, the command is domain-atlas.')}</p></li>
    <li>${code(t('新建示例', 'Create the example'), `domain-atlas init shop --lang ${lang}`)}<p>${t('得到 model.yaml 和 GLOSSARY.md，就是上面这张图的源文件。', 'You get model.yaml and GLOSSARY.md, the sources of the diagram above.')}</p></li>
    <li>${code(t('生成网页', 'Build the page'), 'domain-atlas build shop')}<p>${t('打开 shop/dist/shop.html。改完两个文件，再运行一次。', 'Open shop/dist/shop.html. Edit the two files and run it again.')} <a href="${format}">${t('格式说明', 'Format reference')}</a></p></li>
  </ol>
</section>

<section class="wrap split">
  <div>
    <h2>${t('也可以让 AI 来写', 'Or let an agent write it')}</h2>
    <p>${t('安装包自带一个技能，教 AI 从代码和文档里整理模型、写 YAML，再自己检查改对。支持技能目录的工具都能用，比如 Claude Code。', 'The package includes a skill that teaches an agent to work out the model from code and documents, write the YAML, then check and correct it. It works with any tool that supports skill directories, such as Claude Code.')}</p>
  </div>
  <div>
    ${code(t('链接技能', 'Link the skill'), 'ln -s "$(npm root -g)/ddd-atlas/skills/domain-atlas" \\\n  ~/.claude/skills/domain-atlas')}
    <p class="ask">${t('“把订单模块画成领域模型图”', '“Draw the domain model of the order module”')}</p>
  </div>
</section>

<section class="wrap">
  <h2>${t('整个团队共用一个图库', 'One gallery for the whole team')}</h2>
  <div class="pair text">
    <p>${t('项目多了，就把图收到内网的一台机器上。大家能浏览、搜索概念、下载源文件，也能看旧版本。数据是普通文件，不用数据库。', 'With many projects, collect the diagrams on one machine in your private network. Everyone can browse them, search for concepts, download the sources and open older versions. Data is kept as plain files, no database.')}</p>
    <p>${t('图库没有登录，能访问这台机器的人都能看、能发布，所以只放在内网。', 'There is no login: anyone who can reach the machine can view and publish, so keep it in a private network.')} <a href="${doc}${t('README.zh.md', 'README.md')}">${t('怎么搭', 'How to set it up')}</a></p>
  </div>
  <img class="shot" src="${base}gallery-${lang}.webp" width="1200" height="720" loading="lazy" alt="${t('图库里的一张领域模型图，旁边是源文件和版本', 'A domain model in the gallery, next to its source files and versions')}">
</section>
</main>
<footer class="wrap"><p>${t(`domain-atlas 是开源软件，采用 <a href="${doc}LICENSE">MIT 许可证</a>。`, `domain-atlas is open source under the <a href="${doc}LICENSE">MIT license</a>.`)}</p>
<p><a href="${REPO}">GitHub</a> <a href="https://www.npmjs.com/package/ddd-atlas">npm</a> <a href="${REPO}/issues">${t('反馈问题', 'Report a problem')}</a></p></footer>
</body>
</html>
`;
}

export function build(out) {
  const projects = ['shop', 'order'].map(id => load(here(`../examples/${id}`)));
  const save = (name, text) => { mkdirSync(join(out, name, '..'), { recursive: true }); writeFileSync(join(out, name), text); };
  for (const f of ['fonts', 'style.css', 'main.js', 'icon.svg', 'gallery-en.webp', 'gallery-zh.webp']) cpSync(here(f), join(out, f), { recursive: true });
  for (const p of projects) save(p.model.language === 'zh' ? 'zh/index.html' : 'index.html', page(p, pick(p.model.language)));
  // 工具生成的网页本身不带官网链接，只在这里加
  const back = '<a href="../" style="position:fixed;top:12px;left:12px;padding:6px 10px;background:#fff;border:1px solid #ddd;border-radius:6px;font:13px/1.2 system-ui,sans-serif;color:#222;text-decoration:none">← domain-atlas</a>';
  save('demo/index.html', webpage(projects, 'paper').replace('</body>', `${back}</body>`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build(resolve(process.argv[2] ?? '_site'));
