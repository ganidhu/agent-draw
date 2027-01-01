# draw

A Blood CLI for agents that turns Mermaid or the compact **draw DSL** into an exported image in one command.

- Accepts any Mermaid diagram as-is.
- Adds a terse DSL for system maps: zones, nodes, shapes, tones, and typed arrows.
- Includes twenty-seven native SVG design modes: workflow boards, proportional treemaps, grouped tables, delegation maps, agent trees, Kanban boards, resource grids, checklists, research progress, decision cards and four agent message cards (update, verdict, plan, draft), plus approval, changes, evidence, handoff, fit, blast, uptime, heatmap, funnel, week, build, tracker, correction cards. No Mermaid dependency for native modes.
- Exports `.png`, `.svg`, or `.pdf` with light/dark themes using compact card layouts, subtle borders, high-contrast typography, restrained status tints, and blue connectors. Original Mermaid input stays supported.
- `draw guide` prints the cheat sheet, `draw --mermaid` prints the compiled Mermaid.

## Usage

```sh
draw "flowchart LR; A[Client] --> B[API]" -o flow.png
draw diagram.mmd -o diagram.png
draw architecture.draw -o architecture.svg
cat spec.draw | draw -o spec.png
draw guide
```

If `-o` is omitted, the output is written next to the input file with a `.png` extension (`arch.draw` -> `arch.png`), or `diagram.png` for inline/stdin input. The output path is printed on success.

### Options

| Flag | Meaning |
| --- | --- |
| `-o, --output PATH` | Output file: `.png`, `.svg`, or `.pdf` |
| `-t, --theme T` | `dark`, `light`, or `auto` (DSL `theme`, default `dark` for every mode) |
| `-s, --scale N` | PNG pixel density (default `2`) |
| `-w, --width N` | Maximum diagram dimension in pixels (`0` = auto) |
| `--tall` | Force top-to-bottom layout |
| `--wide` | Keep an intentionally wide Mermaid/draw flowchart |
| `--padding N` | Flowchart side padding, 0–200 logical pixels (default 32) |
| `--transparent` | Transparent background (always on for native modes unless `--bg` is set) |
| `--show LIST` | Enable named native-mode components (comma-separated; all or none) |
| `--hide LIST` | Disable named native-mode components after other visibility choices |
| `--bg COLOR` | Override background color |
| `-l, --lang L` | `auto`, `mermaid`, `draw`, `board`, `treemap`, `table`, `delegation`, `tree`, `kanban`, `resources`, `checklist`, `research`, `decision`, `update`, `verdict`, `plan`, `draft`, `approval`, `changes`, `evidence`, `handoff`, `fit`, `blast`, `uptime`, `heatmap`, `funnel`, `week`, `build`, `tracker`, `correction` |
| `-f, --source FILE` | Read the diagram from a file |
| `--mermaid` | Print compiled Mermaid instead of rendering (draw/Mermaid only) |
| `--guide` | Print the DSL cheat sheet |

Flags can appear before or after the source.

## Draw DSL

```
title: Sync pipeline
direction: TB          # LR, RL, TB, BT — prefer TB for tall images
theme: dark            # dark by default; light available

zone edge "Edge" [tone=muted] {
  cdn "CDN"
  web "Web app" [tone=accent, shape=rounded]
}

node api "API" [tone=info]
db "Postgres" [shape=cylinder, tone=good]

web -> api : HTTPS
api -> db
web -.-> cdn
```

- Nodes: `id "Label" [attrs]`, `id: Label`, or just `id`.
- Shapes: `box`, `rounded`, `stadium`, `diamond`, `cylinder`, `hexagon`, `circle`, `subroutine`.
- Tones: `accent`, `good`, `warn`, `danger`, `info`, `muted` (aliases like `rust`, `green`, `red`, `blue` work).
- Arrows: `->` solid, `-.->` dotted, `==>` thick, `<->` both ways, `---` open. Chains work: `a -> b -> c : label`.
- Zones: `zone id "Label" [tone=...] { ... }`; no nested zones.
- Comments: lines starting with `#`.

