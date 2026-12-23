# domain-atlas

English | [中文](README.zh.md)

**[Live demo →](https://scdadaguo-ye.github.io/domain-atlas/#shop)** click around a generated diagram, nothing to install.

Describe a DDD domain model in YAML and get a **clickable domain model diagram**: click any concept to see its definition, what each enum value means, its rules and its relations.

![Shop example](docs/shop.svg)

- **Diagram and glossary are one thing.** Definitions live in `GLOSSARY.md` and are looked up right on the diagram. Discouraged names and undocumented enum values are reported.
- **Write content, not coordinates.** Box sizes and line routing are computed. Positions are saved, so editing the model does not reshuffle the diagram.
- **The result is a single HTML file.** Double-click to open it, or send it to someone. SVG and Mermaid are exported too.
- **English and Chinese.** Legend, web page and messages follow the language of the model.
- **No AI and no network needed.** The same files always give the same diagram. If you want an AI agent to write the YAML, a skill is included.

## Getting started

Requires Node.js 22 or later.

```bash
npm install -g ddd-atlas           # the package is ddd-atlas, the command is domain-atlas

domain-atlas init shop --lang en   # creates the example shown above
domain-atlas build shop            # writes shop/dist/shop.html, .svg and .mmd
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
| `domain-atlas build <dir>... [-o <output dir>]` | Generate the web page, SVG and Mermaid; several directories become one page with a domain switcher |
| `domain-atlas check <dir>...` | Check only; exits with 1 if something must be fixed, so it works in CI |
| `domain-atlas import <old.svg> <glossary.md> -o <dir>` | Convert an early hand-drawn SVG to YAML (Chinese diagrams only) |

Add `--theme classic` to `build` for a wireframe look. Messages follow the system language; use `--lang en` or `--lang zh` to choose.

## Letting an AI agent write it

The package includes a skill that teaches an agent to work out the model from code and documents, write the YAML, then check and correct it. Link it into any tool that supports skill directories, such as Claude Code:

```bash
ln -s "$(npm root -g)/ddd-atlas/skills/domain-atlas" ~/.claude/skills/domain-atlas
```

Then ask for something like "draw the domain model of the order module".

## How is this different from Mermaid?

Mermaid is a general diagram tool. This one only draws domain models, but it understands aggregates, enums, rules and glossaries, and you decide where things go. They work together: every build also writes a Mermaid file you can paste into GitHub.

## Contributing

```bash
git clone https://github.com/scdadaguo-ye/domain-atlas.git
cd domain-atlas && npm install
npm test
```

The code is in `src/`: `model` reads the YAML → `layout` and `route` compute positions and lines → `concepts` links the glossary → `svg`, `mermaid` and `page/` write the output. Colours and font sizes are all in `style.mjs`. Messages are written in both languages where they are used: `t('中文', 'English')`. Code comments are in Chinese.

The line-routing rules (horizontal and vertical only, separate attachment points, no crossing boxes, no overlaps) are based on the diagram-design skill (MIT). The page style draws on the public design analyses at [getdesign.md](https://getdesign.md).

## License

[MIT](LICENSE)
