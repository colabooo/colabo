# M5 Task 8 — Images

## Change and scope

Implemented the image task end to end on `main`, based on `85fa60b` (`Discard scrolling results in layers effect`). The implementation commit is `Add images`; the complete implementation range is `85fa60b..HEAD` at this report's commit. No dependencies were added. Existing user author/committer configuration is retained. Parent owns pushing and final runtime acceptance.

The only task plan used was `.superpowers/sdd/task-8-brief.md`. Before changing shared interfaces, inspected the model, recursive tree/group coordinate contract, every codec caller, ops builders/validators, editor store/history, clipboard callers, toolbar/canvas/Inspector controls, rendering/capture, AI bridge/player, PPTX package/slide emitters, golden harness, MCP descriptions, smoke and installed skill source.

### Model, operations and bytes

- `ImageEl` adds `assetId`, `fit` (`cover`, `contain`, `fill`), and optional fractional crop. Crop components must be 0–1 and opposite sides must sum to less than 1. Image JSON contains no byte arrays or URLs.
- `core/assets.ts` holds the append-only session registry and cached blob URLs. IDs are `img_` plus the first 16 hex characters of the platform SHA-256 digest (`crypto.subtle`), with exact byte comparison to reject truncated-hash collisions. Inputs are copied before hashing. Re-importing identical bytes keeps the existing asset object and URL.
- PNG/JPEG/GIF magic and dimensions are validated without a DOM; PNG chunk bounds and CRCs are checked. WebP is recognized for DOM conversion, while SVG and other formats are rejected. Browser import also uses `createImageBitmap` before registration and confirms decoded dimensions. WebP is converted through the platform canvas encoder to PNG.
- Add and update reject unknown asset IDs, including nested image children, with `no image asset '…'`. Default dimensions preserve original aspect ratio within 640px; one supplied dimension determines the other. Existing group operations, copies, undo, redo and slide duplication continue referencing shared assets.
- `outline` emits `image "name" [id] (box) fit=…`.

### Archive codec

- Encoding stays synchronous and writes only referenced media as `assets/<id>.<ext>`, traversing nested groups. Unused imported/undone images are omitted.
- Decoding is now asynchronous so SHA-256 comes from the platform rather than handwritten cryptography. Its only production caller, `readDeckFile`, was already asynchronous and returns the promise; all direct unit-test callers now await it.
- Decode validates every referenced archive entry, matching extension/MIME, hash identity and collisions before publishing the whole batch. A missing image fails even if an older session already has an asset of that ID. Failed reads do not replace the live deck or overwrite/add partially validated archive assets.

### Editor import and rendering

- Toolbar Insert image and Inspector Replace use native Tauri dialogs, with browser file-input fallback. Filters are PNG/JPG/JPEG/GIF/WebP.
- Browser file drop uses DOM Files; native drop uses Tauri Webview file paths and converts physical coordinates to CSS coordinates before the existing canvas transform. Multiple images cascade by 24px. Paste handles system image files at slide center. Nonimage system clipboard text no longer resurrects an older internal element clipboard.
- All files in a gesture become one commit/undo step. Import captures the document, slide and entered scope before any asynchronous dialog/read/decode. Document/slide/scope changes, new edits/drags or replacement of the target cancel the commit. An explicit busy flag prevents overlapping imports and makes AI mutation/replacement return a user-editing result during UI import.
- Entered-group imports use the existing model's slide-coordinate contract, verified by a test that also checks the normalized group box. Image double-click no longer accidentally starts a blank text editor.
- Inspector offers Fit, four scrub-capable percentage crop fields and Replace. Numeric crop changes stay within the schema bounds. A `shortcut:` comment identifies the intentionally omitted direct crop-handle mode requested for a future need.
- Images render with accessible names, cached blob URLs, fit/crop transforms and overflow clipping under the existing rotation/opacity/animation nodes. A shared image source-rectangle calculation keeps UI/PPTX fitting consistent.
- Capture explicitly inlines blob images to data URLs and awaits decoding before html-to-image SVG capture, avoiding WebKit's inability to resolve blob URLs during subsequent SVG rasterization. Existing PNG/PDF/raster callers share that capture path.

### MCP and exports

