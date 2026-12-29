import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { relate } from '../src/concepts.mjs';
import { gallery } from '../src/gallery.mjs';
import { parseGlossary } from '../src/glossary.mjs';
import { importSvg } from '../src/import-svg.mjs';
import { arrange, mergeLayout, readLayout } from '../src/layout.mjs';
import { toMermaid } from '../src/mermaid.mjs';
import { readModel } from '../src/model.mjs';
import { Router, hits, segments } from '../src/route.mjs';
import { exportSvg, interactiveSvg } from '../src/svg.mjs';

const file = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const ORDER = file('../examples/order/model.yaml'), WORDS = file('../examples/order/GLOSSARY.md');
const draw = (layout = {}, yaml = ORDER, words = WORDS) => arrange(readModel(yaml), layout, parseGlossary(words));
const explain = (yaml = ORDER, words = WORDS) => { const g = parseGlossary(words); return relate(arrange(readModel(yaml), {}, g), g); };
const problems = yaml => { try { readModel(yaml); return []; } catch (e) { return e.problems; } };
const box = (scene, name) => scene.boxes.find(b => b.name === name);
const plain = segs => segs.map(s => s[0]).join('');
const SHOP = file('../examples/shop/model.yaml'), SHOP_WORDS = file('../examples/shop/GLOSSARY.md');
const HAN = /\p{Script=Han}/u;

test('写错了会指出第几行、像是想写什么', () => {
  assert.match(problems(ORDER.replace('组合: [订单, 订单行]', '组合: [订单, 订单航]'))[0], /^model\.yaml:\d+ 类「订单航」不存在，是不是「订单行」？$/);
  assert.match(problems(ORDER.replace('kind: entity', 'kind: entiti'))[0], /model\.yaml:15 kind 不认识「entiti」，是不是「entity」？/);
  assert.match(problems(ORDER.replace('rules:', 'rule:'))[0], /不认识「rule」，是不是「rules」？/);
  assert.match(problems(ORDER.replace('基数: [1, 1..*]', '基数: [1]'))[0], /2 个类，写了 1 个基数/);
  assert.match(problems(ORDER.replace('    订单行:', '    订单:'))[0], /model\.yaml:14 同一层里有重复的名称/);
  assert.match(problems(ORDER.replace('aggregate: 订单 ', 'aggregate: 定单 '))[0], /聚合根「定单」不存在/);
  assert.match(problems('name: 甲\ncontexts:\n\t乙:')[0], /model\.yaml:3 .*Tab/);
  assert.equal(problems('contexts: {}').length, 1);
  assert.throws(() => readLayout('classes:\n  订单: { x: 1 }'), /layout\.yaml:2 「订单」缺少数字 y/);
});

test('示例没有任何问题，关系能说成人话', () => {
  const { concepts: c, issues } = explain();
  assert.deepEqual(issues, []);
  assert.deepEqual(c['订单—退款'].say.map(plain), ['每个 订单 对应 任意多个 退款', '每个 退款 对应 恰好 1 个 订单']);
  assert.deepEqual(c['支付网关—退款'].say.map(plain), ['退款 → 支付网关']);
});

test('同名的枚举值按所属的类区分', () => {
  const { concepts: c } = explain();
  assert.equal(c['订单'].rules[1].find(s => s[0] === '已关闭')[1], '订单状态=已关闭');
  assert.equal(c['退款'].rules[0].find(s => s[0] === '已支付')[1], '订单状态=已支付');
  assert.equal(c['退款'].rules[1].find(s => s[0] === '待审核')[1], '退款状态=待审核');
});

test('用了禁用叫法、枚举没有释义会报出来', () => {
  const of = (yaml, kind, words) => explain(yaml, words).issues.filter(i => i.kind === kind).map(i => i.text);
  assert.equal(of(ORDER.replace('至少有一个订单行', '购买单据至少一行'), '用了禁用叫法').length, 1);
  assert.deepEqual(of(ORDER.replace('流水号: String', '渠道: 微信 | 银行卡'), '枚举没有释义'), ['支付网关.渠道：微信、银行卡']);
  assert.deepEqual(of(ORDER, '枚举没有字段在用', `${WORDS}\n**颜色**：\n- 红：红色\n- 蓝：蓝色\n`), ['颜色']);
});

