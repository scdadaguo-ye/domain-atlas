# domain-atlas

[中文](README.md) | English

Describe a DDD domain model in YAML and get a **clickable domain model diagram**: click any concept to see its definition, what each enum value means, its rules and its relations.

![Shop example](docs/shop.svg)

- **Diagram and glossary are one thing.** Definitions live in `GLOSSARY.md` and are looked up right on the diagram. Discouraged names and undocumented enum values are reported.
- **Write content, not coordinates.** Box sizes and line routing are computed. Positions are saved, so editing the model does not reshuffle the diagram.
- **The result is a single HTML file.** Double-click to open it, or send it to someone. SVG and Mermaid are exported too.
- **No AI and no network needed.** The same files always give the same diagram. If you want an AI agent to write the YAML, a skill is included.

> **Language support today:** names, definitions and rules can be in English, as in the example below. The web page, the diagram legend, command output and the relation keywords are still Chinese only.

## Getting started

Requires Node.js 22 or later.

```bash
git clone https://github.com/scdadaguo-ye/domain-atlas.git
cd domain-atlas
npm install && npm link        # makes the domain-atlas command available everywhere
```

Create a directory `shop` with these two files.

`shop/model.yaml`:

```yaml
name: Shop
title: Shop domain model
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
  - { 组合: [Order, OrderLine], 基数: [1, 1..*] }   # composition, multiplicity
```

`shop/GLOSSARY.md`:

```md
# Shop

Selling products to customers.

## Ordering

**Order**：
One purchase made by a customer.
_Avoid_: cart, basket

**OrderLine**：
One product in an order, with its quantity.

**OrderStatus**：
How far the order has progressed.
- Open：not paid yet
- Paid：money received
- Closed：cancelled or completed, final
```

Then build it:

```bash
domain-atlas build shop        # writes shop/dist/shop.html, .svg and .mmd
```

Two things to watch in the glossary:

- Use the **full-width colon `：`** after a term and between an enum value and its meaning. A plain `:` is not recognised there. (`_Avoid_:` does use a plain colon.)
- Keep each definition on one line. Wrapped lines are joined without a space.

`domain-atlas init <dir>` also creates a ready-to-run example, with Chinese content.

## Keywords

`kind` is one of `aggregate root`, `entity`, `value object`, `domain event`, `domain service`, `read model` or `external`. Enums are not classes: define them in the glossary and use their name as a field type.

| Relation | Meaning | Order of classes |
|---|---|---|
| `关联` | Association, reference by ID | either way round |
| `组合` | Composition, the part lives and dies with the whole | whole, part |
| `聚合` | Aggregation, the part can exist on its own | whole, part |
| `泛化` | Generalization | parent, child, child… |
| `依赖` | Dependency, the arrow points at the target | target, source, source… |

| Optional key | Meaning |
|---|---|
| `基数` | Multiplicities, one per class, e.g. `[1, 0..*]`; use `null` to leave one out |
| `名称` | Label shown next to the line |
| `限定` | Qualifier: the key the first class uses to find exactly one of the other |
| `二选一` | Put the same name on two relations to mark them `{xor}` |

The full [format reference](skills/domain-atlas/references/format.md) is in Chinese.

## Commands

| Command | What it does |
|---|---|
| `domain-atlas init <dir>` | Create an example |
| `domain-atlas build <dir>... [-o <output dir>]` | Generate the web page, SVG and Mermaid; several directories become one page with a domain switcher |
| `domain-atlas check <dir>...` | Check only; exits with 1 if something must be fixed, so it works in CI |
| `domain-atlas import <old.svg> <glossary.md> -o <dir>` | Convert a hand-drawn SVG in this tool's early style to YAML |

Add `--theme classic` to `build` for a wireframe look.

## Letting an AI agent write it

The repository includes a skill that teaches an agent to work out the model from code and documents, write the YAML, then check and correct it. It is written in Chinese. Link it into any tool that supports skill directories, such as Claude Code:

```bash
ln -s "$PWD/skills/domain-atlas" ~/.claude/skills/domain-atlas
```

Then ask for something like "use domain-atlas to draw the domain model of the order module".

## How is this different from Mermaid?

Mermaid is a general diagram tool. This one only draws domain models, but it understands aggregates, enums, rules and glossaries, and you decide where things go. They work together: every build also writes a Mermaid file you can paste into GitHub.

## Contributing

```bash
npm test
```

The code is in `src/`: `model` reads the YAML → `layout` and `route` compute positions and lines → `concepts` links the glossary → `svg`, `mermaid` and `page/` write the output. Colours and font sizes are all in `style.mjs`.

The line-routing rules (horizontal and vertical only, separate attachment points, no crossing boxes, no overlaps) are based on the diagram-design skill (MIT). The page style draws on the public design analyses at [getdesign.md](https://getdesign.md).

## License

[MIT](LICENSE)