- Existing `apply` accepts image `path` on image additions (including nested group additions), and image replacement paths in update props. Paths must be absolute and have an allowed extension before `read_file`; magic must match the extension before bitmap import. Unsupported paths and extension/magic mismatches report `op[i]: not an image: <path>`; relative paths report `op[i]: image path must be absolute`.
- Preprocessing uses private ops and a draft deck to resolve earlier additions before later replacements. Text/shape replacement paths fail before reading. No live mutations happen before successful validation/playback. A deck changed during asynchronous import is refused. Existing pause/present/edit guards apply before and after loading.
- MCP remains exactly nine tools. Rust tool descriptions and the installed deck-skill source describe image paths, replacement, crop, formats and reuse.
- PPTX writes editable `p:pic`, shared `ppt/media/imageN.<ext>`, slide image relationships and media content-type defaults. Nested images are collected. Rotation and effective opacity (including group opacity) are preserved. One asset reused across elements/slides creates one media part.
- Cover crops the overflowing source axis. Contain adds transparent source area using negative `a:srcRect`; fill applies explicit crop only. The shared calculation cites ECMA-376 §20.1.8.55 srcRect and §20.1.8.30 fillRect and explains why fillRect stays zero.
- Smoke adds a valid tiny PNG, imports/renders it, rejects a relative image path and checks PPTX shared media after image-bearing slide duplication. Parent runs smoke against the native process.

## Verification performed

Test-first checks were run before implementing each new module/integration slice: missing assets module/codec tests, image fitting/media module tests, DOM import transaction tests, and MCP path tests failed as expected before implementation. A later explicit corrupted-PNG test reproduced acceptance of a damaged PNG; adding CRC validation made it pass.

Final automated source checks:

- `npm test`: **489 passed, 1 skipped** (45 test files; the skipped test is the existing opt-in golden generation test).
- `npm run build`: passed TypeScript checking and Vite production build.
- `git diff --check`: passed.
- `cargo test`: **22 passed**, including updated nine-tool image documentation assertions.
- `cargo build`: passed; no Rust rebuild performed after informing the parent that the binary was stable.

Coverage includes SHA ID against an independently calculated known digest, byte dedupe/copying, real JPEG/GIF metadata and unchanged PPTX bytes, PNG structural/CRC rejection, transactional hash-mismatch failure, unknown asset add/update, crop schema, nested asset archive byte roundtrip, missing nested assets despite a preexisting registry entry, omission of unused assets, wide/tall cover and contain geometry, media dedupe/rels/content types, image opacity/rotation, extension/magic/path guards, nested MCP adds followed by replacement, nonimage replacement refusal before read, browser decode failure, WebP conversion, one-gesture history/redo, concurrent UI imports, late deck/slide/drag cancellation and scoped group insertion.

### PPTX golden acceptance

`npm run check:pptx` passed completely for `images`, `motion`, `shapes`, and `text` golden decks. It checked every XML/relationship part with xmllint; converted all decks with LibreOffice to PDFs and ODP; verified slide counts, animation/transition/morph recognition; generated LibreOffice page images and Chrome reference images; and validated the PDF writer with pdfinfo. The first attempt ran inside the filesystem/process sandbox, where LibreOffice/Chrome could not launch. The authorized escalated rerun passed all checks.

Added a one-slide image golden with wide and tall three-colour source images, all three fit modes, and explicit cropped examples with 10° rotation/60% opacity. Visually inspected both `.superpowers/export-check/images-ref-1.png` and `images-lo-1.png`: all eight image boxes, cover crops, contain margins, fill stretching and cropped rotated/translucent images agree; remaining differences are font choice and rasterization edges. Generated evidence stays in the ignored export-check directory.

## Runtime handoff and remaining acceptance

The parent owns Vite/native process lifecycle, smoke and direct UI acceptance. No native or Vite process was started or killed by this task. The required Rust build replaced the file backing the parent's then-running native binary; parent was informed and restarted the fresh binary before further acceptance.

Parent observed a successful browser upload with correct 160×80 intrinsic pixels and SHA ID, and the native image dialog opening. Continued direct native automation remains blocked by the locked macOS screen. Parent will rerun the updated native MCP smoke and complete direct drop/paste/dialog/save-reopen/PDF checks once the source commit is stable and the screen is available. No claim of completed native UI acceptance is made here.

