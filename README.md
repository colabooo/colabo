# Colabo

A desktop slide editor you build together with an AI agent. The agent edits the deck through MCP, and you watch every change happen live, with the agent's own cursor, next to yours.

Design and plans: [colabooo/plan](https://github.com/colabooo/plan)

## Run (dev)

Requires Node 22.12+ (current LTS recommended), Rust stable 1.90+ and the Tauri 2 prerequisites.

```sh
npm install
npm run tauri dev
```

## Let an agent drive it

`.mcp.json` registers the debug build as an MCP server for Claude Code started in this directory:

```sh
npm run dev &                       # the debug app loads its UI from Vite
(cd src-tauri && cargo build)       # builds target/debug/colabo
claude                              # then: "Colabo로 3장짜리 소개 덱 만들어줘"
```

The MCP server launches the app if it is not running. Tools: `deck_new`, `deck_open`, `deck_save`, `outline`, `slide_get`, `apply`, `undo`, `lint`, `render`, `export`, `pointer`, `screenshot`. Their descriptions, with an example of every `apply` op, are in `src/shared/tools.json`.

`apply` adds and edits text, shapes, images, tables and charts (bar, line, pie) and groups them; adds, copies, moves and deletes slides; and sets a slide's background and notes (`updateSlide`), the theme, recipe and talk length (`setTheme`), animations and transitions (`setAnimations`, `setTransition`). `duplicateSlide` copies a slide for a morph, `stepRun` makes a focus build (one slide per click), and `holdSizes` sets one role at one size across the deck. `apply` also inserts components (`insertComponent`: a ready-made group, with text slots filled, image slots filled from absolute paths or asset ids, and an optional width that scales it, type included; `replace` re-runs a placed one) and saves a group to the user's component library (`saveComponent`); `outline` with `components: true` lists the built-in and saved components. A batch is one undo step; `undo` takes the agent's last batch back.

`deck_save` requires `overwrite: true` to replace an existing file other than the current deck; once the document has a path, saving elsewhere writes a copy and the document keeps its path. Agent file paths must be local and absolute (`\\server\share`, `\\?\` and `\\.\` paths are refused). `render` with `step` shows a slide after that many clicks, and with `transition` (0–1) a still of the transition into it, drawn by the presenter's own animation. `render` and `screenshot` also write their PNG to `path` (an existing file only with `overwrite: true`, as for `export`), so an agent can place it with an image op (`screenshot` with `chrome: false` leaves out selection frames and the AI cursor). `export` writes `.pptx`, `.pdf` (optionally one page per click), `.png` or `.mp4`; the same formats are in the app's Export menu. See [MP4 video](#mp4-video) and [Known differences in exported files](#known-differences-in-exported-files).

For an installed app, register Claude Code or Codex using [Install into an agent](#install-into-an-agent). Prefer `apply` for document edits. For a visible control, use `screenshot`, inspect its position, call `pointer`, then capture and verify the result. Coordinates are CSS pixels from the top-left of the webview; the native title bar is excluded. The virtual cursor does not move the system mouse. `move` and `click` also take an element as the target. User input interrupts a virtual gesture, and Pause blocks agent edits. Native file dialogs and other unsupported controls require their dedicated tools or user interaction.

### Several agents at once

An agent is one MCP session (one `colabo mcp` process). Each has its own cursor, colour and label; two sessions of one client are "Claude" and "Claude 2". There are four colours; agents beyond four at work share one grey cursor. Calls run one at a time; only `outline`, `slide_get`, `lint` and `screenshot` answer at once.

- **The user's edits** come first. An `apply` that would change or remove something the user edited after that agent last read it fails with `stale`.
- **Another agent's edits** refuse nothing. The result of an `apply` names, under `Other agents:`, the slides it changed that another agent had changed since the caller read them.
- **`undo`** takes back only the calling session's own last `apply`, named by its label, and only while nothing followed it. The user can redo it.
- **Another document** may be opened between two calls. A call given `deck` (the path or document id) fails with `wrong_deck` when another one is open.

A client that reconnects for every call is a new agent each time: it can undo nothing, gets no `Other agents:` lines, and takes over the cursor of the call before it.

## MP4 video

Export → "MP4 video – played through" (agents: `export` with format `mp4`) writes H.264 at 1920×1080 and 30 fps, without sound. It plays the deck as the presenter does: the transition into each slide, then each click state for 3 seconds (agents: `hold`, 0.5–30) with its animations running from the start of that time. A step longer than that keeps its length.

- **Encoder.** The web view's own (WebCodecs) where it has one for H.264, otherwise `ffmpeg` on Colabo's PATH. With neither, the export fails with `mp4_unsupported` before anything is drawn; install ffmpeg and start Colabo from a shell that has it.
- **Time.** Each animated frame is drawn on its own, about half a second each, so a deck with builds takes minutes. The menu shows a percentage; `outline` shows the frames drawn. An agent's call that takes longer than two minutes answers `app_timeout` while the export goes on, and `outline` then reports how it ended.
- **Meanwhile** the user and other agents can go on working. The video is of the deck as it was when the export began. While the user presents, drawing waits. A second MP4 export is refused (`export_busy`).
- **The file** is written whole at the end. Closing the app ends the export and leaves no file.

## Known differences in exported files

`.pptx` aims to look and play like the app; these are the known gaps.

- **Fonts are not embedded.** A PC without Pretendard (or another font you used) substitutes one. Export → "PowerPoint + font files" (agents: `export` with `fonts: true`) also saves the bundled fonts the deck uses as installable static TTF/OTF files, with their licences, in `<name>-fonts/` beside the PPTX. Weights other than regular and bold are separate families in PowerPoint ("Pretendard SemiBold"); without that face installed PowerPoint keeps the name and draws a substitute. MaruBuri is not in the hand-off (NAVER's static files are 8 MB a weight; get it from hangeul.naver.com). PDF and PNG are unaffected.
- **Morph.** PowerPoint also morphs colour and background; the app switches them instantly. The app may stretch a shape's label or the text in a group mid-morph (text elements keep their proportions); PowerPoint does not. PowerPoint before 2019 and LibreOffice show a fade instead; Keynote shows Magic Move.
- **Labels on ellipses, triangles and lines** export as a separate text box named `<name> text`.
- **Element opacity** is applied to each colour (fill, stroke, text) rather than to the element as a whole.
- **Group opacity** is applied to each child, so overlapping children inside a translucent group look darker where they overlap.
- **Strokes** are exported inset: the shape is shrunk by half the stroke width so the outline stays inside the app's bounds, so PowerPoint shows a slightly smaller size and position.
- **withPrevious delays** show as absolute times in PowerPoint's Animation Pane; playback is identical.
- **Grow** (115%) shows as a Custom size in PowerPoint.
- **Transitions** use PowerPoint's own easing curves; durations are exact. Viewers older than PowerPoint 2010 get fast/medium/slow instead.
- **Theme changes in PowerPoint** only reach colours set to `bg`, `text`, `surface`, `muted` or `accent1`–`accent6`; other tokens export as fixed colours. Text without its own font follows the theme's body font, and text in the theme's heading font (titles and numbers from the built-in layouts) follows its heading font when the weight is regular or bold; other weights and explicit run fonts are fixed face names.
- **Line spacing** is slightly tighter than the app for text under 12 px.
- **Charts** are native PowerPoint charts with an embedded workbook ("Edit Data" works); a highlighted category is a per-point colour (bars) or marker (lines) on the series. PowerPoint lays out labels and the legend itself, so text wrapping and spacing differ slightly from Colabo; axis ticks, colours and order match. LibreOffice may show chart text in a fallback font and draw a slightly smaller doughnut hole.
- **Rounded and ellipse-masked images** export as the picture's own shape (rounded rectangle or ellipse), so crop and fit stay editable; an image's outline is centred on its edge. An empty image slot exports as the plain dashed panel the app shows.
- **Page numbers** (`field: "slideNumber"`) export as PowerPoint slide-number fields, which PowerPoint renumbers when slides move. There is no total-pages field.
- **Speaker notes** export as plain 12 pt text.
- **Keynote** attaches transitions one slide earlier and approximates zoom and float.
- **Plain PDF and PNG** show every element as in the editor, ignoring animations. Use "PDF – one page per click" for build states.

## Install into an agent

```sh
colabo install                       # Claude Code (default)
colabo install --agent codex         # Codex
colabo install --help                # paths and other options
colabo uninstall --agent codex       # removes Colabo skills and its MCP registration
```

Run the executable from your installed app. On macOS:

```sh
/Applications/Colabo.app/Contents/MacOS/colabo install --agent codex
```

If you installed into `~/Applications`, use that path instead. On Windows, run `colabo` from the installation folder, normally `%LOCALAPPDATA%\Colabo`, without the extension:

```bat
"%LOCALAPPDATA%\Colabo\colabo" install --agent codex
```

That runs `colabo.com`, a small console front that cmd and PowerShell wait for; it runs `colabo.exe` and returns its output and exit code. `colabo.exe` itself is a window program, so shells return to the prompt before its output and lose its exit code. The current-user installer downloads WebView2 when it is missing, which requires internet access. macOS packages require macOS 12 or later.

The installer copies the skills `colabo-deck` and `colabo-design` (each with its `kb/` pages), `colabo-motion` and `colabo-figma` (rebuilding a Figma frame as editable elements, from Figma's MCP server when you have connected one, otherwise from a PNG of the frame and Figma's "Copy as CSS (all layers)"). Claude skills default to `~/.claude/skills`; Codex skills default to `~/.agents/skills`. It registers the same bundled executable as the `colabo` MCP server using the selected agent's CLI. If that CLI is missing, it prints the command to run after installing it.

- `--skills-dir <path>` sets the exact skill root for either agent.
- `--claude-dir <path>` sets the Claude configuration directory; otherwise `$CLAUDE_CONFIG_DIR` or `~/.claude` is used.
- `--codex-home <path>` sets `CODEX_HOME` for registration. It does not change the skill root.
- `--no-mcp` installs or removes only the skills.

Before replacing a `SKILL.md` or `kb/` page that differs, installation keeps it as `SKILL.md.bak` (`<page>.md.bak`), then `.bak.1`, `.bak.2`, and so on. Uninstallation removes all four Colabo skill folders, including edits and backups; copy anything you want to keep first. Other agent registrations remain intact.

## Build and verify installers

```sh
# macOS: ad-hoc app and disk image
APPLE_SIGNING_IDENTITY=- npm run tauri -- build --bundles app,dmg
# Windows: unsigned current-user NSIS installer, with the colabo.com console front
npm run build:console
npm run tauri -- build --bundles nsis --no-sign --config src-tauri/tauri.console.conf.json
```

Packages are written under `src-tauri/target/release/bundle`. Ad-hoc/unsigned artifacts are for testing; they do not provide trusted Developer ID or Authenticode signing.

GitHub Actions **Native checks** runs tests, the protocol checker and bundled app smoke on native Apple Silicon, Intel Mac and Windows x64 runners. **Native packages** defaults to `artifact-only` dispatch, then checks actual package installation, installed-app smoke, same-version reinstall and saved-document preservation after uninstall. These checks refuse to run on a local or pre-existing installation. A real upgrade between different versions requires a previous release as its baseline.

Signed mode requires an existing `v<app-version>` tag and repository signing secrets. macOS requires `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` (Developer ID Application), `APPLE_ID`, app-specific `APPLE_PASSWORD`, and `APPLE_TEAM_ID`. Windows requires a usable PFX in `WINDOWS_CERTIFICATE`, `WINDOWS_CERTIFICATE_PASSWORD`, and an RFC3161 `WINDOWS_TIMESTAMP_URL`; a hardware/cloud signer needs its own authorized integration. Credentials belong in repository secrets. Signed jobs fail if credentials or OS signature/notarization checks fail. Only after all platform checks pass do they create one draft release; they never publish or overwrite an existing release.

## Components

The toolbar's Components button inserts a built-in component or one of yours, drawn in the deck's theme. The built-ins are whole-slide layouts, body layouts under a slide title, and page furniture; `skills/colabo-design/kb/layouts.md` says what each is for. A new deck starts on the `plain` theme and recipe, the house style (title left, content right, black type and one grey, sources in the notes), built from its eight layouts: `plain-cover`, `plain-list`, `plain-numbers`, `plain-statement`, `plain-bars`, `plain-table`, `plain-image` and `plain-sources`. They take the type scale of the deck's recipe (shown, talk or read), and their titles and numbers use the theme's heading font, so the built-in themes (each a palette with a font pairing) restyle them. The button also saves the selection as a component, and renames or deletes yours. Components keep theme colour tokens, so they take the theme of the deck they go into, and an inserted one is an ordinary group. The popover shows thumbnails in the deck's theme, grouped by the shape of the content (numbers, statements, images, features and lists, comparisons, steps and timelines, data, quotes, cover/sections/close, page furniture), and searches Korean and English names; arrows move through the grid and Enter inserts. An inserted component is selected as a whole: Enter goes to its first text slot, Enter again edits it, and Tab / Shift+Tab move through its text slots (while typing too, and straight after an insert or a click on it in the layers list); Esc goes back up. An empty image slot in a component shows as a dashed placeholder panel; double-click it (one double-click, even inside the group), drop an image on it or use Choose… in the Inspector to fill it. Your components live in the application data directory under `components/`, one `<id>.component` file each (a zip of `component.json` and its images, at most 64 MB); a file that cannot be read is skipped and left as it is, and the popover lists it with the reason and a button that shows it in Finder (Explorer on Windows).

With nothing selected, the Inspector shows the 16 built-in themes as small slides in their colours and heading and body faces, and the deck's recipe beside them (one of 9: plain, keynote, launch, pitch, editorial, lesson, report, ir, review; None clears it; the agent sends `setTheme` with `"recipe": null`). A text's `#` button puts a live slide-number field at the cursor (or at the end of the selected texts) and shows pressed when the text holds one.

## Unsaved document recovery

Colabo keeps one private recovery snapshot in its application data directory at `recovery/draft.zip`. After an unexpected exit, choose whether to recover it before editing starts. Recovery restores images and the original file path while keeping the document marked unsaved; it never overwrites the original file automatically.

Changes are snapshotted after 500 ms. A crash can lose the last 500 ms plus an unfinished encode or write. Saving the latest document or explicitly discarding it clears the snapshot. Canceling close preserves it. A corrupt snapshot is kept until you explicitly discard it; the app displays a warning and pauses automatic recovery while that file is protected.

## Checks

```sh
npm run check            # what CI runs before building: script tests, protocol checker self-tests,
                         # package/Cargo/Tauri/lockfile versions, npm test, npm run build, cargo test
npm run check:mcp -- <absolute-executable>  # e.g. src-tauri/target/debug/colabo(.exe), without launching the UI
                         # (--launch before the path: also a cold start of the app)
npm run smoke            # app smoke; the default debug app needs `npm run dev`
node scripts/agents-smoke.mjs [exe] [dir]  # two MCP clients: per-agent cursors, the other-agent note,
                         # element pointer, MP4 export checked with ffprobe; screenshots and the MP4 go to dir
npm run check:pptx       # exports golden decks, validates every XML part, round-trips them through LibreOffice
npm run gen:tools        # after a change to the MCP tools: rewrites src/shared/tools.json; npm test fails while it is stale
npm run gen:kb           # after a change in src/kb: rewrites skills/colabo-design/kb/numbers.md; likewise
```

For a bundled build, run `npm run tauri -- build --no-bundle`, then pass its absolute executable path to `npm run check:mcp -- <path>` and `npm run smoke -- <path>`. Smoke edits a disposable deck and refuses to replace unsaved work; start with a fresh app window in single view. A plain `cargo build --release` does not enable the bundled frontend.

`npm run check:pptx` needs `xmllint`, `soffice` (LibreOffice), `pdfinfo` and `pdftoppm` (poppler) on PATH. If Google Chrome (or Microsoft Edge on Windows) is installed it also screenshots the app's own render of each slide for side-by-side review. Output goes to `.superpowers/export-check/`. On Windows, `xmllint` comes from MSYS2 (`pacman -S mingw-w64-ucrt-x86_64-libxml2`, then put `C:\msys64\ucrt64\bin` on PATH).