The DSL compiles to Mermaid flowcharts with per-theme `classDef` colors, so it renders through Mermaid and can also be inspected with `--mermaid`. Nodes default to rounded cards; untoned nodes use the surface color, while tones use affectUI's soft status tints and hairlines.

## Native design modes

**Minimal by default.** Only the main content is visible (title, frame, and
the essential graph/table/tile contents). Details, badges, progress bars,
metadata, decorative icons, extra counts and summary components are opt-in.
The source data remains intact and validated even if a component is hidden.

Use `show:` and `hide:` in a source file, or override them on a command line:

    draw examples/branch-merge.board -o minimal.png
    draw examples/branch-merge.board --show status,details -o more.png
    draw examples/branch-merge.board --show all --hide progress,metadata -o custom.png

`show: all` enables every component. `show: none` clears the visible set; you
can then add just what is needed. Multiple directives apply in order. CLI
`--show` applies after DSL directives and CLI `--hide` applies last.

| Mode | Default visible components | Additional opt-in components |
| --- | --- | --- |
| Board | title, frame, connectors, labels | icons, status, progress, details, agents, timings, metadata, chips, avatars, highlights, dividers |
| Treemap | title, frame, tiles, labels, values, borders | categories, colors, total |
| Table | title, frame, headers, groups, rows | counts, totals, avatars, dividers, colors |
| Delegation | title, frame, labels, connectors | avatars, icons, status, details, progress, colors |
| Tree | title, frame, labels, connectors | icons, status, details, progress, colors |
| Kanban | title, frame, headers, rows | counts, status, details, icons, colors |
| Resources | title, frame, headers, items, labels | icons, details, colors, counts |
| Checklist | title, frame, rows, icons | status, details, progress, dividers, colors |

All default components can also be hidden. Agent chip avatars require chips;
counts/totals appear inside group headers; tile colours appear on tiles.
Native component visibility does not interpret arbitrary Mermaid or draw DSL
as structured card data. For those graph inputs, use the diagram source to choose
which nodes, labels and edges to include.


These export deterministic, self-contained, accessible SVG. Export PNG or PDF
with a locally installed Chromium/Chrome binary. No new npm libraries or online
rendering are needed for native modes. Choose the mode with the file extension,
a first-line directive, or `--lang` with the mode name.

### Workflow cards / branch merges (`.board`)

```
board: Viyana release plan
step ui | Dashboard refresh | status=passed
step agent | API refresh | status=passed | agent=Coder
step chats | Integration | status=running | detail=Verify compatibility
step merge | Integrate | status=blocked
step qa | Run tests | status=next
ui -> merge
agent -> chats -> merge -> qa
meta: Priority | Urgent
meta: Gate | All checks passed
```

```sh
draw examples/merge.board -o workflow.png
draw examples/merge.board --theme light -o workflow.svg
```

Add `show: status, details, agents` to display those optional fields. Each step has an ID, title, and optional `status`, `agent`, `detail`, `time`.
Statuses: passed, running, blocked, failed, next, idle. Explicit arrows describe
actual dependencies (including converging branches); if no arrows are given,
steps form a sequence. Cycles, duplicate IDs and missing dependencies fail with
a helpful message. The completion indicator counts passed steps, not estimated
work. Metadata and agent chips are optional. Up to 100 steps; split very large
or heavily branched workflows into several boards.

### Proportional tiles (`.treemap`)

```
treemap: Context window
item: Chat | 30.9k | kind=chat
item: Tool definitions | 14.8k | kind=tools
item: Payment.ts | 17.6k | kind=file
item: Test run | 22.4k | kind=result
```

```sh
draw examples/context.treemap -o context.svg
```

Add `show: colors, categories, total` for the coloured, labelled variant. Each positive value is parsed numerically; `k`, `m` and `b` mean decimal
thousand/million/billion. Tile area represents its share of the total, and
category colours are consistent: chat/project purple, tools cyan, file blue,
result amber, system/unknown muted. Tiny tiles omit cramped labels; SVG title
elements retain their complete label and value. Max 250 items.

