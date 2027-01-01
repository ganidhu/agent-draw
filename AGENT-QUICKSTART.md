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
| Research progress | `.research` | `step: Memory \| status=passed \| meter=3.5/8 \| unit=GB` |
| Decision card | `.decision` | `group: Server`, `option: Large \| price=44 \| selected=yes`, `risk: …` |
| Change report | `.update` | `hero: $1,200 \| pending`, `row: Added March \| value=$200 \| state=done`, `months: Jan \| 6 \| $200` |
| Can we do it | `.verdict` | `hero: Not yet`, `row: Login \| state=no`, `note: …`, `next: …` |
| Ordered steps | `.plan` | `row: Connect account \| tag=Client` |
| Message to send | `.draft` | `text: Hi Sam,\\nHere it is.`, `next: Press Send` |
| Approval / handoff | `.approval` `.handoff` | `row: Delete backups \| detail=Production \| state=warn` |
| Before and after | `.changes` | `row: Memory \| was=4 GB \| value=8 GB` |
| Claims and sources | `.evidence` | `row: Peak is 3 GB \| detail=Measured \| tag=Checked \| tone=good` |
| Capacity fit | `.fit` | `need: 3.5 \| GB`, `option: Large \| 8` |
| Impact rings | `.blast` | `center: API`, `direct: Web`, `indirect: Billing` |
| Service health | `.uptime` | `service: API \| ....!..x` (. ok, ! degraded, x down, - none) |
| Intensity grid | `.heatmap` | `cols: 9a \| 1p`, `row: Mon \| 2 7` |
| Drop-off | `.funnel` | `stage: Visited \| 1200` |
| Week schedule | `.week` | `event: Mon \| 09:00-10:30 \| Review` |
| Build status / requests | `.build` `.tracker` | `row: Deploy \| state=running \| tag=Agent` |
| Correction | `.correction` | `was: There is no picker`, `now: There is one` |
| Mermaid | `.mmd` | `flowchart TB; A --> B` |

Statuses: `passed running blocked failed next idle`. Explicit arrows represent dependencies. Use `draw guide` for syntax and [examples](examples/) for complete templates. Inspect the actual export and return it, not just source.
