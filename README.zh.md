# domain-atlas

[English](README.md) | 中文

**[官网](https://scdadaguo-ye.github.io/domain-atlas/zh/)** · **[在线演示 →](https://scdadaguo-ye.github.io/domain-atlas/demo/#order)** 不用安装，直接点着看生成出来的图。

用 YAML 描述领域模型，生成**能点击的领域模型图**：点图上任何一个概念，就能看到它的定义、枚举每个取值的意思、约束和关系。

![订单示例](docs/order.svg)

- **图和词表是一体的**：定义写在 `GLOSSARY.md`，图上直接能查；用了禁用叫法、枚举缺释义会提示。
- **只写内容，不管坐标**：框多大、线怎么走由工具算。摆好的位置会存下来，改内容不会打乱排版。
- **结果是一个 HTML 文件**：双击就能开，可以直接发给别人；需要时也能导出 SVG 和 Mermaid。
- **中英文都支持**：图例、网页和提示跟着模型的语言走，关键词两种写法都认。
- **不依赖 AI，也不联网**：同一份 YAML 画出来的图永远一样。想让 AI 代写，装上自带的技能就行。

## 开始用

需要 Node.js 22 以上。

```bash
npm install -g ddd-atlas       # 包名是 ddd-atlas，命令是 domain-atlas

domain-atlas init shop --lang zh   # 新建一个能直接跑的中文例子
domain-atlas build shop            # 生成 shop/dist/shop.html
```

然后改 `shop/model.yaml` 和 `shop/GLOSSARY.md`，再 `build` 一次。在 VS Code 里装 YAML 插件（redhat.vscode-yaml），写的时候会有补全和报错。

文件怎么写，见[格式说明](skills/domain-atlas/references/format.zh.md)。

## 让 AI 来写

安装包自带一个技能（用英文写的，中文项目照样能用），教 AI 从代码和文档里整理模型、写 YAML、自己检查并改对。支持技能目录的工具（Claude Code 等）都能用，软链过去即可：

```bash
ln -s "$(npm root -g)/ddd-atlas/skills/domain-atlas" ~/.claude/skills/domain-atlas
```

然后直接说「把这个项目的订单模块画成领域模型图」。

## 命令

| 命令 | 作用 |
|---|---|
| `domain-atlas init <目录>` | 新建例子 |
| `domain-atlas build <目录>... [-o 输出目录]` | 生成网页；给多个目录就合成一个网页，可以切换领域。要 SVG、Mermaid 就加 `--svg`、`--mermaid` |
| `domain-atlas check <目录>...` | 只检查；有必须改的问题时退出码是 1，可以放进 CI |
| `domain-atlas import <旧图.svg> <词表.md> -o <目录>` | 把早期手画的 SVG 转成 YAML |
| `domain-atlas serve <数据目录>` | 开一个图库，收集所有项目的图，AI 工具也能用 MCP 连上来，见下 |
| `domain-atlas publish <目录>...` | 把图和源文件发布到图库 |
| `domain-atlas pull <项目/图> [-o 目录]` | 从图库取回源文件接着改 |

`build` 可以加 `--theme classic` 换成线框外观。命令行提示默认跟随系统语言，可以用 `--lang zh` 或 `--lang en` 指定。

## 团队图库

很多项目都在画图时，可以把它们收到内网的一台机器上。大家能看图、看和下载源文件、翻历史版本。

```bash
# 在那台机器上：数据就是 ./atlas-data 里的普通文件，不用数据库
# （如果是 git 克隆的代码，先运行一次 npm run build 构建图库页面）
domain-atlas serve ./atlas-data --host 0.0.0.0 --port 8090

# 在项目里：地址只用写一次，之后记在你自己电脑上
domain-atlas publish docs/domain-model --to http://192.168.1.20:8090

# 换台电脑：取回来，改完再发布，写明改了什么
domain-atlas pull my-project/shop
domain-atlas publish shop -m "退款：加了「已拒绝」状态"
```

- 用上图库以后，改动还没推送时，`build` 会提醒你。
- 每次更新都要用 `-m` 写明改了什么，会显示在历史版本里。第一次发布可以不写。
- 别人在你之后更新过，`publish` 会停下来提醒，不会直接盖掉。
- 没有登录：能连上这台机器的人都能看、能发布，所以要放在内网。`publish` 会拒绝公网地址。
- 想公开展示，就 `build` 出 HTML，放到任何能放网页的地方；本仓库用的是 GitHub Pages。

### 接入 AI 工具（MCP）

图库开着，就同时是一个 MCP 服务，地址是 `/mcp`。加进支持 HTTP 方式 MCP 的工具就能用，那台电脑上什么都不用装：

```json
{ "mcpServers": { "domain-atlas": { "type": "http", "url": "http://192.168.1.20:8090/mcp" } } }
```

| 工具 | AI 用它做什么 |
|---|---|
| `search_concepts` | 查一个词在所有模型里是什么意思，用了不该用的叫法也会告诉它该叫什么 |
| `read_diagram` | 读一张图的源文件 |
| `drawing_guide` | 了解文件格式和画图规矩 |
| `check_diagram` | 试一下改动，不保存 |
| `save_diagram` | 存成新版本，拿到网页地址 |

AI 只需要传改动的那几行，每次保存也要写明改了什么。基于旧版本的保存会被拦下，旧版本都留着。源文件在代码仓库里的图，还是在仓库里改；图库用来查，以及存放没有仓库的图。

## 和 Mermaid 有什么不同

Mermaid 是通用画图工具；这里只画领域模型，但懂聚合、枚举、约束和词表，位置也由你定。两者可以一起用：`build --mermaid` 会另外生成一份 Mermaid，贴到 GitHub 之类的地方。

## 参与开发

```bash
git clone https://github.com/scdadaguo-ye/domain-atlas.git
cd domain-atlas && npm install
npm test
```

官网在 `site/`：`npm run site` 生成到 `_site/`，里面的图和词条取自 `examples/`。

代码在 `src/`：`model` 读 YAML → `layout` 和 `route` 算位置与走线 → `concepts` 关联词表 → `svg`、`mermaid`、`page/` 输出。`render` 把这几步串起来，命令行和图库共用。`gallery` 是图库服务，`mcp` 是它给 AI 用的接口；图库页面是 `web/` 里的 React 项目（`npm run build` 构建）。颜色和字号都在 `style.mjs`。

连线规则（只走横竖、线头错开、不穿框、不重叠）参考了 diagram-design 技能（MIT）；网页外观参考了 [getdesign.md](https://getdesign.md) 的公开设计分析。

## 许可证

[MIT](LICENSE)
