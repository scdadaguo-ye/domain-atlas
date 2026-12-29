// 图库的 MCP 接口：AI 查概念、读图、改图。协议只实现工具这一部分，每个请求独立，服务端不记会话。
// 新协议（2026-07-28）每个请求自带版本；旧协议先 initialize 握手。两种客户端都能用。
import { readFileSync } from 'node:fs';
import { InputError, readModel } from './model.mjs';
import { compose, publication, review, settle } from './render.mjs';

const MODERN = '2026-07-28', LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const META = 'io.modelcontextprotocol/';
const own = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const SERVER = { name: 'domain-atlas', version: JSON.parse(own('../package.json')).version };
const FILES = { model: 'model.yaml', glossary: 'GLOSSARY.md', layout: 'layout.yaml' };

class RpcError extends Error {
  constructor(status, code, message, data) { super(message); Object.assign(this, { status, code, data }); }
}

// ---------- 协议 ----------

// tools: [{ name, description, inputSchema, annotations, run(参数) → 文字 }]，run 抛出 InputError 时把原因交给 AI 去改
export function protocol(tools, instructions) {
  const listed = tools.map(({ run, ...tool }) => tool);
  async function call({ name, arguments: args }) {
    const tool = tools.find(x => x.name === name);
    if (!tool) throw new RpcError(200, -32602, `Unknown tool: ${name}`);
    const answer = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });
    try {
      checkArguments(tool.inputSchema, args ?? {});
      return answer(await tool.run(args ?? {}));
    } catch (e) {
      if (e instanceof InputError) return answer(e.message, true);
      throw e;
    }
  }

  function modern(method, params, headers) {
    const meta = params._meta ?? {}, version = meta[`${META}protocolVersion`];
    const name = headers['mcp-name']?.replace(/^=\?base64\?(.*)\?=$/, (_, b) => Buffer.from(b, 'base64').toString());
    if (headers['mcp-protocol-version'] !== version || headers['mcp-method'] !== method || (method === 'tools/call' && name !== params.name)) {
      throw new RpcError(400, -32020, 'Headers MCP-Protocol-Version, Mcp-Method and Mcp-Name must be present and match the body');
    }
    if (version !== MODERN) throw new RpcError(400, -32022, 'Unsupported protocol version', { supported: [MODERN, ...LEGACY], requested: version });
    if (!meta[`${META}clientCapabilities`]) throw new RpcError(400, -32602, `Missing _meta field ${META}clientCapabilities`);
    const done = result => ({ resultType: 'complete', ...result, _meta: { [`${META}serverInfo`]: SERVER } });
    const cached = { ttlMs: 300_000, cacheScope: 'public' };
    if (method === 'server/discover') return done({ supportedVersions: [MODERN, ...LEGACY], capabilities: { tools: {} }, instructions, ...cached });
    if (method === 'tools/list') return done({ tools: listed, ...cached });
    if (method === 'tools/call') return call(params).then(done);
    throw new RpcError(404, -32601, `Method not found: ${method}`);
  }
  function legacy(method, params) {
    if (method === 'initialize') return { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: SERVER, instructions };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: listed };
    if (method === 'tools/call') return call(params);
    throw new RpcError(200, -32601, `Method not found: ${method}`);
  }

  // → { status, body }
  return async function handle(message, headers) {
    // 网页发起的请求一定带 Origin，正经的 MCP 客户端不带。一律拒绝，别的网站就没法借访客的浏览器来改图
    if (headers.origin) return { status: 403, body: { jsonrpc: '2.0', error: { code: -32000, message: 'Requests from web pages are not allowed' } } };
    const { id, method, params = {} } = message ?? {};
    const reply = rest => ({ jsonrpc: '2.0', ...(id !== undefined && { id }), ...rest });
    if (message?.jsonrpc !== '2.0' || typeof method !== 'string' || typeof params !== 'object' || !params) return { status: 400, body: reply({ error: { code: -32600, message: 'Invalid request' } }) };
    if (id === undefined) return { status: 202 };
    try {
      const isModern = params._meta?.[`${META}protocolVersion`] !== undefined || headers['mcp-method'] !== undefined || headers['mcp-protocol-version'] === MODERN;
      return { status: 200, body: reply({ result: await (isModern ? modern : legacy)(method, params, headers) }) };
    } catch (e) {
      if (e instanceof RpcError) return { status: e.status, body: reply({ error: { code: e.code, message: e.message, data: e.data } }) };
      console.error(e);
      return { status: 500, body: reply({ error: { code: -32603, message: 'Internal error' } }) };
    }
  };
}

