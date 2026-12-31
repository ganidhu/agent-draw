# agent-draw

Blood CLI `draw`: converts Mermaid or the draw DSL into an exported image in one command.

For rendering diagrams, read [AGENT-QUICKSTART.md](AGENT-QUICKSTART.md). It contains the one-command install and minimal syntax for each mode.

## Commands

```sh
draw "<source>" -o out.png
draw file.mmd -o out.svg
draw file.draw            # writes file.png next to it
draw guide                # DSL cheat sheet
draw --mermaid file.draw  # print compiled Mermaid
```

## Rules

- Renderer is Node + `@mermaid-js/mermaid-cli` (`renderer/render.mjs`). Blood owns parsing, compilation, and packaging.
- Run checks before finishing: `export PATH="$HOME/.blood/bin:$PATH"; blood check . && blood lint . && blood test && blood build . -o draw`
- Install/reinstall with `./install.sh` (or `./install.sh --native-only` for native modes only).
- Parser errors should include line numbers. Add tests for new DSL syntax in `main.blood`.
- Prefer tall diagrams: use `direction: TB` or `--tall` for flows and architecture maps. The CLI prints a hint when an export is wider than 2:1.
- No commits unless asked.