Known intended limits: assets remain resident until session end to preserve undo/redo; direct crop handles are deliberately absent; the archive metadata validator is structural/header based rather than a full JPEG/GIF pixel decoder (DOM imports always decode pixels). Browser/WebKit runtime and final live MCP/render pixels are parent acceptance work, not silently skipped.


## Follow-up — generated files must not reload the live editor

Parent verification found a concrete development-time data-loss trigger: Vite watched generated golden-reference HTML and graph output HTML and sent full reloads, resetting the in-memory unsaved deck. The Vite log at `/private/tmp/claude-501/-Users-gangsang-u-Documents-GitHub-colabo/ec20d131-f061-4b21-8fbf-5cfad59aec80/scratchpad/vite-t3.log` confirmed repeated `page reload .superpowers/export-check/*-ref-*.html` entries at 11:59:56 and 12:00:08–09, then `page reload graphify-out/graph.html` at 12:05:51. The golden generator writes those reference files; the existing post-commit graph hook rebuilds `graphify-out`.

Added Vite `server.watch.ignored` entries for `.superpowers/export-check`, `graphify-out`, `src-tauri/target` and `src-tauri/gen`. Reviewed `.gitignore` and generated-output writers: Vite already excludes the build `dist` directory and node_modules by default, so no extra framework or broad source ignores were added. Local installed Vite's `resolveChokidarOptions` merges configured ignores into the watcher defaults.

Coordinated the configuration edit with the parent: waited for native smoke to finish, parent saved its QA deck at `.superpowers/qa/images-smoke.colabo`, then explicitly approved the one Vite configuration reload. No Vite/native process was manually started, stopped or restarted, and no native binary was rebuilt for this follow-up. Parent reported native smoke passing image import/render and PPTX/PDF/PNG exports before the config edit. `npm run build` and `git diff --check` pass for the small configuration change; no new tests are needed for these static watcher exclusions. The parent owns live watcher verification after the reload.

## Review fixes — explicit crop with contain, and blank-shape text

The review reproduced two defects. First, combining explicit crop with contain's negative source rectangle could undo part of the crop: a 160×80 red/green/blue source, left crop 0.5 and 320×160 target still showed cropped red pixels. A focused regression failed with `{l:0.25,r:-0.25}` instead of preserving `{l:0.5,r:0}`. Second, the image-specific double-click guard also excluded shapes without paragraphs, breaking the existing ability to add text by double-clicking a blank shape; a mounted Canvas regression failed with no active text editor.

Fixed crop+contain by keeping the explicit `srcRect` unchanged and calculating a centered visible-content box from the cropped source dimensions. DOM rendering and editable PPTX picture transforms share `imageContentBox`; the original and content boxes have the same center, preserving rotation, and effective opacity remains unchanged. Uncropped contain continues using negative srcRect. This follows the controller's clarified task requirement: one source rectangle alone cannot both clip explicit crop and pad transparently without exposing the cropped pixels. The PPTX picture uses the centered content box rather than rasterizing or modifying its shared source asset; its selection bounds in PowerPoint therefore follow the visible content, while the editor retains the original element selection frame.

Blank text and shape elements now enter text editing on double-click; images remain excluded. Mounted Canvas tests check that a blank shape opens its editor, accepts a label and commits it, and that an image does not open a text editor. They also inspect the actual cropped image DOM window (160px wide at an 80px horizontal offset). Geometry/PPTX regression checks verify both contain axes, unchanged crop, centered picture transform, 15° rotation and 40% opacity.

Expanded the image golden to a second page with left-half and top-half crops, centered contain margins, and rotated/translucent variants. The full source suite now passes **492 tests with 1 opt-in golden test skipped** (46 files), and production build plus diff whitespace checks pass. Reran `npm run check:pptx` with authorized LibreOffice/Chrome process access: all four golden decks passed XML/relationship validation, PDF page counts (images now two pages), ODP recognition, raster references and PDF-writer inspection. Visually compared `images-ref-2.png` and `images-lo-2.png`: cropped red is absent from both left-cropped pictures, containment margins and rotated/translucent placement match, and the vertical crop cases also agree. Only font and edge rasterization differences remain.

No native binary was rebuilt. Parent reported the native MCP smoke passing image import/render/PPTX/PDF/PNG and confirmed watcher preservation by touching generated HTML without reloading or losing the browser's crop-check state. Parent owns the final live regression check and push. Direct native dialog/drop/paste acceptance still depends on the macOS screen being available.
