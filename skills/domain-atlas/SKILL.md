---
name: domain-atlas
description: Draw or change a DDD domain model diagram. Works out bounded contexts, aggregates, entities, value objects, enums, rules and relations from code, documents or a description, writes them as YAML plus a glossary, and generates a clickable web page. Can publish diagrams to a team gallery and fetch them back. Use for "draw the domain model", "diagram the domain of this module/project", "add a field/class/status to the domain model", "move boxes on the domain diagram", "publish the domain diagram", ubiquitous language, and any project that has model.yaml + layout.yaml. 画或修改 DDD 领域模型图：用于「画领域模型」「把这个模块/项目画成领域图」「领域模型加一个字段/类/状态」「调整领域图位置」「把枚举释义做成能点的」「把领域图发到内网/图库」「从图库取回来接着改」。Not for flowcharts, sequence diagrams, deployment diagrams or database ER diagrams. 不用于流程图、时序图、部署图、数据库 ER 图。
---

# Drawing a domain model

You write the content; the tool draws. **Never write SVG or HTML by hand, and never make up coordinates.**

| File | Contains | Your part |
|---|---|---|
| `model.yaml` | Classes, fields, rules, relations | Write it |
| `GLOSSARY.md` | Definitions, names to avoid, meanings of enum values | Write it |
| `layout.yaml` | Position of each box | Generated; edit only to fix the layout |
| `dist/` | Web page | Generated; do not edit |

**Language.** Write the model and glossary in the language the project uses for its business terms, and report to the user in the user's language. The diagram, web page and messages follow the model.

Before writing, read the full syntax: [references/format.md](references/format.md), or [references/format.zh.md](references/format.zh.md) for a Chinese model (Chinese keywords such as `组合` and `基数`).

```bash
node <this skill's directory>/scripts/atlas.mjs check <model dir>   # check; ✗ must be fixed
node <this skill's directory>/scripts/atlas.mjs build <model dir>   # write the web page to <model dir>/dist
                                                                    # add --svg or --mermaid only if the user asks for them
# if the script cannot find its dependencies, use domain-atlas check / build
```

## Steps

1. **Look for what exists.** Search the project for `model.yaml` and `GLOSSARY.md`. If there is a model, change it in place; see "Changing an existing model". Otherwise create `docs/domain-model/`. If the project root already has a glossary, point to it with `glossary: ../../GLOSSARY.md` instead of making another one. If you have the gallery's `search_concepts` tool, look up the main terms: another project may have defined them already, and the same word should not get a second meaning.
2. **Collect facts.** Read entity classes, enums and status constants, validation and thrown errors, table definitions, design documents. Note where each rule comes from; the report needs it.
3. **Glossary first, model second.** Settle the names, then the diagram stays consistent. Use terms the glossary already has. Where code and glossary differ, the glossary wins.
4. **`check` until no ✗ is left.** Go through the other messages one by one: fix what can be fixed, and explain in the report what you leave.
5. **`build`, then look at it.** If you have a browser tool, open `dist/*.html` and take a screenshot. Look for lines that take detours and text on top of other text, and move boxes as described in "Fixing the layout". If you cannot look at it, say so.
6. **Report**, and if `build` printed "Not in the gallery yet" (「改动还没推送到图库」), end the report by reminding the user to publish. See "The gallery".

## How to decide

| It is a | When |
|---|---|
| `aggregate root` | It has its own ID, is queried and changed on its own, and one transaction changes one of it |
| `entity` | It has an ID, or a sequence number within its aggregate, but is only changed through the aggregate root |
| `value object` | It has no ID; only its value matters, and it is replaced as a whole |
| `read model` | It is computed from other data and only queried |
| `domain event` | Something that has happened; named in the past tense, or with 「已」 in Chinese |
| `external` | Data owned by another system |

- **Composition only within one aggregate.** Across aggregates always use an association. Members get `aggregate: <root>`.
- **Enums are not classes.** Define them in the glossary and use the enum name as the field type. Give the statuses of different classes different names, e.g. `OrderStatus` and `RefundStatus`.
- **Only fields that matter to business decisions**, usually 3 to 8. Leave out technical ones such as created at, updated by, version, soft delete.
- **Only rules that really block an operation**, one sentence each. When a rule mentions the status of another class, name that class: `Only possible while Order status = Paid`, so that "Paid" links to the right place. Put a rule that involves several classes on the one that performs the action: "a copy must be on the shelf to be borrowed" belongs to the loan.
- **A condition that changes the outcome without blocking anything** goes into the glossary, on the enum value it leads to: "Waitlisted: booked while the session was full".
- **Business names, not code names**, for classes, fields and enum values alike: "Refund", not `RefundDO`; "Confirmed", not `CONFIRMED`.
- With more than 25 classes, split by context into several directories and pass them all to `build`; the page can switch between them.