### Grouped tables (`.table`)

```
table: Invoices
columns: Customer | Owner | Amount
avatar: Owner
total: Amount | USD
group: Overdue | blocked
row: Harbor Foods | Priya | 1250
row: Brightpath | Maya | 640
group: Paid | passed
row: Cedar Clinic | Priya | 1980
```

```sh
draw examples/invoices.table -o invoices.png
```

Add `show: colors, counts, totals, avatars, dividers` for the detailed grouped table. Define 2–8 columns and up to 200 rows. The optional avatar column draws initials.
The optional numeric total column must be last; group counts and subtotals are
calculated from plain numeric entries with at most two decimal places. Omit the currency to use normal numbers.
Group tones use the same statuses as boards. A literal pipe in a label is
written as `\|`. All values are escaped as text, not interpreted as HTML or code.

Native modes support `--theme`, `--transparent`, hex `--bg`, `--scale 1–4`
for PNG, and `--width` to cap the maximum canvas dimension. All modes default to dark; use `--theme light` or `theme: light` to override. `--mermaid` is intentionally not
supported for native modes because their output is direct SVG layout.

### Delegation maps (`.delegation`)
Define an owner and one or more agents, then connect them:
```
delegation: Team
owner maya | Maya | detail=Review rollout
agent d1 | Droid 01 | status=running | progress=80
agent d2 | Droid 02 | status=passed | progress=100
maya -> d1
maya -> d2
```
`draw examples/team.delegation --show avatars,icons,status,details,progress,colors -o team.svg`.
Each agent belongs to exactly one owner. Progress is an explicit integer 0–100; it is never estimated.

### Compact agent trees (`.tree`)
```
tree: Pipeline
node lead | Lead | status=running
node research | Research | status=passed
node build | Build | status=running
lead -> research
lead -> build
```
For the icon-based tree, use `--show icons,status,colors --hide labels`; full labels remain accessible in SVG titles. Trees require one root, one parent per child, and no cycles.

### Kanban cards (`.kanban`)
```
kanban: Release
column: In progress | running
card: Review layout | detail=Check contrast
column: Done | passed
card: Build CLI
```
`draw examples/tasks.kanban --show counts,status,colors -o tasks.png`. Columns wrap after three.

### Resource groups (`.resources`)
```
resources: Workspace
group: Specs and docs
item: Specs
item: Runbooks
group: Connectors | columns=4 | layout=icons
item: GitHub | icon=GH | color=#a2b4cf
item: Slack | icon=S | color=#70cbb7
```
`draw examples/workspace.resources --show icons,colors -o workspace.svg`. Group columns default to 2 (1–4 supported). Icon grids use initials or short custom icon text rather than external images. Hover accessible SVG titles for names.

Every new layout supports `show:`/`hide:` and dark/light themes. Use `color=#RRGGBB` on nodes, columns/groups, or items with `--show colors`. Text and attributes are validated and escaped.

### Task checklists (`.checklist`)
```
checklist: Release tasks
task: Final review | status=passed
task: Verify installers | status=running
task: Publish release | status=blocked | detail=Await approval
task: Update docs | status=idle
```
`draw examples/tasks.checklist --show details,progress -o tasks.png`. Check marks, running indicators, blocked marks and empty boxes communicate state without a timeline. Counts are based on tasks marked passed.

## Layout guidance

Flowcharts default to at most a 1.8:1 canvas ratio. The CLI preserves your chosen direction. Simple rounded-box DAGs in the draw DSL use a direct SVG layout with spaced ranks and aligned cards. Complex diagrams retain Mermaid compatibility. Extremely wide flows get balanced canvas spacing and a suggestion to split branches or add padding. Flowcharts get 32 logical pixels of extra side padding by default (customize via `--padding N`). Use `--wide` to remove the canvas ratio cap, or `--tall` to explicitly switch to a top-to-bottom graph. Other native chart layouts retain their natural proportions.

