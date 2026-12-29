// 图库：收集各项目发布上来的图和源文件，给内网浏览。服务端只用 Node 自带模块，数据就是硬盘上的目录：
// <数据目录>/<项目>/<图>/<版本号>/{meta.json, 各文件}。每次发布都是新目录，旧版本不动。
// 页面是 web/ 里的前端构建出来的静态文件，它从 /data/ 读数据。
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INSTRUCTIONS, diagramTools, protocol } from './mcp.mjs';
import { InputError } from './model.mjs';
import { escape } from './svg.mjs';

export const SOURCES = ['model.yaml', 'GLOSSARY.md', 'layout.yaml'];
const FILES = [...SOURCES, 'index.html', 'preview.svg'];
export const NAME = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,79}$/u; // 会变成目录名，不能含斜杠，也不能以点开头
const LIMIT = 20 * 1024 * 1024;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

const stats = summary => String(summary).split(/，|, /).map(s => s.match(/^(.+) (\d+)$/)).filter(Boolean).map(([, label, n]) => ({ label, value: Number(n) }));

// 从发布上来的网页里读出概念，给搜索用。网页是别人传的，读不懂就当没有
function described(page) {
  try {
    const [model] = JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)[1]);
    const concepts = Object.entries(model.concepts).filter(([, c]) => ['box', 'enum', 'term'].includes(c.kind))
      .map(([key, c]) => ({ key, name: String(c.name), kind: c.kind, about: (c.term?.def ?? []).map(s => s[0]).join('').slice(0, 80), avoid: (c.term?.avoid ?? []).map(a => String(a.word)) }));
    return { model: String(model.id), concepts, full: model.concepts };
  } catch { return { model: '', concepts: [], full: {} }; }
}

class Refused extends Error {
  constructor(status, message, more) { super(message); Object.assign(this, { status, more }); }
}

