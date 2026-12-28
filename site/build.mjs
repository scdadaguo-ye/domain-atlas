// 生成官网：node site/build.mjs [输出目录]。图、词条和检查结果都由工具从 examples/ 现算，不手抄。
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from '../src/cli.mjs';
import { relate } from '../src/concepts.mjs';
import { arrange, readLayout } from '../src/layout.mjs';
import { readModel } from '../src/model.mjs';
import { webpage } from '../src/render.mjs';
import { KINDS } from '../src/style.mjs';
import { escape, exportSvg } from '../src/svg.mjs';
import { pick } from '../src/text.mjs';

const REPO = 'https://github.com/scdadaguo-ye/domain-atlas', HOME = 'https://scdadaguo-ye.github.io/domain-atlas/';
const here = path => fileURLToPath(new URL(path, import.meta.url));
const at = i => ` style="--i:${i}"`; // 依次出现时排第几个
// 地址带上内容指纹：内容变了地址就变，浏览器不会拿缓存里的旧样式配新页面
const stamped = name => `${name}?v=${createHash('sha256').update(readFileSync(here(name))).digest('hex').slice(0, 8)}`;

// ---------- 首屏的产品演示：图 + 词条 + 索引 ----------

function plate({ model, scene, info: { concepts }, layoutSource, words }, base, t) {
  const drawn = arrange(model, readLayout(layoutSource), words(), { panel: false });
  const left = drawn.view[0], bottom = drawn.view[1] + drawn.view[3];
  const top = Math.min(...drawn.contexts.map(c => c.y)) - 16, right = Math.max(...drawn.contexts.map(c => c.x + c.w)) + 20; // 图例在右边，不要
  const view = [left, top, right - left, bottom - top];
  const percent = (n, from, size) => +((n - from) / size * 100).toFixed(2);

  const items = scene.boxes.map(b => {
    const use = b.uses?.[0], box = drawn.boxes.find(x => x.name === (use?.box ?? b).name);
    const area = use ? { x: box.x, y: box.y + use.el.y - use.box.y - 13, w: box.w, h: 18 } : box; // 枚举指到用它的那个字段
    const spot = [percent(area.x, view[0], view[2]), percent(area.y, view[1], view[3]), percent(view[0] + area.w, view[0], view[2]), percent(view[1] + area.h, view[1], view[3])];
    return { key: b.key, area, spot: spot.join(' '), c: concepts[b.key] };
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

  const chips = items.map(i => `<li>${link(i.key, escape(i.key))}</li>`).join('');
  const entries = items.map(({ key, spot, c }, i) => `<article data-entry="${escape(key)}" data-spot="${spot}"${i ? ' hidden' : ''}>
    <p class="kind">${escape(t(c.stereoName?.replace(/（.*/, ''), c.stereo.replace(/[«»]/g, '')))}</p><h3>${escape(key)}</h3>
    ${c.term ? `<p>${prose(c.term.def)}</p>` : `<p>${t('别的团队或公司的系统。', 'A system owned by someone else.')}</p>`}
    ${c.values.length ? `<dl>${c.values.map(v => `<div><dt>${escape(concepts[v].name)}</dt><dd>${prose(concepts[v].def)}</dd></div>`).join('')}</dl>` : ''}
    ${list(t('约束', 'Rules'), c.rules)}${list(t('关系', 'Relations'), c.rels.flatMap(r => concepts[r].say.filter((s, _, all) => all.length === 1 || s.find(x => x[1])[1] === key)))}
    ${c.term?.avoid.length ? `<p class="avoid"><em>${t('不要叫', 'Avoid')}</em> ${c.term.avoid.map(a => `<s>${escape(a.word)}</s>`).join(' ')}</p>` : ''}
  </article>`).join('');

  return `<figure class="plate wrap rise"${at(4)}>
  <div class="window">
    <div class="bar"><i></i><i></i><i></i><span>${model.id}.html</span><button type="button" class="play" hidden></button></div>
    <div class="screen">
      <div class="sheet" tabindex="0" role="region" aria-label="${t('示例图', 'Example diagram')}"><div class="map">${svg}<div class="focus" aria-hidden="true"></div><svg class="cursor" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2l12 8.2-5.3 1L13.6 17l-2.6 1.2-2.8-5.8L4 16z"/></svg></div></div>
      <div class="panel"><div class="entries" aria-live="polite">${entries}</div></div>
    </div>
  </div>
  <nav class="index" aria-label="${t('索引', 'Index')}"><ul>${chips}</ul></nav>
  <figcaption>${t('自带的订单示例。点图上的框、枚举字段或上面的词。', 'The bundled shop example. Click a box, an enum field or a word above.')} <a href="${base}demo/#${model.id}">${t('打开完整的图', 'Open the full diagram')}</a></figcaption>
</figure>`;
}

// ---------- 从 YAML 长成图：每个图形记下自己是哪一行写出来的 ----------

function grow({ layoutSource, words }, yaml, md, t) {
  // 示例的第一个上下文，加上两头都在里面的关系。这是一份能单独运行的 model.yaml，右边的图就是拿它算的
  const [, second] = [...yaml.matchAll(/^ {2}\S/gm)], head = yaml.slice(yaml.indexOf('\n') + 1, second.index).trimEnd();
  const names = [...head.matchAll(/^ {4}(\S.*):/gm)].map(m => m[1]);
  const inside = yaml.split('\n').filter(l => /^ {2}- \{/.test(l) && l.match(/\[(.+?)\]/)[1].split(', ').every(n => names.includes(n)));
  const source = `${head}\n\nrelations:\n${inside.join('\n')}`, lines = source.split('\n');
  const model = readModel(source), scene = arrange(model, readLayout(layoutSource), words(), { panel: false });
  const find = (test, from = 0, to = lines.length) => {
    const at = lines.findIndex((l, i) => i >= from && i < to && test(l));
    if (at < 0) throw new Error('官网的动画对不上 YAML 的行');
    return at;
  };

  const first = names[0], enumName = head.match(t(/^ +状态: (\S+)/m, /^ +status: (\S+)/m))[1];
  const term = name => md.split(/\n\n+/).find(b => b.startsWith(`**${name}**`)).trim();
  const glossary = `${term(first)}\n\n${term(enumName)}`, total = lines.length + glossary.split('\n').length;

  const steps = new Map([['c0', () => find(l => /^ {2}\S/.test(l))]]);
  scene.boxes.forEach((b, i) => {
    const from = find(l => l.startsWith(`    ${b.name}:`)), to = names[i + 1] ? find(l => l.startsWith(`    ${names[i + 1]}:`)) : find(l => l === 'relations:');
    const line = start => find(l => l.trim().startsWith(start), from, to);
    steps.set(b.o, s => !s.text ? (s.draw.includes('fill-opacity') ? line('kind:') : from) : s.text === b.name ? from : s.text.startsWith('«') ? line('kind:') : line(`${s.text.split(' : ')[0]}:`));
    for (const n of b.notes) steps.set(n.o, s => line(s.text ? `- ${s.text.replace(/^\{|\}$/g, '')}` : 'rules:'));
  });
  scene.rels.forEach((r, i) => steps.set(r.o, () => find(l => l === inside[i])));

  const mark = (tag, step, more = '') => tag.replace(/<(\w+)/g, `<$1 data-s="${step}"${more}`);
  const shapes = scene.shapes.filter(s => s.o ? steps.has(s.o) : !s.paper && (s.draw?.includes('rx="4"') || s.fill === '#777')).map(s => {
    const step = s.o ? steps.get(s.o)(s) : find(l => l.trim().startsWith('aggregate:'));
    const svg = exportSvg({ shapes: [s], view: [0, 0, 1, 1] }, model).match(/<\/desc>\n([\s\S]*)\n<\/svg>/)[1];
    if (s.draw) return mark(svg, step, /dasharray|fill-opacity|polygon/.test(svg) ? '' : ' class="pen" pathLength="1"');
    // 枚举的取值写在词表里：词表出现之前，图上只有枚举的名字
    const raw = `${s.text.split(' : ')[0]} : ${enumName}`;
    return s.o === scene.boxes[0].o && lines[step].includes(`: ${enumName}`)
      ? mark(svg.replace(/>[^<]*</, `>${escape(raw)}<`), step, ` data-until="${total - 1}"`) + mark(svg, total - 1, ' class="fresh"') : mark(svg, step);
  });
  const [c] = scene.contexts, view = [c.x - 10, c.y - 10, c.w + 20, c.h + 20];
  return `<div class="grow wrap" style="--steps:${total}"><div class="bench">
  ${block('model.yaml', source, false, t)}
  <div class="easel">
    <div class="canvas" tabindex="0" role="region" aria-label="${t('示例图', 'Example diagram')}"><svg viewBox="${view.join(' ')}" font-family="PingFang SC, Microsoft YaHei, sans-serif" role="img" aria-label="${t('由 model.yaml 画出来的图', 'The diagram drawn from this model.yaml')}">${shapes.join('')}</svg></div>
    ${block('GLOSSARY.md', glossary, false, t)}
  </div>
</div></div>`;
}

// ---------- 其他片段 ----------

let blocks = 0;
const block = (name, text, copy, t) => {
  const id = `code-${++blocks}`;
  const line = (raw, i) => {
    const noted = name.endsWith('.yaml') && raw.match(/^(.*\S) +(# .*)$/);
    return noted ? `<span class="line noted"${at(i)}><span>${escape(noted[1])}</span><i>${escape(noted[2])}</i></span>` : `<span class="line"${at(i)}>${escape(raw) || ' '}</span>`;
  };
  return `<div class="code"><div class="bar"><span>${name}</span>${copy ? copyButton(id, name, t) : ''}</div><pre tabindex="0"><code id="${id}">${text.split('\n').map(line).join('')}</code></pre></div>`;
};
const copyButton = (id, what, t) => `<span class="copy"><span role="status"></span><button type="button" data-copy="${id}" aria-label="${t(`复制：${what}`, `Copy: ${what}`)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z"/></svg></button></span>`;

// 故意写错两处，看工具怎么说
function mistakes(yaml, p, t) {
  const wrong = yaml.replace(t('至少有一个订单行', 'Has at least one OrderLine'), t('购买单据至少有一行', 'Has at least one item'))
    .replace(t(/^( +)原因:.*$/m, /^( +)reason:.*$/m), t('$&\n$1渠道: 银行卡 | 现金', '$&\n$1channel: Card | Cash'));
  const glossary = p.words(), { issues } = relate(arrange(readModel(wrong), readLayout(p.layoutSource), glossary), glossary);
  if (issues.length !== 2) throw new Error(`官网的检查示例应该正好报 2 处，现在是 ${issues.length} 处`);
  return `$ domain-atlas check ${p.model.id}\n\n${issues.map(i => `· ${i.kind}\n    ${i.text}`).join('\n')}`;
}

const NOTES = { 'aggregate root': '作为一个整体修改', external: '别的团队或公司的' }; // 图例里没带说明的两种，官网上补一句
const legend = t => Object.entries(KINDS).map(([kind, { tint: [color, alpha], name, note }], i) => {
  const [, zh, more] = name.match(/^(.+?)(?:（(.+)）)?$/);
  return `<li class="card"${at(i)}><svg viewBox="0 0 56 34" aria-hidden="true"><path d="M.5.5h55v15H.5z" fill="${color}" fill-opacity="${alpha}"/><path d="M.5.5h55v33H.5zM.5 15.5h55"/></svg><b>${t(zh, kind)}</b><span>${t(more ?? NOTES[kind], note)}</span></li>`;
}).join('');

// ---------- 页面 ----------

function page(p, t) {
  const base = t('../', ''), lang = p.model.language, yaml = readFileSync(p.file, 'utf8'), md = readFileSync(p.glossaryFile, 'utf8');
  const doc = `${REPO}/blob/main/`, format = doc + t('skills/domain-atlas/references/format.zh.md', 'skills/domain-atlas/references/format.md');
  const title = t('domain-atlas：用 YAML 生成可点击的领域模型图', 'domain-atlas: clickable domain model diagrams from YAML');
  const intro = t('用 YAML 写模型，用词表写定义。domain-atlas 把图画好，点图上任何一个概念，就能看到它的意思。',
    'Describe your DDD model in YAML and its terms in a glossary. domain-atlas draws the diagram and keeps every definition one click away.');
  const code = (name, text, copy = true) => block(name, text, copy, t);
  const head = (eyebrow, h, p = '') => `<header class="head"><p class="eyebrow">${eyebrow}</p><h2>${h}</h2>${p && `<p>${p}</p>`}</header>`;
  const demo = `${base}demo/#${p.model.id}`;
  const fact = (i, h, text) => `<div class="card"${at(i)}><h3>${h}</h3><p>${text}</p></div>`;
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
<link rel="preload" href="${base}fonts/geist.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}${stamped('style.css')}">
<script type="module" src="${base}${stamped('main.js')}"></script>
</head>
<body>
<header class="top">
  <a class="logo" href="./"><img src="${base}icon.svg" alt="" width="22" height="22">domain-atlas</a>
  <nav aria-label="${t('主导航', 'Main')}">
    <a href="${demo}">${t('演示', 'Demo')}</a>
    <a href="${format}">${t('格式说明', 'Format')}</a>
    <a href="${REPO}">GitHub</a>
    <a href="${t('../', 'zh/')}" lang="${t('en', 'zh-CN')}" hreflang="${t('en', 'zh')}">${t('English', '中文')}</a>
  </nav>
</header>
<main>
<div class="stage">
  <section class="hero wrap">
    <p class="badge rise"${at(0)}>${t('开源 · MIT · 不联网也能用', 'Open source · MIT · works offline')}</p>
    <h1 class="rise"${at(1)}>${t('点得开的领域模型图', 'Domain models you can click through')}</h1>
    <p class="lead rise"${at(2)}>${intro}</p>
    <div class="act rise"${at(3)}>
      <a class="button solid" href="${demo}">${t('打开演示', 'Open the demo')} <span aria-hidden="true">→</span></a>
      <span class="chip"><code id="install">npm install -g ddd-atlas</code>${copyButton('install', t('安装命令', 'install command'), t)}</span>
    </div>
  </section>
  ${plate(p, base, t)}
</div>

<section class="wrap" data-reveal>
  ${head(t('怎么用', 'How it works'), t('写一行，图上多一笔', 'Write a line, get a stroke'), t('model.yaml 写有哪些东西、怎么连；GLOSSARY.md 写每个词是什么意思。两个文本文件，生成一个网页。', 'model.yaml says what exists and how it connects. GLOSSARY.md says what each word means. Two text files in, one web page out.'))}
</section>
${grow(p, yaml, md, t)}
<section class="wrap facts" data-reveal>
  <div class="cards three">
    ${fact(0, t('不用管坐标', 'No coordinates to write'), t('框多大、线怎么走由工具算。摆好的位置会存下来，改内容不会打乱排版。', 'Box sizes and lines are computed. Positions are saved, so editing the model does not reshuffle the diagram.'))}
    ${fact(1, t('结果是一个 HTML 文件', 'One HTML file'), t('双击就能开，可以直接发给别人。需要时也能导出 SVG 和 Mermaid。', 'Double-click to open it, or send it to someone. SVG and Mermaid are available on request.'))}
    ${fact(2, t('不靠 AI，也不联网', 'No AI, no network'), t('同样的文件，画出来的图永远一样，可以放心提交进仓库。', 'The same files always give the same diagram, so it belongs in your repository.'))}
  </div>
</section>

<section class="wrap split" data-reveal>
  ${head(t('检查', 'Checks'), t('叫法走样了，它会提醒', 'It notices when the words drift'), t('在词表里写明哪些叫法不要用，模型里出现了就会指出来。枚举取值没人解释，也会列出来。真写错了，比如关系指向不存在的类，<code>check</code> 会以 1 退出，可以直接放进 CI。', 'List the names you don’t want in the glossary, and the check shows where they slipped into the model. Enum values nobody explained are listed too. Real mistakes, such as a relation to a class that doesn’t exist, make <code>check</code> exit with 1, so it works in CI.'))}
  <div class="terminal">${code(t('终端', 'Terminal'), mistakes(yaml, p, t), false)}</div>
</section>

<section class="wrap" data-reveal>
  ${head(t('只做一件事', 'One job'), t('只画领域模型', 'It only draws domain models'), t('Mermaid 什么图都能画。这个只画领域模型，但它懂聚合、枚举、约束和词表，而且东西放哪儿由你定。两个可以一起用：<code>build --mermaid</code> 会另外写一份 Mermaid。', 'Mermaid is a general diagram tool. This one knows aggregates, enums, rules and glossaries, and you decide where things go. They work together: <code>build --mermaid</code> also writes a Mermaid file.'))}
  <ul class="cards legend">${legend(t)}</ul>
</section>

<section class="wrap" id="start" data-reveal>
  ${head(t('开始', 'Get started'), t('画出第一张图', 'Draw your first one'))}
  <ol class="steps">
    <li${at(0)}>${code(t('安装', 'Install'), 'npm install -g ddd-atlas')}<p>${t('需要 Node.js 22 以上。包名是 ddd-atlas，命令是 domain-atlas。', 'Requires Node.js 22 or later. The package is ddd-atlas, the command is domain-atlas.')}</p></li>
    <li${at(1)}>${code(t('新建示例', 'Create the example'), `domain-atlas init shop --lang ${lang}`)}<p>${t('得到 model.yaml 和 GLOSSARY.md，就是上面这张图的源文件。', 'You get model.yaml and GLOSSARY.md, the sources of the diagram above.')}</p></li>
    <li${at(2)}>${code(t('生成网页', 'Build the page'), 'domain-atlas build shop')}<p>${t('打开 shop/dist/shop.html。改完两个文件，再运行一次。', 'Open shop/dist/shop.html. Edit the two files and run it again.')} <a href="${format}">${t('格式说明', 'Format reference')}</a></p></li>
  </ol>
</section>

<section class="wrap split" data-reveal>
  ${head(t('AI 技能', 'Agent skill'), t('也可以让 AI 来写', 'Or let an agent write it'), t('安装包自带一个技能，教 AI 从代码和文档里整理模型、写 YAML，再自己检查改对。支持技能目录的工具都能用，比如 Claude Code。', 'The package includes a skill that teaches an agent to work out the model from code and documents, write the YAML, then check and correct it. It works with any tool that supports skill directories, such as Claude Code.'))}
  <div class="agent">
    <p class="ask">${t('把订单模块画成领域模型图', 'Draw the domain model of the order module')}</p>
    <ol>${[t('读代码和文档', 'Read the code and docs'), t('写 model.yaml 和词表', 'Write model.yaml and the glossary'), t('运行 check，自己改对', 'Run check and fix what it reports'), t('生成网页', 'Build the page')].map((s, i) => `<li${at(i)}>${s}</li>`).join('')}</ol>
    ${code(t('链接技能', 'Link the skill'), 'ln -s "$(npm root -g)/ddd-atlas/skills/domain-atlas" \\\n  ~/.claude/skills/domain-atlas')}
  </div>
</section>

<section class="wrap" data-reveal>
  ${head(t('团队图库', 'Team gallery'), t('整个团队共用一个图库', 'One gallery for the whole team'), t('项目多了，就把图收到内网的一台机器上：浏览、搜索概念、下载源文件、看旧版本。它同时是一个 MCP 服务，AI 工具连上来就能查业务概念、改图。数据是普通文件，不用数据库。', 'With many projects, collect the diagrams on one machine in your private network: browse, search for concepts, download the sources, open older versions. It is also an MCP server, so AI tools can look up business terms and change diagrams. Data is kept as plain files, no database.'))}
  <div class="shot"><img src="${base}${stamped(`gallery-${lang}.webp`)}" width="1200" height="720" loading="lazy" alt="${t('图库里的一张领域模型图，旁边是源文件和版本', 'A domain model in the gallery, next to its source files and versions')}"></div>
  <p class="note">${t('图库没有登录，能访问这台机器的人都能看、能发布，所以只放在内网。', 'There is no login: anyone who can reach the machine can view and publish, so keep it in a private network.')} <a href="${doc}${t('README.zh.md', 'README.md')}">${t('怎么搭', 'How to set it up')}</a></p>
</section>

<section class="wrap end" data-reveal>
  <h2>${t('把脑子里的模型，变成能点开的图', 'Turn the model in your head into one you can click')}</h2>
  <div class="act"><a class="button solid" href="${demo}">${t('打开演示', 'Open the demo')} <span aria-hidden="true">→</span></a><a class="button" href="${REPO}">GitHub</a></div>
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
