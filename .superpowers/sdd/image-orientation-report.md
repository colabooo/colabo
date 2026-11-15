# JPEG orientation import follow-up

Base: `746287d` (`Preserve document ownership during text editing`), on `main`. Implementation commit subject: `Normalize imported JPEG orientation`; complete follow-up range: `746287d..HEAD` at this report's commit. Existing user Git author/committer identity is retained. Parent owns review, push and live native/browser verification.

## Evidence and cause

Read `.superpowers/sdd/image-orientation-brief.md` in full before implementation. Parent reproduced a valid 160×80 JPEG carrying EXIF orientation 6 as an 80×160 ImageBitmap in both Chromium and WKWebView, even with the previous `imageOrientation: "none"`. The shared importer incorrectly compared oriented decoder dimensions against the raw JPEG SOF dimensions and rejected it. Simply allowing swapped dimensions would still leave rotations/mirrors with unchanged dimensions inconsistent across app and PowerPoint.

Checked the primary [WHATWG ImageBitmap specification](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#imagebitmap): `from-image` is the supported display-orientation behavior; the old `none` value was renamed to `from-image`. Implementation therefore explicitly requests `from-image` rather than assuming `none` suppresses EXIF.

## Scope and correction

Read all `importImage`, `inspectImage`, asset codec/export and image test callers. The shared importer already serves toolbar dialogs, browser/native drop, system image paste, replacement and MCP image paths. Corrected that one entry point.

- Added `core/jpeg.ts`, a narrow JPEG APP1 / Exif TIFF IFD0 orientation probe. It accepts both TIFF byte orders, validates TIFF magic, segment size, IFD0 offset and entry-table bounds, and requires the orientation tag to be one inline SHORT in the standard range 1–8. All TIFF offsets are restricted to the APP1 segment rather than the remaining JPEG buffer. It does not follow Exif subdirectories, external value offsets or thumbnail chains. JPEGs without an orientation tag default to 1.
- The importer validates decoded dimensions against the expected display dimensions: orientations 5–8 swap width/height; orientations 1–4 retain them. A genuine unexpected decoded size is still rejected.
- Orientations 2–8 use the platform decoder's already oriented pixels and the existing canvas-to-PNG conversion path. This handles mirrors and same-dimension rotations as well as portrait rotations without implementing any manual pixel transform.
- Ordinary JPEGs, including EXIF metadata without an orientation tag, keep their original bytes, MIME and SHA-derived registry identity. Orientation 1 likewise needs no conversion. The caller's input buffer and original source file are not modified.
- Registry append-only/collision protections and all existing archive assets remain unchanged. New normalized image assets carry PNG bytes with oriented dimensions, so rendering/capture, save/reopen and editable PPTX consume the same pixels.

No dependencies, native code, codec signatures, rendering/export geometry or table/editor ownership code changed. The recently added `store.documentGeneration` and shared Editable commit-ownership behavior are preserved.

## Red/green verification

Added a reusable JPEG fixture helper that prepends a standard TIFF IFD0 orientation tag to the existing valid WIDE_JPEG while leaving that original fixture unchanged. Its fixtures cover all eight standard orientation values in little- and big-endian form.

Before production changes, ran `npm test -- src/core/jpeg.test.ts src/editor/images.test.ts`: new orientation parsing was absent; import regressions failed because `none` was requested, orientation-6 decoded dimensions were rejected, and malformed EXIF offsets were accepted rather than refused. Existing seven importer tests still passed. After the correction, all 12 focused tests passed.

Regression coverage includes:

- Standard orientations 1–8 in either byte order and the original ordinary JPEG default.
- Out-of-segment IFD offsets, truncated segment/table bounds, invalid tag types/counts/values, invalid TIFF magic/byte order, and malformed metadata rejected before decoding/registration.
- Every nonidentity orientation 2–8 routed through `from-image` decoding and the existing PNG encoder, with expected display dimensions and bitmap cleanup. This explicitly includes same-dimension mirror/rotation cases 2–4.
- Original input bytes unchanged, ordinary JPEG deduplication returning the same existing asset object/MIME/bytes, and no overwrite of that existing asset after oriented import.
- Orientation-6 normalized dimensions used by inserted model geometry; archive save/reopen preserving the deck; PPTX media containing the exact normalized PNG bytes rather than the original EXIF JPEG.
- Continued strict rejection of a genuinely mismatched 80×80 decode for an orientation-6 160×80 JPEG, with no canvas draw/registration.

Final source checks:

- `npm test`: **522 passed, 1 skipped** across 51 files (the skip is the existing opt-in golden generator).
- `npm run build`: TypeScript and Vite passed. Vite emitted its nonblocking >500kB chunk-size notice; bundle splitting is outside this fix.
- `git diff --check`: passed.

No native binary rebuild or process restart was performed. No remote push was performed. Parent-owned Vite/native processes were left running.

## Runtime limits and handoff

The focused unit tests mock platform ImageBitmap/canvas interfaces to verify format routing, validation, dimensions and exact archive/PPTX byte flow. They do not claim to prove a browser's rotation/mirror pixel implementation. Parent owns real Chromium and WKWebView verification with the coloured fixtures, including same-dimension transformations and final app/capture/export agreement. Parent's actual orientation-6 pre-fix fixture is `.superpowers/qa/oriented-6.jpg`.

Did not rerun the full LibreOffice golden pipeline: no PPTX drawing or media packaging implementation changed, and exact normalized PNG preservation through the real package writer is covered by the importer integration regression. Actual oriented-pixel comparison remains explicit runtime acceptance, not a claim based on reused rotation arithmetic.

Known limit: metadata parsing is deliberately limited to the standard EXIF IFD0 SHORT orientation tag. Malformed EXIF encountered during import is rejected with an image-validation error rather than guessed; existing archived media are not migrated or rewritten.

## Parent native acceptance after the fix

Parent independently verified the stable implementation in the actual WKWebView through MCP. Imported orientation-6 and mirror-2 JPEG fixtures produced default model boxes of 80×160 and 160×80 respectively. Saved and reopened `.superpowers/qa/orientation.colabo`, then exported PNG and PPTX. Parent viewed the actual native PNG and extracted PPTX media: the portrait showed red→green→blue from top to bottom, and the mirror showed blue→green→red from left to right. Both PPTX media entries were normalized PNGs with the same correct visible transformations. Evidence is retained under `.superpowers/qa/orientation-*`.

This supplies independent platform-pixel and save/reopen/export evidence for a dimension-swapping rotation and a same-dimension mirror. All other standard EXIF orientations remain covered by metadata/import-routing unit regressions; no claim is made that all eight were individually pixel-inspected in both browser engines.