// address：给别人看的网址；不写就按对方访问时用的地址
export function gallery(root, t, { web = fileURLToPath(new URL('../web/dist', import.meta.url)), address } = {}) {
  if (!existsSync(join(web, 'index.html'))) throw new InputError([t('图库页面还没构建，先在工具目录运行：npm run build', 'the gallery page is not built; run this in the tool directory: npm run build')]);
  const site = t('领域图库', 'Domain gallery');
  const shell = readFileSync(join(web, 'index.html'), 'utf8')
    .replace('lang="zh-CN"', `lang="${t('zh-CN', 'en')}"`).replace(/<title>.*<\/title>/, () => `<title>${site}</title>`);
  const assets = new Set(readdirSync(join(web, 'assets'))); // 只发这些名字的文件，地址里拼不出别的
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
    const text = key => String(info[key] ?? '').trim().slice(0, 2000);
    if (last && !text('note')) throw new Refused(400, t('要写明这次改了什么：publish 后面加 -m "改了什么"。没有 -m 的是旧版工具，先升级：npm install -g ddd-atlas', 'say what changed: add -m "what changed" to publish. If -m is unknown, the tool is too old: npm install -g ddd-atlas'));
    const version = (last?.version ?? 0) + 1, dir = join(root, project, id), temp = join(dir, `.${randomUUID()}`);
    mkdirSync(temp, { recursive: true });
    for (const f of FILES) writeFileSync(join(temp, f), files[f]);
    writeFileSync(join(temp, 'meta.json'), JSON.stringify({ name: text('name'), intro: text('intro'), summary: text('summary'), author: text('author'), note: text('note'), time: new Date().toISOString() }));
    renameSync(temp, join(dir, String(version)));
    return { version };
  }

  // ---------- 页面数据 ----------

  const concepts = new Map(); // 版本写下就不变，读一次就够
  const conceptsOf = (project, id, version) => {
    const page = file(project, id, version, 'index.html');
    if (!concepts.has(page)) concepts.set(page, described(readFileSync(page, 'utf8')));
    return concepts.get(page);
  };
  const sizes = new Map();
  const sizeOf = (project, id, version) => { // 图的宽高，前端据此让预览图和真正的图落在同一处
    const picture = file(project, id, version, 'preview.svg');
    if (!sizes.has(picture)) sizes.set(picture, readFileSync(picture, 'utf8').match(/viewBox="\S+ \S+ ([\d.]+) ([\d.]+)"/)?.slice(1).map(Number) ?? [16, 9]);
    return sizes.get(picture);
  };
  const index = () => all().map(({ project, id, version }) => {
    const { model, concepts } = conceptsOf(project, id, version);
    return { project, id, model, concepts, versions: versions(project, id).map(v => meta(project, id, v)).map(m => ({ version: m.version, name: m.name, intro: m.intro, author: m.author, note: m.note, time: m.time, size: sizeOf(project, id, m.version), stats: stats(m.summary) })) };
  });

  // ---------- MCP ----------

  function named(name) {
    const parts = name.split('/');
    if (parts.length !== 2 || !parts.every(p => NAME.test(p))) throw new InputError([t(`图的名称要写成「项目/图」，只能有文字、数字、点、横线和下划线：${name}`, `the diagram name must be "project/diagram" using letters, digits, dots, dashes and underscores: ${name}`)]);
    return parts;
  }
  const mcp = origin => protocol(diagramTools({
    list: all,
    concepts: m => conceptsOf(m.project, m.id, m.version).full,
    url: (name, concept) => `${origin}/#/${name.split('/').map(encodeURIComponent).join('/')}${concept ? `/open?c=${encodeURIComponent(concept)}` : ''}`,
    read(name, version) {
      const [project, id] = named(name), list = versions(project, id), v = version ?? list[0];
      return list.includes(v) ? { version: v, files: Object.fromEntries(SOURCES.map(f => [f, readFileSync(file(project, id, v, f), 'utf8')])) } : undefined;
    },
    save: (name, content) => store(...named(name), content),
  }, t), INSTRUCTIONS);

  // ---------- 请求 ----------

  const PLAIN = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const APP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'";
  // 别人上传的网页和图关进沙箱：能运行自己的脚本，但碰不到这台机器上其他服务的登录状态
  const SANDBOX = 'sandbox allow-scripts allow-popups';
  const PICTURE = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

  function get(path, query) {
    if (path.length === 0) return { type: 'text/html', body: shell, policy: APP };
    const [area, ...rest] = path;
    if (area === 'assets' && rest.length === 1 && assets.has(rest[0])) return { type: TYPES[extname(rest[0])] ?? 'application/octet-stream', body: readFileSync(join(web, 'assets', rest[0])), keep: true };
    if (area === 'data' && rest.length === 1 && rest[0] === 'index.json') return { type: 'application/json', body: JSON.stringify(index()) };
    const [project, id, third, name] = rest;
    if (!NAME.test(project ?? '') || !NAME.test(id ?? '')) return;
    const list = versions(project, id);
    if (!list.length) return;
    const read = (version, f) => readFileSync(file(project, id, version, f), 'utf8');
    if (area === 'api' && rest.length === 2) return { type: 'application/json', body: JSON.stringify({ version: list[0], files: Object.fromEntries(SOURCES.map(f => [f, read(list[0], f)])) }) };
    // 早期版本的地址，别人可能收藏过：/p/项目/图/ 是看图，/p/项目/图/files 是详情
    if (area === 'p' && rest.length === 3 && ['', 'files'].includes(third)) {
      const version = list.includes(Number(query.get('v'))) ? `?v=${Number(query.get('v'))}` : '';
      return { redirect: `/#/${encodeURIComponent(project)}/${encodeURIComponent(id)}${third ? '' : '/open'}${version}` };
    }
    const version = Number(third);
    if (area !== 'data' || rest.length !== 4 || String(version) !== third || !list.includes(version) || !FILES.includes(name)) return;
    const body = read(version, name);
    if (query.has('download')) return { type: 'text/plain', body, attach: name };
    if (name === 'index.html') return { type: 'text/html', body, policy: SANDBOX };
    if (name === 'preview.svg') return { type: 'image/svg+xml', body, policy: PICTURE };
    return { type: 'text/plain', body };
  }

  async function answer(req) {
    const { pathname, searchParams } = new URL(req.url, 'http://gallery');
    let path;
    try { path = pathname.slice(1).split('/').map(decodeURIComponent); } catch { throw new Refused(400, 'bad address'); }
    if (path.length === 1 && !path[0]) path = [];
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (path.length === 1 && path[0] === 'mcp') throw new Refused(405, t('这是给 AI 用的 MCP 地址，把它加进 AI 工具里就行，不用在浏览器打开', 'This is the MCP endpoint for AI tools. Add it to your tool; there is nothing to see in a browser'));
      const found = get(path, searchParams);
      if (found) return found;
      throw new Refused(404, t('没有这个页面', 'not found'));
    }
    const [area, project, id] = path, agent = req.method === 'POST' && area === 'mcp' && path.length === 1;
    if (!agent) {
      if (req.method !== 'PUT' || area !== 'api' || path.length !== 3) throw new Refused(405, 'not allowed');
      if (!NAME.test(project) || !NAME.test(id)) throw new Refused(400, t('名称里只能有文字、数字、点、横线和下划线', 'names may only contain letters, digits, dots, dashes and underscores'));
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      if ((size += chunk.length) > LIMIT) throw new Refused(413, t('内容太大', 'too large'));
      chunks.push(chunk);
    }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks)); } catch { throw new Refused(400, 'not JSON'); }
    if (agent) {
      const { status, body: reply } = await mcp(address ?? `http://${req.headers.host}`)(body, req.headers);
      return { status, type: 'application/json', body: reply && JSON.stringify(reply) };
    }
    return { type: 'application/json', body: JSON.stringify(store(project, id, body ?? undefined)) };
  }

  return createServer(async (req, res) => {
    try {
      const { status = 200, type, body, policy, attach, keep, redirect } = await answer(req);
      if (redirect) return res.writeHead(302, { Location: redirect }).end();
      res.writeHead(status, {
        'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': keep ? 'max-age=31536000, immutable' : 'no-cache',
        ...(policy && { 'Content-Security-Policy': policy }), ...(attach && { 'Content-Disposition': `attachment; filename="${attach}"` }),
      }).end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      const status = e.status ?? 500, message = e instanceof Refused ? e.message : t('服务器出错了', 'server error');
      const api = req.url.startsWith('/api/');
      res.writeHead(status, { 'Content-Type': `${api ? 'application/json' : 'text/html'}; charset=utf-8`, 'Content-Security-Policy': PLAIN, Connection: 'close' })
        .end(api ? JSON.stringify({ error: message, ...e.more }) : `<!doctype html><meta charset="utf-8"><title>${escape(message)}</title><p>${escape(message)} <a href="/">${site}</a></p>`);
    }
  });
}