test('加字段后框变高，保存过的线跟着走，别的不动', () => {
  const saved = { classes: { 甲: { x: 0, y: 100 }, 乙: { x: 0, y: 400 } }, relations: { '甲—乙': { lines: [[[80, 168], [80, 400]]], labels: { name: [5, 300] } } } };
  const yaml = n => `name: 测\ncontexts:\n  上下文:\n    甲:\n      kind: entity\n      fields: { ${Array.from({ length: n }, (_, i) => `f${i}: int`).join(', ')} }\n    乙:\n      kind: entity\nrelations:\n  - { 组合: [甲, 乙], 名称: 含 }`;
  const words = '**甲**：\n甲\n';
  const before = draw(saved, yaml(1), words), after = draw(saved, yaml(4), words);
  assert.deepEqual(before.rels[0].lines, [[[80, 168], [80, 400]]]);
  assert.deepEqual(before.rels[0].spots[0].at, [5, 300]);
  assert.deepEqual(after.rels[0].lines, [[[80, 222], [80, 400]]]);
  assert.notDeepEqual(after.rels[0].spots[0].at, [5, 300]); // 线动了，记下的文字位置作废
  assert.deepEqual([box(after, '乙').x, box(after, '乙').y, after.notices.length], [0, 400, 0]);
  const moved = draw({ ...saved, classes: { ...saved.classes, 乙: { x: 600, y: 400 } } }, yaml(1), words);
  assert.match(moved.notices[0], /已自动重走/);
  assert.ok(Math.abs(moved.rels[0].lines[0].at(-1)[0] - 600) <= 160);
});

