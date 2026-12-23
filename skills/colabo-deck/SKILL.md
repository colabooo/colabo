---
name: colabo-deck
description: Use when the user asks to make, edit or improve slides, a deck, a presentation or a PPT and the Colabo MCP tools (mcp__colabo__*) are available. Sets the working order for building decks live in the Colabo app.
---

# Building decks in Colabo

The user watches the Colabo window: every `apply` is animated with your cursor and is one undo step for them.

A new deck is theme `plain`, recipe `plain`, built only from the ten `plain-*` layouts, unless the user asks for another style. With colabo-design's `SKILL.md`, this file is all a plain deck needs; read another only when the table below says so.

## Order of work for a plain deck

1. **Plan in your head.** Read the material and decide the slides: one point a slide, a layout for each. No tool call. Know the audience and the one thing they should remember (infer them from the material, or ask one short question). A talk gets about one slide a minute (0.7 for a slower audience); the number of slides the user says wins over the `minutes` aim. "About N slides" means N or N+1 slides in all; a second `plain-sources` slide may come on top of that.
   **The user's own file (PDF, DOCX, PPTX, XLSX) is the source.** Convert it to Markdown on this computer (never send the file to a service), into a new file: `uvx --from "markitdown[pdf,docx,pptx,xlsx]" markitdown "<absolute path>" -o "<new file>.md"`, or if `uvx` is missing `pipx run --spec "markitdown[pdf,docx,pptx,xlsx]" markitdown "<absolute path>" -o "<new file>.md"`. Without the brackets it opens none of the four. Without `-o` a Windows console garbles the Korean. If neither is installed, ask the user to install one or paste the text; install nothing yourself. Read the whole result (a PPTX brings its speaker notes; a spreadsheet's `NaN` is an empty cell, or a formula with no stored result). Tell the user of a garbled table or an empty page (a scan); do not fill it in. Images inside the file are not extracted; ask for them as files.
2. **Build and look.** Send `deck_new` (or `deck_open`) and ONE `apply` that makes the whole deck, with `"sheet": true`, in the same message: `setTheme` (with `minutes` when the talk length is known), then for every slide `addSlide`, `insertComponent` with every slot in `text`, and its sources in the notes. A new deck has one empty slide, index 0: the cover goes there; `addSlide` only for the ones after it. Address each slide by its index:
   `{"op":"setTheme","preset":"plain","recipe":"plain","minutes":15}`, `{"op":"insertComponent","slide":0,"component":"plain-cover","text":{"title":"…"}}`, `{"op":"addSlide"}`, `{"op":"insertComponent","slide":1,"component":"plain-list","text":{…}}`, `{"op":"updateSlide","slide":1,"props":{"notes":"출처: …"}}`, and so on.
   The answer lists lint's findings and any insert skipped for text that does not fit, with a picture of the deck: look at it for a missing or cropped image, text left as a sample, a block stopping halfway, anything you would not ship. Lint reads the data, not the picture. Render one slide only when the sheet shows a fault on it. Call `lint` (whole deck) only for a deck opened from a file, or when the user asks.
3. **Fix, save, export.** In one message: one `apply` with only the corrected ops, then `deck_save` and `export` a PDF. The corrected ops are the skipped inserts again (as each line says) and `update` with `props.text` for new words in a slot, which re-flows the slide. Other slots or options: `{"op":"insertComponent","slide":2,"component":"plain-bars","replace":"plain-bars","text":{…}}` (the group is named after its layout); what you leave out is kept. Add `"sheet": true` only if a slide was added or a layout swapped. If it names something still wrong, fix it, save and export again. The PDF is the hand-over (page images with searchable text, no notes). A PPTX only when the user asks; pass on its font warning (`fonts: true` saves the font files and licences beside it).
4. **Hand over.** A short note that lists first what the deck states that the user did not give you word for word: every figure you derived (with how you computed it), every label you supplied (a source, a cover date or presenter), and anything you assumed. Then the slide count, the file paths, the font note for a PPTX, and the slides that still say `[직접 작성]`.

## Every session

- Pass `deck` (the path, or the id `deck_new` and outline's File line give) on every `apply`, `render`, `deck_save` and `export` except an `apply` sent with `deck_new` (its id is not known yet), and read each answer before the next call; `wrong_deck` means yours is not the open one and nothing was done.
- Results count slides from 1 and show the 0-based index beside it ("slide 5 [s_x] index 4"); ops, `render` and `lint` take that index or the id.
- `user_editing`: the user is working on that element; do something else and come back. `paused_by_user`: stop and wait. `interrupted`: read `outline` again before continuing. `stale`: the user changed that element (or slide) after you last read it; read it again (`outline` or `slide_get`), keep their change and redo your edit on top.
- `app_timeout` says what happened: `not run`: it will never run; retry it. `still running`: Colabo may still finish it; do not resend. Read `outline`'s `Running:` line, or its `Finished after app_timeout:` line once it ended.
- `render_incomplete`: something did not paint in time; the deck is fine. Render again; if it keeps failing, save and ask the user to restart Colabo.
- No invented facts: every figure, name, date and quote comes from the user or their material. A figure they cite without a source gets "출처: 발표자 제공 수치(…)" in its notes, never a document you did not see, and goes in the hand-over as a figure to source; their own figures take "출처: 회사 내부 집계" (in English in an English deck).
- A slot the user will write themselves gets `[직접 작성]` and what belongs there. Lint reports them in one `placeholder-text` line until the user fills them.

## Read only when

| File | When |
|---|---|
| `kb/other-recipes.md` | The user asks for another style (keynote, report, pitch, a brand look): choosing the recipe, sizing by time, the outline, what differs outside plain |
| `kb/recipes/<recipe>.md` | Building a deck in that recipe |
| `kb/editing.md` | Editing slides that exist beyond step 3, a layout that is not `plain-*`, images, tables or charts of your own, the editor, `pointer` and `screenshot` |
| `kb/ops.md` | An op's exact fields, beyond the examples above |
| `kb/checklist.md` | The user asks for a full review, or the deck is in another recipe |
| colabo-design's `kb/other-styles.md` | The design rules of every other recipe |
| colabo-design's `kb/layouts.md` | Slots and limits of a layout that is not `plain-*` |
| colabo-design's `kb/numbers.md` | A threshold, budget or type size by key |
| colabo-design's `kb/principles.md` | The reason behind a design rule |
