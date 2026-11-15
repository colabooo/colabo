# Development skills

These are development aids, separate from the three product skills bundled by `colabo install` in `skills/`.

| Skill | Use in Colabo |
| --- | --- |
| `webapp-testing` | Browser checks for the editor, selection, layers, image/table workflows, and console errors. Browser results do not establish WKWebView, native menu, clipboard, fullscreen, or PowerPoint compatibility. |
| `mcp-builder` | Review MCP tool contracts, schemas, errors, annotations, and interoperability as image/table operations and additional clients are added. Keep the existing Rust stdio bridge; its Python/TypeScript SDK examples are references, not a migration requirement. |

Source: [anthropics/skills](https://github.com/anthropics/skills/tree/1780c5e5a552fd4d1c9d6a7b0cab26b0c2bef064/skills), pinned to `1780c5e5a552fd4d1c9d6a7b0cab26b0c2bef064` on 2026-11-15. Both folders include their upstream Apache-2.0 license, references, and helper scripts without modifications.

Open this app repository as the project root. Codex discovers `.agents/skills/`; Claude Code uses the relative links under `.claude/skills/`. Start a new turn/session if the skill list was already loaded. On a Windows checkout without symlink support, replace those two links with copies of the corresponding complete folders.

Use the existing Playwright tools when sufficient. The upstream Python examples need a separate Python environment and Playwright/browser installation if used; this installation does not add runtime packages to Colabo. The MCP evaluation helper additionally needs its listed Python packages and makes model API calls; it is not required for local protocol checks or the existing smoke test.

Keep Vite port 1420 under one owner's control. Do not start a second server against an occupied port. Run native checks against the intended commit, recording the app/worktree version.

Existing design, motion, PPTX/PDF, accessibility, and desktop-control skills remain the appropriate tools for those areas. Tauri changes should be checked against [the official Tauri v2 documentation](https://v2.tauri.app/), especially capabilities, signing, updating, and platform-specific behavior.
