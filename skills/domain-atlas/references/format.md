# Format reference

[中文](format.zh.md) | English

One directory per domain, with up to three files:

| File | Contains | Written by |
|---|---|---|
| `model.yaml` | Classes, fields, rules, relations | You or an agent |
| `GLOSSARY.md` | Definitions, names to avoid, meanings of enum values | You or an agent |
| `layout.yaml` | Where each box goes | The tool; edit it only to move things |

## model.yaml

```yaml
name: Shop
contexts:
  Ordering (core):                # bounded context; linked to the glossary section named "Ordering"
    Order:
      kind: aggregate root
      fields:
        number: String
        status: OrderStatus       # an enum name; its values come from the glossary
        /total: Money             # a leading / means derived from other data
        remark: String [0..1]     # a trailing [0..1] means optional
      rules:
        - Cannot change once Closed   # one sentence per rule, no curly braces
    OrderLine:
      kind: entity
      aggregate: Order            # the aggregate root it belongs to; goes on the member
relations:
  - { composition: [Order, OrderLine], multiplicity: [1, 1..*] }
```

Full example: [model.yaml](../../../examples/shop/model.yaml), [GLOSSARY.md](../../../examples/shop/GLOSSARY.md).

### Top level

| Key | Meaning |
|---|---|
| `name` | Name of the domain, required |
| `contexts` | Bounded contexts, required |
| `relations` | Relations |
| `language` | `en` or `zh`: language of the legend, web page and messages. Default: `zh` if the file contains Chinese, otherwise `en` |
| `id` | Output file name, default: directory name |
| `title`, `subtitle` | Heading, and the small text at the top right |
| `glossary` | Path to the glossary, default: `GLOSSARY.md` in the same directory |

### Values of `kind`

`aggregate root`, `entity`, `value object`, `domain event`, `domain service`, `read model`, `external`.

Subclasses in a generalization can leave it out. Add `abstract: true` for an abstract class. Enums are not classes; define them in the glossary.

### Relations

| Key | Meaning | First class is |
|---|---|---|
| `association: [A, B]` | Reference by ID | either end |
| `composition: [whole, part]` | The part lives and dies with the whole | the whole |
| `aggregation: [whole, part]` | The part can exist on its own | the whole |
| `generalization: [parent, child, child]` | Each child is a kind of parent | the parent |
| `dependency: [target, source, source]` | The arrow points at the target | the target |

For a domain event write `{ dependency: [RefundIssued, Refund], label: publishes }`: the arrow goes from the aggregate that publishes it to the event. Do not draw lines to things the event merely refers to.

Each relation can also have:

- `multiplicity: [1, 0..*]`: one entry per class; use `null` to leave one out. A role name can follow after a space, e.g. `0..1 /open refund`.
- `label: requests`: shown next to the line.
- `qualifier: productId`: the key by which the first class finds exactly one of the other.
- `xor: owner`: put the same name on two relations to say that only one of them can hold; drawn as `{xor}`.

The Chinese keywords (`组合`, `基数`, …) work too, in any file.

## GLOSSARY.md

```md
# Shop

One or two sentences on what this domain covers.

## Ordering

**Order**:
One purchase made by a customer.
_Avoid_: purchase slip, deal (old internal name)

**OrderStatus**:
How far the Order has progressed.
- Unpaid: placed, not paid yet
- Paid: money received
```

- The colon goes after the closing `**`. The full-width colon `：` works as well.
- A term followed by `- value: meaning` lines is an enum, so do not put other `- x: y` lists under a term.
- `_Avoid_` lists names not to use, separated by commas. Searching for one leads to the right term, and using one on the diagram is reported if it has three or more characters.
- If a word has a special meaning for one class only, write `**Closed** (Refund):`.
- Terms are matched as whole words with the same capitalisation; a plural `s` or `es` is fine. So write `Order` where you mean the class, and it becomes a link.

## layout.yaml

No need to write this by hand. The first build places everything and saves the positions, and they stay put after that. To move something, change the numbers:

```yaml
classes:
  Order: { x: 40, y: 140 }          # top left corner; add w to fix the width
rules:
  Order: { x: 40, y: 280, w: 220 }  # the note with the rules
```

Box heights, context borders and lines are computed. Delete an entry to have that box placed again.

Rarely needed:

| Entry | Effect |
|---|---|
| `tight: [status]` inside a `classes` entry | No spaces between enum values, to save width |
| `contexts: { name: { x, y, w, h } }` | Fix a context border |
| `relations: { A—B: { lines: [[[x, y], [x, y]]] } }` | Fix the path of a line (the names are joined by an em dash) |
| `legend: false` | No legend; `{ x, y }` fixes its position |

## Reading the check results

| Message | What to do |
|---|---|
| `file:line …` | Something is written wrongly; nothing is generated until it is fixed |
| ✗ layout | Boxes overlap, a line crosses a box, or a non-member lies inside an aggregate; change positions in `layout.yaml` |
| layout.yaml | An outdated name, or a fixed line that no longer connects; usually after a rename |
| ✗ name clash | One name is both a class and an enum; rename one |
| enum values not explained | A field lists values, but no enum in the glossary has them |
| enum not used by any field | Check whether it is still needed |
| not in the glossary | A class on the diagram has no entry |
| discouraged name used | Use the right term; fine to leave if the text is about the old name itself |
| not on the diagram | A glossary term that does not appear on the diagram; usually fine |
