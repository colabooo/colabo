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

The MCP server launches the app if it is not running. Tools: `deck_new`, `deck_open`, `deck_save`, `outline`, `slide_get`, `apply`, `render`, `lint`, `export`. `apply` also sets animations and transitions (`setAnimations`, `setTransition`) and copies slides for a morph (`duplicateSlide`); `render` with `step` shows a slide after that many clicks. `export` writes `.pptx`, `.pdf` (optionally one page per click) or `.png`; the same formats are in the app's Export menu. Fonts are not embedded in `.pptx`, so a PC without Pretendard substitutes another font.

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
```