test('新加的类自动找空位，位置并进原文件，注释还在', () => {
  const first = draw(), text = mergeLayout('', first.fresh);
  assert.deepEqual(draw(readLayout(text)).fresh, { classes: {}, rules: {} }); // 存下来以后就不再变
  const kept = text.replace('classes:', '# 手工调过\nclasses:');
  const yaml = ORDER.replace('  售后（支撑域）:', '    发票:\n      kind: entity\n      fields: { 抬头: String }\n  售后（支撑域）:');
  const second = draw(readLayout(kept), yaml);
  assert.deepEqual(Object.keys(second.fresh.classes), ['发票']);
  assert.deepEqual(second.crowding, []);
  for (const b of first.boxes.filter(b => !b.isEnum)) assert.deepEqual([box(second, b.name).x, box(second, b.name).y], [b.x, b.y]);
  const merged = mergeLayout(kept, second.fresh);
  assert.match(merged, /# 手工调过/);
  assert.match(merged, /发票: \{ x: \d+, y: \d+ \}/);
});

test('不是成员的新类不会摆进别人的聚合框，摆进去了会报', () => {
  const at = draw().fresh, plus = extra => ORDER.replace('  售后（支撑域）:', `    预约:\n      kind: aggregate root\n${extra}  售后（支撑域）:`);
  const scene = draw(at, plus('      rules: [一单一约]\n'));
  assert.deepEqual(scene.crowding, []);
  const { x, y } = at.classes.订单行;
  const wrong = draw({ ...at, classes: { ...at.classes, 预约: { x, y: y + 130 } } }, plus(''));
  assert.ok(wrong.crowding.includes('「预约」落进了「聚合：订单」的框，但不是它的成员'));
});

test('框叠在一起会提示；改名后提示位置文件里的旧名字', () => {
  const at = draw().fresh.classes;
  assert.ok(draw({ classes: { ...at, 订单行: at.订单 } }).crowding.some(s => /「订单」和「订单行」重叠/.test(s)));
  assert.match(draw({ classes: { 定单: { x: 0, y: 0 } } }).notices[0], /「定单」在模型里没有，是不是「订单」？/);
});

test('走线只走横竖，不穿框，不和别的线重叠', () => {
  let seed = 7;
  const random = n => (seed = seed * 48271 % 2147483647) % n;
  for (let round = 0; round < 12; round++) {
    const boxes = Array.from({ length: 16 }, (_, i) => ({ x: (i % 4) * 330 + random(60), y: Math.floor(i / 4) * 260 + random(50), w: 140 + random(80), h: 70 + random(90) }));
    const router = new Router(boxes), laid = [];
    for (let k = 0; k < 14; k++) {
      const a = random(16), b = (a + 1 + random(15)) % 16, found = router.connect(boxes[a], boxes[b], { owner: k });
      if (!found) continue;
      router.add(k, [found.line]);
      const segs = segments(found.line);
      for (const s of segs) {
        assert.ok(s[0][0] === s[1][0] || s[0][1] === s[1][1]);
        boxes.forEach((o, i) => { if (i !== a && i !== b) assert.ok(!hits(s, o), `第 ${round} 轮第 ${k} 条线穿过了框`); });
        for (const t of laid) {
          const i = s[0][0] === s[1][0] ? 0 : 1, j = 1 - i;
          if (t[0][i] !== t[1][i] || t[0][i] !== s[0][i]) continue;
          const shared = Math.min(Math.max(s[0][j], s[1][j]), Math.max(t[0][j], t[1][j])) - Math.max(Math.min(s[0][j], s[1][j]), Math.min(t[0][j], t[1][j]));
          assert.ok(shared <= 0, `第 ${round} 轮第 ${k} 条线和别的线重叠了`);
        }
      }
      laid.push(...segs);
    }
    assert.ok(laid.length > 14);
  }
});

test('导出的 SVG 能原样导入回来', () => {
  const model = readModel(ORDER), scene = draw(), bare = WORDS.replace(/^- .*\n/gm, '');
  const back = importSvg({ svg: exportSvg(scene, model), glossary: bare, id: 'order', name: '订单' });
  assert.deepEqual(back.issues, []);
  const again = readModel(back.model), shape = m => m.classes.map(c => [c.name, c.kind, c.context, c.aggregate, c.fields.map(f => [f.label, f.type]), c.rules]).sort();
  assert.deepEqual(shape(again), shape(model));
  const links = m => m.relations.map(r => [r.kind, r.ends.map(e => [e.name, e.mult]), r.label]).sort();
  assert.deepEqual(links(again), links(model));
  const redrawn = arrange(again, readLayout(back.layout), parseGlossary(back.glossary));
  for (const b of scene.boxes.filter(b => !b.isEnum)) assert.deepEqual([box(redrawn, b.name).x, box(redrawn, b.name).y, box(redrawn, b.name).h], [b.x, b.y, b.h]);
  assert.deepEqual(redrawn.rels.map(r => r.lines).sort(), scene.rels.map(r => r.lines).sort());
});

test('文字里的尖括号不会变成标签', () => {
  const yaml = ORDER.replace('流水号: String', '明细: List<script>'), g = parseGlossary(WORDS), scene = arrange(readModel(yaml), {}, g);
  assert.ok(!interactiveSvg(scene, relate(scene, g).paint).svg.includes('<script>'));
  assert.ok(!exportSvg(scene, readModel(yaml)).includes('<script>'));
});

test('Mermaid 导出带上类型、基数和约束', () => {
  const out = toMermaid(readModel(ORDER), parseGlossary(WORDS));
  assert.match(out, /^classDiagram\n/);
  assert.match(out, /C1 "1" \*-- "1\.\.\*" C2/);
  assert.match(out, /<<aggregate root>>/);
  assert.match(out, /状态 : 待支付 \| 已支付 \| 已关闭/);
});

test('英文模型：图、概念、提示里没有一个汉字', () => {
  const g = parseGlossary(SHOP_WORDS), model = readModel(SHOP), scene = arrange(model, {}, g), info = relate(scene, g);
  assert.deepEqual(info.issues, []);
  assert.ok(!HAN.test(exportSvg(scene, model)));
  assert.ok(!HAN.test(JSON.stringify({ ...info, paint: null, concepts: Object.values(info.concepts), owners: null })));
  assert.deepEqual(info.concepts['Order—OrderLine'].say.map(plain), ['Each Order contains at least one OrderLine', 'Each OrderLine belongs to exactly one Order']);
  assert.match(problems(SHOP.replace('[Order, OrderLine]', '[Order, OrderLin]'))[0], /^model\.yaml:\d+ class "OrderLin" does not exist, did you mean "OrderLine"\?$/);
  assert.match(problems(SHOP.replace('multiplicity: [1, 1..*]', 'multiplicty: [1, 1..*]'))[0], /unknown key "multiplicty" in a relation, did you mean "multiplicity"\?/);
});

test('中英文关键词和冒号都认，语言可以指定', () => {
  const mixed = SHOP.replace('composition: [Order, OrderLine], multiplicity', '组合: [Order, OrderLine], 基数');
  assert.deepEqual(readModel(mixed).relations.map(r => ({ ...r, line: 0 })), readModel(SHOP).relations.map(r => ({ ...r, line: 0 })));
  assert.deepEqual([SHOP, mixed, ORDER, `language: zh\n${SHOP}`, `language: en\n${ORDER}`].map(s => readModel(s).language), ['en', 'en', 'zh', 'zh', 'en']);
  assert.match(problems(`language: fr\n${SHOP}`)[0], /language must be en or zh/);
  const strip = md => parseGlossary(md).sections.map(s => s.terms);
  assert.deepEqual(strip(SHOP_WORDS.replace(/^(\*\*.+\*\*|- \w+): ?/gm, '$1：')), strip(SHOP_WORDS));
  const [term] = strip('**Order** (Refund):\nfirst line\nsecond line\n_Avoid_: cart (web, app), deal\n')[0];
  assert.deepEqual([term.only, term.def, term.avoid], ['Refund', 'first line second line', [{ word: 'cart', why: 'web, app' }, { word: 'deal', why: undefined }]]);
});

test('英文按整个单词认，折行不丢空格', () => {
  const rule = 'Reorders are not Orders, and a cartridge is not a cart, however long this sentence gets before it wraps';
  const { concepts: c, issues } = explain(SHOP.replace('Has at least one OrderLine', rule), SHOP_WORDS.replace('purchase slip', 'cart'));
  assert.equal(plain(c.Order.rules[0]), rule);
  assert.deepEqual(c.Order.rules[0].filter(s => s[1]), [['Orders', 'Order']]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].text, /^"cart" should be "Order"/);
});