// 只查用得到的几样：必填、类型、可选值、多余的参数
function checkArguments(schema, value, at = '') {
  const fail = why => { throw new InputError([`${at || 'arguments'}: ${why}`]); };
  const type = Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : value === null ? 'null' : typeof value;
  if (type !== schema.type) fail(`expected ${schema.type}, got ${type}`);
  if (schema.enum && !schema.enum.includes(value)) fail(`must be one of ${schema.enum.join(', ')}`);
  if (type === 'array') value.forEach((v, i) => checkArguments(schema.items, v, `${at}[${i}]`));
  if (type !== 'object') return;
  for (const key of schema.required ?? []) if (value[key] === undefined) fail(`"${key}" is required`);
  for (const [key, v] of Object.entries(value)) {
    if (!Object.hasOwn(schema.properties, key)) fail(`unknown argument "${key}"`);
    checkArguments(schema.properties[key], v, at ? `${at}.${key}` : key);
  }
}

// ---------- 工具 ----------

const plain = segs => (segs ?? []).map(s => s[0]).join('');

// 一个概念写成几行字。c 来自发布上来的网页，字段可能缺
function describe(c, all, t) {
  const named = key => all[key]?.name ?? key, out = [plain(c.term?.def ?? c.def)];
  const list = (title, rows) => { if (rows.length) out.push(`${title}${t('：', ':')}`, ...rows.map(r => `- ${r}`)); };
  if (c.enum) out.push(t(`是「${named(c.enum)}」的取值`, `A value of ${named(c.enum)}`));
  list(t('取值', 'Values'), (c.kind === 'enum' ? c.values ?? [] : []).map(k => `${named(k)}${t('：', ': ')}${plain(all[k]?.def)}`));
  list(t('字段', 'Fields'), (c.kind === 'box' ? c.fields ?? [] : []).map(k => {
    const { label = named(k), type, enum: of } = all[k] ?? {}, shown = plain(type);
    return `${label}${of ? ` : ${named(of)}${shown.match(/\s*\[[^\]]*\]$/)?.[0] ?? ''}` : shown && ` : ${shown}`}`; // 枚举给名字，图上放不下时写的「见枚举释义」对 AI 没用
  }));
  list(t('约束', 'Rules'), (c.rules ?? []).map(plain));
  list(t('关系', 'Relations'), (c.rels ?? []).flatMap(k => (all[k]?.say ?? []).map(plain)));
  if (c.term?.avoid?.length) out.push(`${t('不要叫：', 'Do not call it: ')}${c.term.avoid.map(a => a.word + (a.why ? ` (${a.why})` : '')).join(t('、', ', '))}`);
  return out.filter(Boolean).join('\n');
}

const text = description => ({ type: 'string', description });

