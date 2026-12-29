// 和图库打交道：发布、取回。图库地址和「哪个目录发布到第几版」只记在本机，不写进项目。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { NAME, SOURCES } from './gallery.mjs';
import { InputError } from './model.mjs';

const configFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'domain-atlas.json');
const loadConfig = () => existsSync(configFile()) ? JSON.parse(readFileSync(configFile(), 'utf8')) : {};
function saveConfig(config) {
  mkdirSync(dirname(configFile()), { recursive: true });
  writeFileSync(configFile(), `${JSON.stringify(config, null, 2)}\n`);
}

const digest = files => createHash('sha256').update(JSON.stringify(SOURCES.map(f => files[f]))).digest('hex');
// 用图库的人，改完图还没推送时要提醒；没配过图库的不打扰
export function unpublished(dir, files) {
  const { gallery, published } = loadConfig();
  return Boolean(gallery) && published?.[gallery]?.[dir]?.digest !== digest(files);
}

const PRIVATE = new BlockList();
for (const [net, bits, family] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['100.64.0.0', 10], ['::1', 128, 'ipv6'], ['fc00::', 7, 'ipv6'], ['fe80::', 10, 'ipv6']]) PRIVATE.addSubnet(net, bits, family ?? 'ipv4');

// 只肯连内网地址：填错成公网网站时直接拒绝，公司的图不会传出去
async function address(to, config, t) {
  const text = to ?? config.gallery;
  if (!text) throw new InputError([t('还不知道图库在哪，第一次请加 --to http://内网地址:端口，之后会记住', 'gallery address unknown; pass --to http://host:port once, it is remembered')]);
  let url;
  try { url = new URL(text); } catch { throw new InputError([t(`图库地址不对：${text}`, `bad gallery address: ${text}`)]); }
  if (!/^https?:$/.test(url.protocol)) throw new InputError([t('图库地址要以 http:// 或 https:// 开头', 'the gallery address must start with http:// or https://')]);
  const found = await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true }).catch(() => []);
  if (!found.length) throw new InputError([t(`找不到主机 ${url.hostname}`, `host ${url.hostname} not found`)]);
  if (!found.every(a => PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) throw new InputError([t(`${url.hostname} 是公网地址，不发布。图库只能放在内网`, `${url.hostname} is a public address; refusing. The gallery must be on a private network`)]);
  return url.origin;
}

async function call(origin, name, t, options) {
  let res;
  // 不跟随跳转，免得内容被转到别处
  try { res = await fetch(`${origin}/api/${name.split('/').map(encodeURIComponent).join('/')}`, { redirect: 'error', ...options }); } catch (e) {
    throw new InputError([t(`连不上图库 ${origin}：${e.cause?.message || e.cause?.code || e.message}`, `cannot reach the gallery ${origin}: ${e.cause?.message || e.cause?.code || e.message}`)]);
  }
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  return { status: res.status, body };
}

const git = (dir, ...args) => { try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
// 项目名优先看远程仓库：同一个仓库的多个工作目录，名字才一致
const projectOf = dir => (git(dir, 'remote', 'get-url', 'origin') || git(dir, 'rev-parse', '--show-toplevel')).split(/[/:\\]/).pop().replace(/\.git$/, '');

function checkName(name, t) {
  const parts = name.split('/');
  if (parts.length !== 2 || !parts.every(p => NAME.test(p))) throw new InputError([t(`图库里的名称要写成「项目/图」，只能有文字、数字、点、横线和下划线，现在是「${name}」`, `the gallery name must be "project/diagram" using letters, digits, dots, dashes and underscores, got "${name}"`)]);
  return name;
}

export async function publish({ dir, id, info, files }, { to, as, force, message }, t) {
  const config = loadConfig(), origin = await address(to, config, t);
  const known = config.published?.[origin]?.[dir], project = as || known ? '' : projectOf(dir);
  if (!as && !known && !project) throw new InputError([t('这个目录不在 git 仓库里，请用 --as 项目/图 起个名字', 'this directory is not in a git repository; name it with --as project/diagram')]);
  const name = checkName(as ?? known?.name ?? `${project}/${id}`, t);
  const author = git(dir, 'config', 'user.name') || userInfo().username;
  const { status, body } = await call(origin, name, t, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base: known?.name === name ? known.version : undefined, force, info: { ...info, author, note: message }, files }),
  });
  if (status === 409) throw new InputError([t(
    `图库里的 ${name} 已经是版本 ${body.version}（${body.author}，${body.time.slice(0, 10)}），你本地不是从它改来的。\n先取回来对比：domain-atlas pull ${name} -o <临时目录>\n合并好以后，加 --force 再发布（旧版本会保留）`,
    `${name} in the gallery is at version ${body.version} (${body.author}, ${body.time.slice(0, 10)}), and your copy is not based on it.\nFetch it to compare: domain-atlas pull ${name} -o <temporary dir>\nAfter merging, publish again with --force (old versions are kept)`)]);
  if (status !== 200) throw new InputError([t(`发布失败：${body.error}`, `publishing failed: ${body.error}`)]);
  remember(config, origin, dir, name, body.version, files);
  return { ...body, url: `${origin}/#/${name.split('/').map(encodeURIComponent).join('/')}` };
}

export async function pull(name, { to, output }, t) {
  checkName(name, t);
  const config = loadConfig(), origin = await address(to, config, t), dir = resolve(output ?? name.split('/')[1]);
  const clash = SOURCES.find(f => existsSync(join(dir, f)));
  if (clash) throw new InputError([t(`${join(dir, clash)} 已经存在，不覆盖；用 -o 换个目录`, `${join(dir, clash)} already exists, not overwritten; choose another directory with -o`)]);
  const { status, body } = await call(origin, name, t);
  if (status === 404) throw new InputError([t(`图库里没有 ${name}`, `${name} is not in the gallery`)]);
  if (status !== 200) throw new InputError([t(`取回失败：${body.error}`, `fetching failed: ${body.error}`)]);
  mkdirSync(dir, { recursive: true });
  // 词表取回后就在旁边；原来指向别处的，留个记号方便放回项目
  const model = body.files['model.yaml'].replace(/^glossary:[ \t]*(.*)$/m, (_, was) => `glossary: GLOSSARY.md # ${t('原来是', 'was')} ${was}`);
  const files = { ...body.files, 'model.yaml': model };
  for (const f of SOURCES) writeFileSync(join(dir, f), files[f]);
  remember(config, origin, dir, name, body.version, files);
  return { dir, version: body.version };
}

function remember(config, origin, dir, name, version, files) {
  config.gallery = origin;
  ((config.published ??= {})[origin] ??= {})[dir] = { name, version, digest: digest(files) };
  saveConfig(config);
}
