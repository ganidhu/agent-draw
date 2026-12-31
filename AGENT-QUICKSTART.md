# Agent Draw
Install using the [prebuilt command](README.md#install). Node 20+; npm and local Chrome/Chromium for Mermaid and image exports. No Blood compiler needed. Update with `draw update`.

Write a plain-text file. Run `draw input.board -o output.png` (SVG for crisp, scalable output). Dark and minimal by default. Use `--theme light`, `--transparent`, `--show status,details` or `--show all --hide progress`. Flowcharts balance automatically; `--wide` overrides. Never invent data.

Every native file starts with `mode: Title`; then one directive per line.

| Layout | Extension | Directives |
| --- | --- | --- |
| System map | `.draw` | `title: Map`, `a "API"`, `b "DB"`, `a -> b` |
| Workflow | `.board` | `step a \| Research \| status=passed`, `step b \| Build`, `a -> b` |
| Proportions | `.treemap` | `item: Chat \| 30k \| kind=chat` |
| Grouped table | `.table` | `columns: Name \| Amount`, `group: Paid \| passed`, `row: Cedar \| 1250` |
| Delegation | `.delegation` | `owner u \| Maya`, `agent a \| Droid`, `u -> a` |
| Hierarchy | `.tree` | `node a \| Lead`, `node b \| Worker`, `a -> b` |
| Status columns | `.kanban` | `column: Done \| passed`, `card: Test` |
| Resource grid | `.resources` | `group: Tools`, `item: GitHub \| icon=GH` |
| Checklist | `.checklist` | `task: Review \| status=passed` |
| Mermaid | `.mmd` | `flowchart TB; A --> B` |

Statuses: `passed running blocked failed next idle`. Explicit arrows represent dependencies. Use `draw guide` for syntax and [examples](examples/) for complete templates. Inspect the actual export and return it, not just source.