## Do not invent

- Definitions, enum meanings and rules need a source. If the code only has `STATUS_3` and nothing explains it, write "meaning to be confirmed" (「含义待确认」) and list it as a question in the report.
- When sources disagree (the comment says one thing, the code does another), write what the code actually does and point it out in the report.
- If you are not sure of a multiplicity, write `null`. Do not guess.

## Changing an existing model

- Change only the lines concerned. Do not rewrite the file, do not touch unrelated order or comments, do not delete `layout.yaml`.
- **Adding a class or field**: just add it. A new class finds a free spot by itself; the other boxes stay where they are.
- **A new class described only by its behaviour**: write the fields that follow from the description. If none do, leave out `fields`; do not add generic ones. Mention in the report what you inferred.
- **Adding an enum value**: change the glossary only. If a field lists the values directly, change that too.
- **Renaming**: change `model.yaml` (class name, `aggregate`, relations, text of the rules), the matching entries in `layout.yaml`, and the glossary, and add the old name to `_Avoid_`. Rename enums derived from it too (`Loan` → `LoanRecord` means `LoanStatus` → `LoanRecordStatus`). A context or glossary section with the same name refers to the business area and stays as it is.
- **Deleting a class**: also delete its relations and its entries in `layout.yaml`. If you are not sure whether the glossary entry is still needed, keep it and say so.

## Fixing the layout

Edit `layout.yaml` in three cases only: `check` reports ✗ layout, you can see lines with obvious detours or text on top of something, or the user asks. In an existing model, move only the boxes that have a problem.

- Change `x` and `y` to move a box. The note with its rules is under `rules`; move it along. Heights and lines are recomputed.
- Put related boxes side by side or one above the other, at least 60 apart, more if the relation has a long label. Then the line is straight and has room for multiplicities and label.
- To have the tool place a box again, delete its entries under `classes` and `rules`.

## The gallery

A gallery collects the diagrams of all projects on a machine in the private network.

**Every time you created or changed a diagram, the user must be reminded to publish it**, otherwise others keep seeing the old one. `build` compares with the last published state and says so when something is pending; no such message means there is nothing to remind about. Make it the last line of the report, on its own, and ask: "The gallery still has the old version. Shall I publish it now?" (「图库里还是旧版本，要现在推送吗？」). Publish only after the user agrees, or right away if they already asked for it in this task. If they change something afterwards, remind them again.

```bash
… atlas.mjs publish <model dir> -m "<what changed>"   # name in the gallery: <repository>/<model id>
… atlas.mjs pull <project/diagram> -o <new dir>    # fetch the source files
```

- **Address.** It is remembered after the first `--to http://host:port`. If the tool says it is unknown, ask the user. Never write it into the project.
- **What changed** (`-m`) is required for every version after the first and is shown in the history. Write it yourself from what you changed, in the language of the model, in one or two sentences a colleague understands: name the concepts and say why, e.g. 「退款加了『已拒绝』状态，客服驳回后要留记录」. Not "updated the model". If you did not make the change, compare with the last version (`pull` it into a temporary directory) instead of guessing.
- **"Already at version N"** means someone else published in between. `pull` into a temporary directory, merge their changes into the model here, then publish with `--force`. Never use `--force` without having compared.
- **After `pull`**, `glossary:` in `model.yaml` points to the copy next to it; the comment on that line says where it was. Restore it when you move the files back into the project.
- **The gallery's MCP tools** (`search_concepts`, `read_diagram`, `save_diagram`, …), if you have them: use `search_concepts` to look up terms at any time. Change a diagram through `save_diagram` only when its source files are not in a repository you can edit; otherwise change the files and `publish`, so that both stay the same.
- **Never put a company model anywhere public**, such as GitHub Pages or a public repository, unless the user names the model and the place.

## Report

In a few sentences:

- Where the web page is (and its gallery address if published), how many classes and relations it has.
- **What you decided**: what you inferred from the sources, e.g. which class you made an aggregate root and why.
- **What needs confirming**: meanings to be confirmed, contradictions in the sources, messages you left in place.
- **Last line, if the gallery is behind**: the reminder to publish.
