# flowR

**`pi-roam-flowr`** (`sounkou-bioinfo.flowr`, GPL-3.0) — composable
static R dataflow analysis, backward program slicing, dependency
inspection, and standalone SVG/Mermaid dataflow graphics for [Pi
Roam](https://pi.dev/roam), powered by
[`@eagleoutice/flowr`](https://github.com/flowr-analysis/flowr)
(Tree-sitter WASM backend — no R runtime required).

> This `README.md` is rendered from [`README.qmd`](README.qmd) via
> Quarto (`make readme`).

## Install in any Pi Roam

``` bash
pi-roam plugin install git:github.com/sounkou-bioinfo/pi-roam-flowr --yes
```

## Architecture & Composability

``` mermaid
flowchart LR
  Tools["Agent Tools (slice · dependencies · dataflow)"] --> Service["Chord Service: Flowr"]
  Quarto["pi-roam-quarto (.qmd / .Rmd chunks)"] --> Service
  Explain["pi-roam-line-explain (slice-backed context)"] --> Service
  Themes["FlowrGraphicsThemes Registry"] --> Service
  Service --> Core["@eagleoutice/flowr (Tree-sitter WASM)"]
  Core --> Out["Minimal R Slice · Exact Line Numbers · SVG · Mermaid"]
```

### Composing with Other Plugins

- **`pi-roam-quarto` (`.qmd` / `.Rmd`):** `normalizeRSource()` extracts
  R chunks while preserving original 1-based document line numbers (and
  stripping `#|` chunk options), so slicing across multiple Quarto
  chunks reports exact `.qmd` line numbers and produces standalone
  `image/svg+xml` diagrams ready for cell outputs.
- **`pi-roam-line-explain` & custom plugins:** Import `Flowr` from
  `pi-roam-flowr/contract` and call `Flowr.slice`, `Flowr.dependencies`,
  or `Flowr.dataflow` over Chord.
- **Graphics & theme plugins:** Contribute custom SVG palettes to the
  `FlowrGraphicsThemes` registry.

## Agent Tools

| Tool | Purpose |
|----|----|
| `slice` | Backward program slice of an R file, `.qmd`/`.Rmd` document, or code snippet at a line/variable criterion (`reconstructedCode`, exact `lines`, optional `svg` & `mermaid`) |
| `dependencies` | Static extraction of `library()` calls, `source()` files, data reads/writes, and visualization calls |
| `dataflow` | Structured dataflow graph (`nodes`, `edges`, optional `svg` & `mermaid`) |

## Development

``` bash
make test    # Run unit tests (node --test)
make check   # Validate plugin with pi-roam plugin check
make readme  # Re-render README.md from README.qmd via Quarto
```

## License

GNU General Public License v3.0 (GPL-3.0).
