# domain-atlas

English | [中文](README.zh.md)

**[Website](https://scdadaguo-ye.github.io/domain-atlas/)** · **[Live demo →](https://scdadaguo-ye.github.io/domain-atlas/demo/#shop)** click around a generated diagram, nothing to install.

Describe a DDD domain model in YAML and get a **clickable domain model diagram**: click any concept to see its definition, what each enum value means, its rules and its relations.

![Shop example](docs/shop.svg)

- **Diagram and glossary are one thing.** Definitions live in `GLOSSARY.md` and are looked up right on the diagram. Discouraged names and undocumented enum values are reported.
- **Write content, not coordinates.** Box sizes and line routing are computed. Positions are saved, so editing the model does not reshuffle the diagram.
- **The result is a single HTML file.** Double-click to open it, or send it to someone. SVG and Mermaid are available on request.
- **English and Chinese.** Legend, web page and messages follow the language of the model.
- **No AI and no network needed.** The same files always give the same diagram. If you want an AI agent to write the YAML, a skill is included.

## Getting started

Requires Node.js 22 or later.

```bash
npm install -g ddd-atlas           # the package is ddd-atlas, the command is domain-atlas

domain-atlas init shop --lang en   # creates the example shown above
domain-atlas build shop            # writes shop/dist/shop.html
```

Then edit `shop/model.yaml` and `shop/GLOSSARY.md` and build again. In VS Code, the YAML extension (redhat.vscode-yaml) gives you completion and error checking as you type.

## What the files look like

`model.yaml`:

```yaml
name: Shop
contexts:
  Ordering:
    Order:
      kind: aggregate root
      fields:
        number: String
        status: OrderStatus        # an enum; its values come from the glossary
        /total: Money              # a leading / means the value is derived
      rules:
        - Cannot change once Closed
    OrderLine:
      kind: entity
      aggregate: Order             # the aggregate root it belongs to
      fields:
        product: ProductId
        quantity: int
relations:
  - { composition: [Order, OrderLine], multiplicity: [1, 1..*] }
```

`GLOSSARY.md`:

```md
# Shop

Selling products to customers.

## Ordering

**Order**:
One purchase made by a customer.
_Avoid_: cart, basket

**OrderLine**:
One product in an order, with its quantity.

**OrderStatus**:
How far the order has progressed.
- Open: not paid yet
- Paid: money received
- Closed: cancelled or completed, final
```

Everything else is in the [format reference](skills/domain-atlas/references/format.md).

## Commands

| Command | What it does |
|---|---|
| `domain-atlas init <dir>` | Create an example |
| `domain-atlas build <dir>... [-o <output dir>]` | Generate the web page; several directories become one page with a domain switcher. Add `--svg` or `--mermaid` for those files too |
| `domain-atlas check <dir>...` | Check only; exits with 1 if something must be fixed, so it works in CI |
| `domain-atlas import <old.svg> <glossary.md> -o <dir>` | Convert an early hand-drawn SVG to YAML (Chinese diagrams only) |
| `domain-atlas serve <data dir>` | Run a gallery for all your diagrams, also usable by AI tools over MCP, see below |
| `domain-atlas publish <dir>...` | Send a diagram and its source files to the gallery |
| `domain-atlas pull <project/diagram> [-o <dir>]` | Fetch the source files back to continue editing |

Add `--theme classic` to `build` for a wireframe look. Messages follow the system language; use `--lang en` or `--lang zh` to choose.

## A gallery for your team

If you draw diagrams in many projects, collect them on one machine in your private network. Everyone there can browse the diagrams, read and download the source files, and look at older versions.

```bash
# on the machine: data is kept as plain files in ./atlas-data, no database
# (from a git clone, run `npm run build` once first to build the gallery pages)
domain-atlas serve ./atlas-data --host 0.0.0.0 --port 8090

# in a project: the address is needed once, then remembered on your computer
domain-atlas publish docs/domain-model --to http://192.168.1.20:8090

# on another computer: fetch, edit, publish again and say what changed
domain-atlas pull my-project/shop
domain-atlas publish shop -m "Refund: added the status Rejected"
```

- Once you use a gallery, `build` reminds you whenever a change has not been published yet.
- Every update needs `-m` with what changed. It is shown next to that version in the history. The first version does not need it.
- If someone published a newer version in the meantime, `publish` stops instead of replacing it.
- There is no login: anyone who can reach the machine can view and publish. Keep it in a private network. `publish` refuses public addresses.
- For a public site, build the page and host the HTML file anywhere, as this repository does with GitHub Pages.

### Connecting AI tools (MCP)

A running gallery is also an MCP server, at `/mcp`. Add it to any tool that supports MCP over HTTP; there is nothing to install on that computer:

```json
{ "mcpServers": { "domain-atlas": { "type": "http", "url": "http://192.168.1.20:8090/mcp" } } }
```

| Tool | What the agent uses it for |
|---|---|
| `search_concepts` | Look up what a term means in all your models, including names you should not use |
| `read_diagram` | Read the source files of a diagram |
| `drawing_guide` | Learn the file format and the modelling rules |
| `check_diagram` | Try a change without saving it |
| `save_diagram` | Save it as a new version and get the address of the web page |

The agent sends only the lines it changes. Each save must say what changed. A save based on an outdated version is refused, and older versions are kept. If the source files of a diagram live in a code repository, keep changing them there; the gallery is for reading, and for diagrams that have no repository.

## Letting an AI agent write it

The package includes a skill that teaches an agent to work out the model from code and documents, write the YAML, then check and correct it. Link it into any tool that supports skill directories, such as Claude Code:

```bash
ln -s "$(npm root -g)/ddd-atlas/skills/domain-atlas" ~/.claude/skills/domain-atlas
```

Then ask for something like "draw the domain model of the order module".

## How is this different from Mermaid?

Mermaid is a general diagram tool. This one only draws domain models, but it understands aggregates, enums, rules and glossaries, and you decide where things go. They work together: `build --mermaid` also writes a Mermaid file you can paste into GitHub.

## Contributing

```bash
git clone https://github.com/scdadaguo-ye/domain-atlas.git
cd domain-atlas && npm install
npm test
```

The website is in `site/`: `npm run site` writes it to `_site/`, with the diagram and definitions taken from `examples/`.

The code is in `src/`: `model` reads the YAML → `layout` and `route` compute positions and lines → `concepts` links the glossary → `svg`, `mermaid` and `page/` write the output. `render` puts these steps together for the command line and the gallery. `gallery` is the gallery server, `mcp` its interface for AI tools; the gallery's pages are a React app in `web/` (`npm run build`). Colours and font sizes are all in `style.mjs`. Messages are written in both languages where they are used: `t('中文', 'English')`. Code comments are in Chinese.

The line-routing rules (horizontal and vertical only, separate attachment points, no crossing boxes, no overlaps) are based on the diagram-design skill (MIT). The page style draws on the public design analyses at [getdesign.md](https://getdesign.md).

## License

[MIT](LICENSE)
