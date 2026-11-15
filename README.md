# Colabo

A desktop slide editor you build together with an AI agent. The agent edits the deck through MCP, and you watch every change happen live, with the agent's own cursor, next to yours.

Design and plans: [colabooo/plan](https://github.com/colabooo/plan)

## Run (dev)

Requires Node 20+, Rust (stable) and the Tauri 2 prerequisites.

```sh
npm install
npm run tauri dev
```

## Let Claude Code drive it

`.mcp.json` registers the debug build as an MCP server for Claude Code started in this directory:

```sh
npm run dev &                       # the debug app loads its UI from Vite
(cd src-tauri && cargo build)       # builds target/debug/colabo
claude                              # then: "Colabo로 3장짜리 소개 덱 만들어줘"
```

The MCP server launches the app if it is not running. Tools: `deck_new`, `deck_open`, `deck_save`, `outline`, `slide_get`, `apply`, `render`, `lint`, `export`. `apply` also sets animations and transitions (`setAnimations`, `setTransition`) and copies slides for a morph (`duplicateSlide`); `render` with `step` shows a slide after that many clicks. `export` writes `.pptx`, `.pdf` (optionally one page per click) or `.png`; the same formats are in the app's Export menu. See [Known differences in exported files](#known-differences-in-exported-files).

## Known differences in exported files

`.pptx` aims to look and play like the app; these are the known gaps.

- **Fonts are not embedded.** A PC without Pretendard (or another font you used) substitutes one. PDF and PNG are unaffected.
- **Morph.** PowerPoint also morphs colour and background; the app switches them instantly. The app may stretch text mid-morph; PowerPoint does not. PowerPoint before 2019 and LibreOffice show a fade instead; Keynote shows Magic Move.
- **Labels on ellipses, triangles and lines** export as a separate text box named `<name> text`.
- **Element opacity** is applied to each colour (fill, stroke, text) rather than to the element as a whole.
- **Group opacity** is applied to each child, so overlapping children inside a translucent group look darker where they overlap.
- **Strokes** are exported inset: the shape is shrunk by half the stroke width so the outline stays inside the app's bounds, so PowerPoint shows a slightly smaller size and position.
- **withPrevious delays** show as absolute times in PowerPoint's Animation Pane; playback is identical.
- **Grow** (115%) shows as a Custom size in PowerPoint.
- **Transitions** use PowerPoint's own easing curves; durations are exact. Viewers older than PowerPoint 2010 get fast/medium/slow instead.
- **Theme changes in PowerPoint** only reach colours set to `bg`, `text`, `surface`, `muted` or `accent1`–`accent6`; other tokens export as fixed colours. Text without its own font follows the theme's body font; explicit run fonts stay fixed.
- **Line spacing** is slightly tighter than the app for text under 12 px.
- **Speaker notes** export as plain 12 pt text.
- **Keynote** attaches transitions one slide earlier and approximates zoom and float.
- **Plain PDF and PNG** show every element as in the editor, ignoring animations. Use "PDF – one page per click" for build states.

## Install into Claude Code

```sh
colabo install       # writes ~/.claude/skills/colabo-deck, colabo-design and colabo-motion, registers the MCP server
colabo uninstall     # removes the three skill folders entirely (including your edits and .bak files) and the MCP registration
```

From an installed app, call the bundled binary:

```sh
/Applications/Colabo.app/Contents/MacOS/colabo install       # macOS
"C:\Program Files\Colabo\colabo.exe" install                # Windows
```

`colabo install` registers the MCP server with `claude mcp add --scope user colabo -- <path to colabo> mcp`; if the `claude` CLI is not on PATH it prints that command instead. An edited `SKILL.md` is kept as `SKILL.md.bak` (then `.bak.1`, `.bak.2`, …) before being overwritten. Options: `--claude-dir <path>` (default `$CLAUDE_CONFIG_DIR`, else `~/.claude`; also passed to `claude` as `CLAUDE_CONFIG_DIR`), `--no-mcp` (skills only).

On Windows the release build is a GUI app, so its output may not appear in a console (to be fixed in M6).

## Checks

```sh
npm test                 # core, store, bridge, player
(cd src-tauri && cargo test)
npm run smoke            # drives `colabo mcp` end to end (needs `npm run dev`)
npm run check:pptx       # exports golden decks, validates every XML part, round-trips them through LibreOffice
```

`npm run check:pptx` needs `xmllint`, `soffice` (LibreOffice), `pdfinfo` and `pdftoppm` (poppler) on PATH. If Google Chrome is installed it also screenshots the app's own render of each slide for side-by-side review. Output goes to `.superpowers/export-check/`.
