# Colabo

## Agent verification

- `npx tsc --noEmit`
- `npm test` (vitest, about a minute)
- `cargo test --locked --manifest-path src-tauri/Cargo.toml` after any change under `src-tauri/`
- `node --test "scripts/**/*.test.mjs"` after any change under `scripts/`
- After changing rules.json, recipes.json, type-scale.json or a built-in layout: `npm run gen:kb`, and after changing `src/ai/tools.ts`: `npm run gen:tools`; commit what they rewrite.
- A new file under `skills/` must be listed in `src-tauri/src/install.rs` (the array's length too), or the Rust build fails.
- To look at slides: `npm run dev` in this checkout (not a worktree with a linked node_modules: the fonts do not load), then `src-tauri/target/debug/colabo mcp`. Only one Colabo runs at a time.
- `npm run smoke` needs the bundled app: `APPLE_SIGNING_IDENTITY=- npm run tauri -- build --bundles app`, then `npm run smoke -- <abs path>/Colabo.app/Contents/MacOS/colabo` (162 steps). On the debug app the font hand-off step always fails (a debug build carries no font files). Smoke refuses to start over an unsaved recovery draft: look inside `~/Library/Application Support/xyz.colabo.app/recovery/draft.zip` and move it aside first.