test('图库：发布、取回、冲突、历史版本，且只连内网', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'gallery-')), cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  // 页面本身由 web/ 构建，这里放个最小的替身，只测服务端
  const web = join(temp, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<html lang="zh-CN"><head><title>x</title></head></html>');
  writeFileSync(join(web, 'assets', 'app-1.js'), 'run()');
  assert.throws(() => gallery(join(temp, 'data'), zh => zh, { web: join(temp, 'no-web') }), /还没构建/);
  const server = gallery(join(temp, 'data'), zh => zh, { web });
  await new Promise(done => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const run = (...args) => new Promise(done => {
    execFile(process.execPath, [cli, ...args], { env: { ...process.env, LC_ALL: 'zh_CN.UTF-8', XDG_CONFIG_HOME: join(temp, 'config') } }, (e, stdout, stderr) => done({ code: e?.code ?? 0, out: stdout + stderr }));
  });
  const page = async path => { const res = await fetch(origin + path); return { status: res.status, headers: res.headers, text: await res.text() }; };
  const edit = (dir, from, to) => writeFileSync(join(dir, 'model.yaml'), readFileSync(join(dir, 'model.yaml'), 'utf8').replace(from, to));
  const mine = join(temp, 'mine'), other = join(temp, 'other'), copy = join(temp, 'copy');
  cpSync(new URL('../examples/order', import.meta.url), mine, { recursive: true });
  const index = async () => JSON.parse((await page('/data/index.json')).text);
  const shell = await page('/');
  assert.match(shell.text, /<title>领域图库<\/title>/);
  assert.match(shell.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match((await page('/assets/app-1.js')).headers.get('content-type'), /javascript/);
  assert.deepEqual(await index(), []);

  assert.match((await run('publish', mine)).out, /--to/);
  assert.match((await run('publish', mine, '--to', 'http://8.8.8.8')).out, /公网地址，不发布/);
  assert.match((await run('publish', mine, '--to', origin)).out, /--as/); // 不在 git 仓库里
  assert.match((await run('publish', mine, '--to', origin, '--as', '../x')).out, /项目\/图/);
  assert.match((await run('publish', mine, '--to', origin, '--as', '商城/订单')).out, /已发布版本 1/);
  assert.match((await run('publish', mine)).out, /没有变化，还是版本 1/);
  const reminded = async dir => /还没推送到图库/.test((await run('build', dir)).out);
  assert.equal(await reminded(mine), false);

  cpSync(mine, other, { recursive: true });
  edit(other, '至少有一个订单行', '至少要有一个订单行');
  const refused = await run('publish', other, '--as', '商城/订单');
  assert.deepEqual([refused.code, /已经是版本 1/.test(refused.out)], [1, true]);

  assert.match((await run('pull', '商城/订单', '-o', copy)).out, /已取回版本 1/);
  assert.match((await run('pull', '商城/订单', '-o', copy)).out, /已经存在/);
  assert.equal(await reminded(copy), false);
  edit(copy, '已关闭后不能再改', '已关闭后不能再改<b>');
  assert.equal(await reminded(copy), true);
  assert.match((await run('publish', copy)).out, /要写明这次改了什么/);
  assert.match((await run('publish', copy, '-m', '  ')).out, /要写明这次改了什么/);
  assert.match((await run('publish', copy, '-m', '订单：关闭后不能再改')).out, /已发布版本 2/);
  assert.match((await run('publish', copy)).out, /没有变化，还是版本 2/); // 没改就不用写
  assert.equal(await reminded(copy), false);
  edit(mine, 'name: 订单', 'name: 订单中心');
  assert.match((await run('publish', mine)).out, /已经是版本 2/);
  assert.match((await run('publish', mine, '--force', '-m', '改名')).out, /已发布版本 3/);

  const name = `${encodeURIComponent('商城')}/${encodeURIComponent('订单')}`, at = `/data/${name}`;
  const [diagram] = await index();
  assert.deepEqual([diagram.project, diagram.model, diagram.versions.map(v => v.version), diagram.versions[0].name], ['商城', 'mine', [3, 2, 1], '订单中心']);
  assert.deepEqual(diagram.versions.map(v => v.note), ['改名', '订单：关闭后不能再改', '']);
  assert.ok(diagram.concepts.some(c => c.kind === 'box' && c.name === '订单行'));
  assert.ok(diagram.concepts.find(c => c.name === '订单').avoid.includes('购买单据')); // 图库里搜不用的叫法也要找得到
  assert.ok(diagram.versions[0].stats.some(s => s.label === '类' && s.value > 0));
  const drawn = JSON.parse((await page(`${at}/3/index.html`)).text.match(/id="data">([\s\S]*?)<\/script>/)[1])[0];
  assert.deepEqual(diagram.versions[0].size, (drawn.rest ?? drawn.view).slice(2)); // 预览图和网页里的图一样大，打开时才接得上

  // 别人传的内容：网页和图进沙箱，源文件只当纯文本
  const shown = await page(`${at}/2/index.html`);
  assert.match(shown.headers.get('content-security-policy'), /^sandbox/);
  assert.match((await page(`${at}/2/preview.svg`)).headers.get('content-security-policy'), /sandbox$/);
  const source = await page(`${at}/2/model.yaml`);
  assert.match(source.text, /不能再改<b>/);
  assert.match(source.headers.get('content-type'), /^text\/plain/);
  assert.match((await page(`${at}/2/index.html?download`)).headers.get('content-disposition'), /attachment/);

  // 早期版本发出去的地址还能打开
  const moved = async path => (await fetch(origin + path, { redirect: 'manual' })).headers.get('location');
  assert.equal(await moved(`/p/${name}/`), `/#/${name}/open`);
  assert.equal(await moved(`/p/${name}/files?v=2`), `/#/${name}?v=2`);

  for (const bad of ['/data/..%2f..%2fetc/x/1/model.yaml', `${at}/1/meta.json`, `${at}/1/..%2f..%2fmeta.json`, `${at}/9/model.yaml`, `${at}/01/model.yaml`, '/assets/..%2findex.html', '/assets/nope.js', '/p/%2e%2e/config/files', '/nope']) assert.equal((await page(bad)).status, 404, bad);
  assert.equal((await page('/%zz')).status, 400);
  for (const body of ['{', 'null', '{}', '{"info":{},"files":{"model.yaml":"x"}}']) assert.equal((await fetch(`${origin}/api/a/b`, { method: 'PUT', body })).status, 400, body);
  assert.equal((await fetch(`${origin}/api/a/..%2f..%2fb`, { method: 'PUT', body: '{}' })).status, 400);
});

test('MCP：新旧两种客户端都能查概念、改图，冲突和写错时不保存', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'mcp-')), web = join(temp, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<html></html>');
  const server = gallery(join(temp, 'data'), zh => zh, { web, address: 'http://atlas.example:8090' });
  await new Promise(done => { server.listen(0, '127.0.0.1', done); });
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = async (body, headers = {}) => {
    const res = await fetch(`${origin}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, ...(text && JSON.parse(text)) };
  };
  const old = (method, params) => post({ jsonrpc: '2.0', id: 1, method, params });
  const V = 'io.modelcontextprotocol/', NOW = '2026-07-28';
  const modern = (method, params = {}, headers = {}, version = NOW) => post(
    { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: { [`${V}protocolVersion`]: version, [`${V}clientCapabilities`]: {} } } },
    { 'MCP-Protocol-Version': version, 'Mcp-Method': method, ...(params.name && { 'Mcp-Name': params.name }), ...headers });

  assert.equal((await old('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion, '2025-06-18');
  assert.equal((await old('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const listed = (await old('tools/list')).result.tools;
  assert.deepEqual(listed.map(x => x.name), ['search_concepts', 'read_diagram', 'drawing_guide', 'check_diagram', 'save_diagram']);
  const found = (await modern('server/discover')).result;
  assert.deepEqual([found.resultType, found.supportedVersions[0], (await modern('tools/list')).result.tools], ['complete', NOW, listed]);
  // 规范要求的拒绝方式
  const refused = async reply => { const r = await reply; return [r.status, r.error?.code]; };
  assert.deepEqual(await refused(modern('tools/list', {}, {}, '1900-01-01')), [400, -32022]);
  assert.deepEqual(await refused(modern('tools/list', {}, { 'Mcp-Method': 'tools/call' })), [400, -32020]);
  assert.deepEqual(await refused(modern('nope')), [404, -32601]);
  assert.deepEqual(await refused(modern('tools/list', {}, { Origin: 'http://evil.example' })), [403, -32000]);
  assert.deepEqual(await refused(post([])), [400, -32600]);
  assert.equal((await fetch(`${origin}/mcp`)).status, 405);

  const call = async (name, args, way = modern) => { const { result } = await way('tools/call', { name, arguments: args }); return { bad: result.isError, text: result.content[0].text }; };
  const model = readFileSync(new URL('../examples/order/model.yaml', import.meta.url), 'utf8'), glossary = readFileSync(new URL('../examples/order/GLOSSARY.md', import.meta.url), 'utf8');
  const at = { diagram: '商城/订单', author: '小王' };
  assert.match((await call('search_concepts', {})).text, /还没有图/);
  assert.match((await call('save_diagram', { ...at, model })).text, /model 和 glossary 都要给全/);
  const first = await call('save_diagram', { ...at, model, glossary });
  assert.match(first.text, /已保存为版本 1\nhttp:\/\/atlas\.example:8090\/#\//);

  const refund = (await call('search_concepts', { query: '退款状态' }, old)).text;
  for (const part of ['待审核：客户已申请，等客服处理', '商城/订单', '/open?c=']) assert.ok(refund.includes(part), part);
  assert.match((await call('search_concepts', { query: '购买单据' })).text, /「购买单据」是不用的叫法，应该叫「订单」/);
  assert.match((await call('search_concepts', { query: '退款' })).text, /- 状态 : 退款状态\n/);
  assert.match((await call('search_concepts', { query: '没有的词' })).text, /没有找到/);
  assert.match((await call('drawing_guide', { language: 'zh' })).text, /# 格式说明[\s\S]*## How to decide[\s\S]*## Fixing the layout/);

  const layout = (await call('read_diagram', { diagram: at.diagram })).text.split('===== layout.yaml =====')[1];
  assert.match(layout, /订单行: \{ x: \d+/); // 自动摆放的位置存下来了
  const edit = (find, replace, file = 'model.yaml') => ({ edits: [{ file, find, replace }] });
  const field = edit('        商品: 商品编号\n', '        商品: 商品编号\n        单价: Money $& $1\n');
  assert.match((await call('check_diagram', { diagram: at.diagram, ...field })).text, /^订单：类 6/);
  assert.match((await call('save_diagram', { ...at, ...field })).text, /先用 read_diagram/); // 没说基于哪一版
  assert.match((await call('save_diagram', { ...at, ...field, base: 1 })).text, /用 note 写明这次改了什么/);
  assert.match((await call('save_diagram', { ...at, ...field, base: 1, note: '订单行加单价' })).text, /已保存为版本 2/);
  const changed = (await call('read_diagram', { diagram: at.diagram })).text;
  assert.ok(changed.includes('单价: Money $& $1') && changed.endsWith(layout)); // 替换内容原样写入，别的框没动
  assert.match((await call('read_diagram', { diagram: at.diagram, version: 1 })).text, /version 1/);

  for (const [args, why] of [
    [{ ...field, base: 1 }, /现在是版本 2/], [{ ...edit('fields:', 'x'), base: 2 }, /出现了 6 次/], [{ ...edit('', 'x'), base: 2 }, /出现了 0 次/],
    [{ ...edit('组合: [订单, 订单行]', '组合: [订单, 订单航]'), base: 2 }, /订单航.*是不是「订单行」/], [{ diagram: '../x', model, glossary }, /项目\/图/], [{ base: '2' }, /base: expected integer/], [{ nope: 1 }, /unknown argument "nope"/],
  ]) { const r = await call('save_diagram', { ...at, note: 'x', ...args }); assert.deepEqual([r.bad, why.test(r.text)], [true, true], r.text); }
  assert.match((await call('search_concepts', {})).text, /版本 2，小王/); // 上面几次都没存进去
});

test('命令行：新建、生成、检查，且不覆盖已有文件', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'atlas-')), 'shop'), cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'zh_CN.UTF-8', XDG_CONFIG_HOME: join(dir, 'config') } });
  assert.equal(run('init', dir).status, 0);
  const built = run('build', dir);
  assert.deepEqual([built.status, /图库/.test(built.stdout)], [0, false]); // 没配过图库就不提醒
  assert.deepEqual(['dist/shop.html', 'dist/shop.svg', 'dist/shop.mmd', 'layout.yaml'].map(f => existsSync(join(dir, f))), [true, false, false, true]);
  assert.equal(run('build', dir, '--svg', '--mermaid').status, 0);
  for (const f of ['dist/shop.svg', 'dist/shop.mmd']) assert.ok(existsSync(join(dir, f)), f);
  assert.equal(run('check', dir).status, 0);
  const again = run('init', dir);
  assert.deepEqual([again.status, /已经存在/.test(again.stderr)], [1, true]);
  writeFileSync(join(dir, 'model.yaml'), 'name: 甲\ncontexts: [1]');
  const broken = run('check', dir);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /model\.yaml:2 /);
  assert.ok(!/at .*\.mjs/.test(broken.stderr)); // 不甩调用栈给用户
  const other = `${dir}-en`;
  for (const args of [['init', other], ['build', other], ['check', other], ['--help'], ['init', other], ['nope'], ['check', `${dir}-none`]]) {
    const { stdout, stderr } = run(...args, '--lang', 'en');
    assert.ok(stdout + stderr && !HAN.test(stdout + stderr), args.join(' '));
  }
});