// store：图库的存取。list() 全部最新版；read(名称, 版本?) 源文件；concepts(图) 概念；save(名称, 内容) 存新版本
export function diagramTools(store, t) {
  const NAME = text('Name in the gallery, "project/diagram", e.g. "shop-backend/order". Use search_concepts without a query to list existing ones.');
  const CONTENT = {
    diagram: NAME,
    edits: {
      type: 'array', description: 'Small changes to an existing diagram. Preferred over sending whole files. Each "find" must occur exactly once in that file; include enough surrounding lines.',
      items: { type: 'object', required: ['file', 'find', 'replace'], properties: { file: { type: 'string', enum: Object.values(FILES) }, find: text('Exact text to replace, including indentation'), replace: text('New text') } },
    },
    model: text('Whole model.yaml. Needed for a new diagram.'),
    glossary: text('Whole GLOSSARY.md. Needed for a new diagram.'),
    layout: text('Whole layout.yaml. Normally left out: positions are kept, and new boxes find a free spot.'),
  };
  const KINDS = { box: t('类', 'class'), enum: t('枚举', 'enum'), term: t('词条', 'term'), value: t('枚举值', 'enum value') };
  const nameOf = d => `${d.project}/${d.id}`;

  function draft({ diagram, edits = [], ...whole }) {
    const old = store.read(diagram), files = { ...old?.files };
    for (const [key, file] of Object.entries(FILES)) if (whole[key] !== undefined) files[file] = whole[key];
    for (const [i, { file, find, replace }] of edits.entries()) {
      const count = find ? (files[file] ?? '').split(find).length - 1 : 0;
      if (count !== 1) throw new InputError([t(`edits[${i}]：要替换的文字在 ${file} 里出现了 ${count} 次，必须正好 1 次。先用 read_diagram 看原文，多带几行上下文`, `edits[${i}]: "find" occurs ${count} times in ${file}, it must occur exactly once. Check the text with read_diagram and include more surrounding lines`)]);
      files[file] = files[file].replace(find, () => replace);
    }
    const missing = ['model.yaml', 'GLOSSARY.md'].find(f => !files[f]);
    if (missing) throw new InputError([t(`图库里还没有 ${diagram}，新建时 model 和 glossary 都要给全`, `${diagram} is not in the gallery yet; a new diagram needs both model and glossary`)]);
    const model = readModel(files['model.yaml']);
    model.id ??= diagram.split('/')[1];
    const p = compose(model, files['GLOSSARY.md'], files['layout.yaml'] ?? '');
    settle(p);
    return { p, files, old, ...review(p) };
  }

  return [{
    name: 'search_concepts', title: t('查业务概念', 'Search business concepts'),
    description: 'Look up what a business term means across all domain models: definition, enum values, fields, rules, relations, and names to avoid. Also finds a concept by a discouraged name. Call it before writing code or documents that use business terms. Without a query it lists all diagrams.',
    inputSchema: { type: 'object', properties: { query: text('A term, e.g. "Refund" or "退款". Leave out to list diagrams.'), diagram: text('Search only this diagram, "project/diagram"') } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run({ query = '', diagram }) {
      const word = query.trim().toLowerCase(), diagrams = store.list().filter(d => !diagram || nameOf(d) === diagram);
      if (diagram && !diagrams.length) throw new InputError([t(`图库里没有 ${diagram}`, `${diagram} is not in the gallery`)]);
      if (!word) return diagrams.map(d => `${nameOf(d)}${t('：', ': ')}${d.name}${t('。', '. ')}${d.intro}\n  ${t('版本', 'version')} ${d.version}${t('，', ', ')}${d.author}${t('，', ', ')}${d.time.slice(0, 10)}${t('，', ', ')}${store.url(nameOf(d))}`).join('\n') || t('图库里还没有图', 'The gallery is empty');
      const hits = diagrams.flatMap(d => {
        const all = store.concepts(d);
        return Object.entries(all).filter(([, c]) => c && KINDS[c.kind]).map(([key, c]) => {
          const name = String(c.name).toLowerCase(), avoided = c.term?.avoid?.find(a => a.word.toLowerCase() === word);
          const rank = name === word ? 0 : avoided ? 1 : name.startsWith(word) ? 2 : name.includes(word) ? 3 : plain(c.term?.def ?? c.def).toLowerCase().includes(word) ? 4 : -1;
          return { d, key, c, all, avoided, rank: rank + (c.kind === 'value' ? 0.5 : 0) };
        }).filter(h => h.rank >= 0);
      }).sort((a, b) => a.rank - b.rank);
      if (!hits.length) return t(`没有找到「${query}」`, `Nothing found for "${query}"`);
      const full = hits.slice(0, 6), more = hits.slice(6, 40);
      return [
        ...full.map(({ d, key, c, all, avoided }) => `## ${c.name} (${KINDS[c.kind]}${t('，', ', ')}${nameOf(d)})\n${avoided ? `${t(`「${avoided.word}」是不用的叫法，应该叫「${c.name}」`, `"${avoided.word}" is a discouraged name; say "${c.name}"`)}\n` : ''}${describe(c, all, t)}\n${store.url(nameOf(d), key)}`),
        ...(more.length ? [`${t('还有：', 'Also: ')}${more.map(h => h.c.name).join(t('、', ', '))}${hits.length > 40 ? ' …' : ''}`] : []),
      ].join('\n\n');
    },
  }, {
    name: 'read_diagram', title: t('读一张图的源文件', 'Read the source files of a diagram'),
    description: 'Get the source files of a diagram (model.yaml, GLOSSARY.md, layout.yaml) and its version number. Needed before changing it. For the meaning of a single term use search_concepts instead, it is much shorter.',
    inputSchema: { type: 'object', required: ['diagram'], properties: { diagram: NAME, version: { type: 'integer', description: 'An older version; default is the latest' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run({ diagram, version }) {
      const found = store.read(diagram, version);
      if (!found) throw new InputError([t(`图库里没有 ${diagram}${version ? ` 的版本 ${version}` : ''}`, `${diagram}${version ? ` version ${version}` : ''} is not in the gallery`)]);
      return `${diagram}, version ${found.version}\n${store.url(diagram)}\n\n${Object.entries(found.files).map(([f, s]) => `===== ${f} =====\n${s}`).join('\n')}`;
    },
  }, {
    name: 'drawing_guide', title: t('画图规矩和格式', 'File format and modelling rules'),
    description: 'The file format and the modelling rules. Read it once before creating or changing a diagram.',
    inputSchema: { type: 'object', properties: { language: { type: 'string', enum: ['en', 'zh'], description: 'Language of the model you are going to write' } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run({ language = t('zh', 'en') }) {
      const skill = own('../skills/domain-atlas/SKILL.md');
      return `${own(`../skills/domain-atlas/references/format${language === 'zh' ? '.zh' : ''}.md`)}\n\n${skill.slice(skill.indexOf('## How to decide'), skill.indexOf('## The gallery')).trim()}`;
    },
  }, {
    name: 'check_diagram', title: t('检查，不保存', 'Check without saving'),
    description: 'Try a new or changed diagram without saving it. Lines marked ✗ must be fixed before it can be saved; the others are hints about wording and missing explanations.',
    inputSchema: { type: 'object', required: ['diagram'], properties: CONTENT },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: args => draft(args).text,
  }, {
    name: 'save_diagram', title: t('保存并生成网页', 'Save and publish'),
    description: 'Save a new or changed diagram: checks it, draws it, stores it as a new version and returns the address of the web page. Older versions are kept. If the source files of this diagram live in a code repository, change them there instead, or make the same change in both places.',
    inputSchema: { type: 'object', required: ['diagram', 'author'], properties: { ...CONTENT,
      base: { type: 'integer', description: 'Version your change is based on, as reported by read_diagram. Required if the diagram already exists.' },
      note: text('What changed and why, in one or two sentences a colleague understands, e.g. "Refund: added the status Rejected". Shown in the history. Required if the diagram already exists.'),
      author: text('Name of the person you are working for, shown in the history') } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run({ base, author, note, ...args }) {
      const now = store.read(args.diagram);
      if (now && base !== now.version) throw new InputError([base === undefined ? t(`${args.diagram} 已经存在，现在是版本 ${now.version}。先用 read_diagram 读出来，再带上 base 保存`, `${args.diagram} already exists at version ${now.version}. Read it with read_diagram first, then save with "base"`)
        : t(`${args.diagram} 现在是版本 ${now.version}，你是基于版本 ${base} 改的，中间有人更新过。重新读一遍，把改动合进去再保存`, `${args.diagram} is at version ${now.version}, but your change is based on version ${base}. Someone updated it in between: read it again, merge, then save`)]);
      if (now && !note?.trim()) throw new InputError([t('没有保存：用 note 写明这次改了什么，一两句话，会显示在历史版本里', 'Not saved: say what changed in "note", one or two sentences; it is shown in the history')]);
      const { p, files, text: report, bad } = draft(args);
      if (bad) throw new InputError([t(`没有保存，先改掉标 ✗ 的 ${bad} 处：`, `Not saved. Fix what is marked ✗ (${bad}):`), report]);
      const { info, files: all } = publication(p, files);
      const done = store.save(args.diagram, { base, info: { ...info, author, note }, files: all });
      return `${done.unchanged ? t(`没有变化，还是版本 ${done.version}`, `No changes, still version ${done.version}`) : t(`已保存为版本 ${done.version}`, `Saved as version ${done.version}`)}\n${store.url(args.diagram)}\n\n${report}`;
    },
  }];
}

export const INSTRUCTIONS = `A gallery of DDD domain models: diagrams plus a glossary that says what every business term means.
- Before you use a business term in code, documents or answers, look it up with search_concepts and use the names it gives.
- To draw or change a diagram: drawing_guide once, read_diagram for an existing one, then check_diagram until no ✗ is left, then save_diagram. Give the user the address it returns.
- Never invent definitions, enum meanings or rules; if nothing explains them, write that they need confirming and ask.`;
