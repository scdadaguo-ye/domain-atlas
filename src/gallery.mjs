// 图库：收集各项目发布上来的图和源文件，给内网浏览。只用 Node 自带模块，数据就是硬盘上的目录：
// <数据目录>/<项目>/<图>/<版本号>/{meta.json, 各文件}。每次发布都是新目录，旧版本不动。
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { escape } from './svg.mjs';

export const SOURCES = ['model.yaml', 'GLOSSARY.md', 'layout.yaml'];
const FILES = [...SOURCES, 'index.html', 'preview.svg'];
export const NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u; // 会变成目录名，不能含斜杠，也不能以点开头
const LIMIT = 20 * 1024 * 1024;
const css = name => readFileSync(new URL(`page/${name}.css`, import.meta.url), 'utf8');

class Refused extends Error {
  constructor(status, message, more) { super(message); Object.assign(this, { status, more }); }
}

export function gallery(root, t) {
  const styles = css('gallery'), viewer = css('gallery-viewer');
  const folders = path => existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : [];
  const versions = (project, id) => folders(join(root, project, id)).filter(n => /^\d+$/.test(n)).map(Number).sort((a, b) => b - a);
  const file = (project, id, version, name) => join(root, project, id, String(version), name);
  const meta = (project, id, version) => ({ project, id, version, ...JSON.parse(readFileSync(file(project, id, version, 'meta.json'), 'utf8')) });
  const newest = (project, id) => { const [v] = versions(project, id); return v && meta(project, id, v); };
  const all = () => folders(root).filter(p => NAME.test(p)).flatMap(p => folders(join(root, p)).filter(id => NAME.test(id)).map(id => newest(p, id)))
    .filter(Boolean).sort((a, b) => b.time.localeCompare(a.time));

  // 读版本、比较、写入之间没有 await，两个人同时发布也不会写成同一个版本
  function store(project, id, { base, force, info, files } = {}) {
    if (!info || !files || FILES.some(f => typeof files[f] !== 'string')) throw new Refused(400, t('发布的内容不完整', 'incomplete upload'));
    const last = newest(project, id);
    if (last && FILES.every(f => readFileSync(file(project, id, last.version, f), 'utf8') === files[f])) return { version: last.version, unchanged: true };
    if (last && !force && base !== last.version) throw new Refused(409, 'conflict', { version: last.version, author: last.author, time: last.time });
    const version = (last?.version ?? 0) + 1, dir = join(root, project, id), temp = join(dir, `.${randomUUID()}`);
    mkdirSync(temp, { recursive: true });
    for (const f of FILES) writeFileSync(join(temp, f), files[f]);
    const text = key => String(info[key] ?? '').slice(0, 2000);
    writeFileSync(join(temp, 'meta.json'), JSON.stringify({ name: text('name'), intro: text('intro'), summary: text('summary'), author: text('author'), time: new Date().toISOString() }));
    renameSync(temp, join(dir, String(version)));
    return { version };
  }

  // ---------- 页面 ----------

  const when = time => new Date(time).toLocaleString('sv-SE').slice(0, 16);
  const url = (m, rest = '', version) => `/p/${encodeURIComponent(m.project)}/${encodeURIComponent(m.id)}/${rest}${version ? `?v=${version}` : ''}`;
  const title = t('领域图库', 'Domain gallery');
  const nav = `<nav class="bar" aria-label="${t('位置', 'Breadcrumb')}"><a href="/">${title}</a></nav>`;
  const page = (name, body) => `<!doctype html>
<html lang="${t('zh-CN', 'en')}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(name)}</title><style>${styles}</style></head>
<body>${body}</body>
</html>`;

  function home() {
    const list = all(), projects = new Set(list.map(m => m.project)).size;
    const header = `<header class="head"><h1>${title}</h1><p>${list.length ? t(`${projects} 个项目，${list.length} 张图`, `Projects: ${projects}, diagrams: ${list.length}`) : t('还没有图', 'Nothing here yet')}</p></header>`;
    const hidden = m => `<span class="sr">${t('：', ': ')}${escape(m.name)}</span>`; // 每块的按钮字都一样，读屏时要能分清
    const tile = m => `<article class="tile">
<hgroup><p>${escape(m.project)}</p><h2>${escape(m.name)}</h2></hgroup>
<div class="about"><p>${escape(m.intro || m.summary)}</p><small>${when(m.time)} · ${escape(m.author)}</small></div>
<footer><a class="pill main" href="${url(m)}">${t('打开图', 'Open diagram')}${hidden(m)}</a><a class="pill" href="${url(m, 'files')}">${t('源文件和历史', 'Files and history')}${hidden(m)}</a></footer>
<a href="${url(m)}" tabindex="-1" aria-hidden="true"><img src="${url(m, 'preview.svg', m.version)}" alt="" loading="lazy"></a>
</article>`;
    return page(title, header + (list.length ? `<main class="tiles">${list.map(tile).join('')}</main>`
      : `<main class="empty"><p>${t('在有 model.yaml 的目录运行下面的命令，图就会出现在这里。', 'Run this in a directory that has a model.yaml, and the diagram shows up here.')}</p><p class="command"><code>domain-atlas publish .</code></p></main>`));
  }

  const ABOUT = {
    'model.yaml': t('类、字段、约束、关系', 'Classes, fields, rules, relations'), 'GLOSSARY.md': t('词表：定义、禁用叫法、枚举释义', 'Glossary: definitions, names to avoid, enum values'),
    'layout.yaml': t('每个框的位置', 'Position of each box'), 'index.html': t('生成的网页，下载后双击就能看', 'Generated page, opens on its own after download'),
  };
  function files(m, latest) {
    const old = m.version !== latest, pinned = old ? m.version : undefined;
    const size = text => `${Math.max(1, Math.round(Buffer.byteLength(text) / 1024))} KB`;
    const row = name => {
      const text = readFileSync(file(m.project, m.id, m.version, name), 'utf8');
      return `<section class="file"><h3>${name}</h3><p>${ABOUT[name]}</p><a href="${url(m, `raw/${name}`, pinned)}" download="${name}">${t('下载', 'Download')}<span> ${size(text)}</span></a>${
        name === 'index.html' ? '' : `<details><summary>${t('查看内容', 'Show content')}</summary><pre tabindex="0">${escape(text)}</pre></details>`}</section>`;
    };
    const history = versions(m.project, m.id).map(v => meta(m.project, m.id, v)).map(h => `<tr${h.version === m.version ? ' aria-current="true"' : ''}>
<th scope="row">${h.version}</th><td>${when(h.time)}<br>${escape(h.author)}</td><td><a href="${url(m, '', h.version === latest ? undefined : h.version)}">${t('图', 'Diagram')}</a> <a href="${url(m, 'files', h.version === latest ? undefined : h.version)}">${t('文件', 'Files')}</a></td></tr>`).join('');
    const header = `${nav}<header class="head">${old ? `<p class="old">${t('旧版本', 'Old version')}</p>` : ''}<h1>${escape(m.name)}</h1>
<p>${escape(m.project)} · ${t(`版本 ${m.version}`, `version ${m.version}`)}</p><a class="pill main" href="${url(m, '', pinned)}">${t('打开图', 'Open diagram')}</a></header>`;
    const specs = m.summary.split(/，|, /).map(s => s.match(/^(.+) (\d+)$/)).filter(Boolean).map(([, what, n]) => `<div><dt>${escape(what)}</dt><dd>${n}</dd></div>`).join('');
    return page(`${m.name} · ${title}`, `${header}<main><dl class="specs">${specs}</dl><div class="split"><div><h2>${t('源文件', 'Source files')}</h2>${[...SOURCES, 'index.html'].map(row).join('')}</div>
<div><h2>${t('接着改', 'Continue editing')}</h2><p>${t('项目在本地就直接改，改完再发布一次。不在本地，用这条命令取回最新的源文件：', 'Edit the project if you have it, then publish again. Otherwise fetch the latest source files with:')}</p>
<p class="command"><code>domain-atlas pull ${escape(`${m.project}/${m.id}`)}</code></p>
<h2>${t('历史版本', 'History')}</h2><table><thead><tr><th scope="col">${t('版本', 'Version')}</th><th scope="col">${t('发布', 'Published')}</th><th scope="col">${t('查看', 'View')}</th></tr></thead><tbody>${history}</tbody></table></div></div></main>`);
  }

  // 图页面原样保存，显示时才加上图库的外观和顶栏
  function diagram(m, latest) {
    const old = m.version !== latest;
    const bar = `<nav class="gallery-bar"><a href="/">${title}</a><span>${escape(m.project)}</span>${old ? `<a class="old" href="${url(m)}">${t(`这是旧版本 ${m.version}，看最新的`, `Old version ${m.version}, see the latest`)}</a>` : ''}<a href="${url(m, 'files', old ? m.version : undefined)}">${t('源文件和历史', 'Files and history')}</a></nav>`;
    return readFileSync(file(m.project, m.id, m.version, 'index.html'), 'utf8')
      .replace('</head>', () => `<style>${viewer}</style></head>`).replace('<body>', () => `<body>${bar}`);
  }

  // ---------- 请求 ----------

  const PLAIN = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  // 别人上传的网页关进沙箱：能运行自己的脚本，但碰不到这台机器上其他服务的登录状态
  const SANDBOX = 'sandbox allow-scripts allow-popups';
  const html = (body, policy = PLAIN) => ({ type: 'text/html', body, policy });

  function get(path, wanted) {
    if (path.length === 0) return html(home());
    const [area, project, id, view = '', name] = path;
    if (!NAME.test(project ?? '') || !NAME.test(id ?? '')) return;
    const list = versions(project, id), version = wanted ? Number(wanted) : list[0];
    if (!list.includes(version)) return;
    const m = meta(project, id, version), read = f => readFileSync(file(project, id, version, f), 'utf8');
    if (area === 'api' && path.length === 3) return { type: 'application/json', body: JSON.stringify({ version, files: Object.fromEntries(SOURCES.map(f => [f, read(f)])) }) };
    if (area !== 'p') return;
    if (view === '' && path.length === 3) return { redirect: url(m) };
    if (view === '' && path.length === 4) return html(diagram(m, list[0]), SANDBOX);
    if (view === 'files' && path.length === 4) return html(files(m, list[0]));
    if (view === 'preview.svg' && path.length === 4) return { type: 'image/svg+xml', body: read(view), policy: "default-src 'none'; style-src 'unsafe-inline'; sandbox", keep: Boolean(wanted) };
    if (view === 'raw' && path.length === 5 && FILES.includes(name)) return { type: 'text/plain', body: read(name), attach: name };
  }

  async function answer(req) {
    const { pathname, searchParams } = new URL(req.url, 'http://gallery');
    let path;
    try { path = pathname.slice(1).split('/').map(decodeURIComponent); } catch { throw new Refused(400, 'bad address'); }
    if (path.length === 1 && !path[0]) path = [];
    if (req.method === 'GET' || req.method === 'HEAD') {
      const found = get(path, searchParams.get('v'));
      if (found) return found;
      throw new Refused(404, t('没有这个页面', 'not found'));
    }
    const [area, project, id] = path;
    if (req.method !== 'PUT' || area !== 'api' || path.length !== 3) throw new Refused(405, 'not allowed');
    if (!NAME.test(project) || !NAME.test(id)) throw new Refused(400, t('名称里只能有文字、数字、点、横线和下划线', 'names may only contain letters, digits, dots, dashes and underscores'));
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      if ((size += chunk.length) > LIMIT) throw new Refused(413, t('内容太大', 'too large'));
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks)); } catch { throw new Refused(400, 'not JSON'); }
    return { type: 'application/json', body: JSON.stringify(store(project, id, body ?? undefined)) };
  }

  return createServer(async (req, res) => {
    try {
      const { type, body, policy, attach, keep, redirect } = await answer(req);
      if (redirect) return res.writeHead(302, { Location: redirect }).end();
      res.writeHead(200, {
        'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': keep ? 'max-age=31536000, immutable' : 'no-cache',
        ...(policy && { 'Content-Security-Policy': policy }), ...(attach && { 'Content-Disposition': `attachment; filename="${attach}"` }),
      }).end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      const status = e.status ?? 500, message = e instanceof Refused ? e.message : t('服务器出错了', 'server error');
      const api = req.url.startsWith('/api/');
      res.writeHead(status, { 'Content-Type': `${api ? 'application/json' : 'text/html'}; charset=utf-8`, 'Content-Security-Policy': PLAIN, Connection: 'close' })
        .end(api ? JSON.stringify({ error: message, ...e.more }) : page(message, `${nav}<main class="head"><h1>${escape(message)}</h1></main>`));
    }
  });
}
