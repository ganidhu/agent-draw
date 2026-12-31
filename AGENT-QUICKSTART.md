# Agent Draw: quick start

**Install once** (Node 20+, npm; local Chrome/Chromium for PNG/PDF and Mermaid). Use the [prebuilt install command](README.md#install) for Apple Silicon macOS or Linux x86-64. No Blood compiler needed. Source build and upgrade instructions are in the README.

If `draw` isn't on PATH, use `$HOME/.local/bin/draw`.

**Pick the smallest diagram that explains the answer.** Write a plain text file, then `draw input.board -o output.png`. SVG is crisp and PNG is good for chat; PDF is supported. Dark and minimal by default. Add `--theme light` or `--transparent` if needed. Never invent statuses, timings or amounts.

| Need | File | Minimal syntax |
| --- | --- | --- |
| Relationships / ownership | `.draw` | `title: Ownership`, `direction: TB`, `orion "Orion"`, `audio "Audio"`, `orion -> audio` |
| Tasks / branches / dependencies | `.board` | See example below |
| Proportions | `.treemap` | `treemap: Context`, `item: Chat \| 30k \| kind=chat` |
| Grouped records | `.table` | `table: Invoices`, `columns: Name \| Amount`, `group: Paid \| passed`, `row: Cedar \| 1250` |
| Existing Mermaid | `.mmd` | `flowchart TB; A --> B` |

Each comma-separated instruction in the table is its own line.

```text
board: Release
step a | Update UI | status=passed | agent=Claude
step b | Test audio | status=running | agent=Orion
step c | Merge | status=blocked
a -> c
b -> c
```

Board dependencies are explicit; without arrows, steps run sequentially. Statuses: `passed running blocked failed next idle`. Show only useful details: `--show status,agents` (board), `--show colors,categories,total` (treemap), `--show counts,totals,avatars,colors` (table). `--show all --hide progress,metadata` customizes native components. See `draw guide` or [README](README.md) if needed. Inspect the actual export and return it, not just the source.