## Design language

The visual system follows affectUI's clean style:

- **Light**: #f5f5f6 canvas, white cards, #212127 ink, #e3e3e7 hairlines
- **Dark**: #141414 canvas, #0e0e0e cards, #f2f2f2 ink, #303030 hairlines
- **Accent**: charcoal with subtle border in dark mode, soft neutral fill in light mode
- **Status tones**: affectUI soft tints (info blue, success green, warning amber, danger red, muted gray)
- **Type**: bundled Inter variable font (SIL OFL), regular/medium weights, measured label widths, tabular numbers and readable supporting text. The font is embedded directly in native SVGs; other scripts fall back to system fonts.
- **Shape**: rounded node cards, 1px hairs, soft card shadow, 10px zone corners

## Install

One-command prebuilt install (Apple Silicon macOS 15+ or Linux x86-64 with glibc 2.34+):

```sh
platform="$(case "$(uname -s):$(uname -m)" in Darwin:arm64) echo macos-arm64 ;; Linux:x86_64) echo linux-x86_64 ;; *) echo unsupported ;; esac)"; [ "$platform" != unsupported ] && tmp="$(mktemp -d)" && curl -fsSL "https://github.com/ganidhu/agent-draw/releases/latest/download/agent-draw-$platform.tar.gz" -o "$tmp/draw.tar.gz" && tar -xzf "$tmp/draw.tar.gz" -C "$tmp" && "$tmp/agent-draw-$platform/install-prebuilt.sh"
```

Prebuilt installs need Node 20+ and npm (or use `--native-only` to skip npm/Mermaid); Blood is not needed. To build from source:

```sh
git clone --depth 1 https://github.com/ganidhu/agent-draw.git "$HOME/.local/share/agent-draw-src" && "$HOME/.local/share/agent-draw-src/install.sh"
```

Requires Git, Blood, Node 20+ and npm. Use your existing Chrome/Chromium
for PNG/PDF and Mermaid; the installer does not download another browser.
Set `PUPPETEER_EXECUTABLE_PATH` if it is not in a standard location.
Native SVG output needs no browser or npm dependencies, including supported simple horizontal draw DAGs. Complex Mermaid diagrams still require npm and Chrome.

If you already have a checkout, run `./install.sh` inside it.
Use `./install.sh --native-only` to skip Mermaid dependencies.
Run `$HOME/.local/bin/draw guide` if that directory is not on PATH.

For prebuilt installs, run `draw update` to fetch and verify the latest stable GitHub release, then replace the local binary and renderer. It preserves native-only installation mode. The 0.1 release must be upgraded using the prebuilt install command once to gain this command.

Update a source checkout with:

```sh
git -C "$HOME/.local/share/agent-draw-src" pull --ff-only && "$HOME/.local/share/agent-draw-src/install.sh"
```

The installer checks, tests and builds before installing the binary into
`~/.local/bin/draw` and linking the persistent renderer checkout at
`~/.local/share/agent-draw`. Keep the source checkout in place.
The renderer can be overridden with `DRAW_RENDERER=/path/to/render.mjs`.

**For agents:** read [AGENT-QUICKSTART.md](AGENT-QUICKSTART.md), then run
`draw guide` only if you need more syntax.

## Build

```sh
blood check .
blood lint .
blood test
node --test renderer/design.test.mjs
blood build . -o draw
```

## Layout

- `main.blood` — CLI, DSL parser, Mermaid compiler, tests
- `renderer/render.mjs` — calls `mmdc`, manages themes and background
- `renderer/config-dark.json`, `renderer/config-light.json` — Mermaid theme variables
- `renderer/design.mjs` — native layout parsers and direct SVG/PNG/PDF rendering
- `renderer/design.test.mjs` — native design and validation tests
- `renderer/fonts/` — Inter Latin variable WOFF2 from @fontsource-variable/inter 6.0.2, SIL OFL license and measured Latin glyph widths
- `examples/architecture.draw` — sample system diagram
