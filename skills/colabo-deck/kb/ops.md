# apply ops in full

The `apply` tool's description gives every op with one example and the rules a call needs. This file has the rest: what each op does in detail, its options and its limits. Read the op you are about to use.

## The batch

- Ops are applied in order.
- The batch is validated before anything changes. An `insertComponent` whose text does not fit is skipped and the rest is applied. So is an op that fails only because a skipped insert made nothing. Any other error refuses the whole batch and nothing is applied; that error also names the inserts that did not fit.
- The answer to a batch with skipped inserts has a section `Not applied, the text does not fit (send only these ops again, corrected):`, a line each (`op[17] slide 9: insertComponent "plain-table": …`). The ops skipped with them follow on one line, by index. In the short answer to a whole deck, such a slide's line says `empty`. Send only those ops again, corrected.
- If the user stops playback midway, the ops before that point stay applied and the error says so.
- A batch is one undo step for the user, skipped inserts or not.
- Errors start with `op[i]`, the index of the failing op, and usually suggest the fix.
- `"sheet": true` adds the sheet of the whole deck from its first slide to the answer, with its `Sheet:` line, as `render {"sheet":true}` gives it. A refused batch has none. If the capture fails, the batch still stands and the answer says to call `render {"sheet":true}`.
- The result lists the created ids. It gives each changed slide's words against the recipe's budget, as lint `text-density` judges them. Once a slide is near its budget it says where the words are. A claim, line or name is counted against its statement budget. A recap grid has no budget.
- The result also gives a deck summary (slide count, deleted slides) and the outline of only the slides this batch changed, added or moved. Call `outline` to see the rest.
- A batch that changes more than three slides (a whole deck) is answered shorter: `Created:` gives only the counts, and each changed slide gets one line with its groups and its words (`Slide 3 [s_x] index 2: plain-bars, 44 of 70 words`). `outline` or `slide_get` lists a slide's elements.

## add

Adds an element. Optional `index` is its z-order place, on top by default. `"parent":"cards"` puts the element inside that group; `index` is then within the group. `add` may also take a whole `{"type":"group","children":[...]}`.

### Text

`{"op":"add","slide":0,"element":{"type":"text","name":"title","x":80,"y":64,"w":1120,"h":80,"paragraphs":[{"lineHeight":1.05,"runs":[{"text":"Q3 revenue doubled","size":56,"font":"heading","tracking":-10}]}]}}`

This is a content title: the theme's heading font at its weight, no bold.

`role` on a text sets it in the deck's own style for that part, so hand-added text matches the components. Roles:

- title, lead, body
- bullets: body at line height 1.6, each paragraph a bullet
- statement, chart-title, note, caption, label
- source: caption size, muted, on the foot line's line height

The role gives the recipe's size, line height (the Korean one when the text is Korean), weight and colour. It applies to every run and paragraph that does not set its own. Example element: `{"type":"text","role":"bullets","x":80,"y":488,"w":1120,"h":140,"paragraphs":[{"runs":[{"text":"성장 요인: 가입자 순증 1.2만 명"}]}]}`

### Shape

`{"op":"add","slide":0,"element":{"type":"shape","geometry":"rect","x":80,"y":240,"w":400,"h":240,"fill":"accent1","radius":0}}`

- geometry: rect, roundRect, ellipse, triangle or line. A line runs from its box's (0,0) to (w,h); `arrow`: "start", "end" or "both" puts a head on that end.
- stroke: `{color, width}`.
- fill defaults to accent1. With a stroke and no fill it is none (an outline).
- shadow: `{color, blur, x, y}` in px. The colour is usually a translucent #hex such as `#00000040`.
- Shapes may also have paragraphs and `verticalAlign` (top, middle or bottom; default middle).
- Shape text is inset 9.6px left and right and 4.8px top and bottom, PowerPoint's default. A line's label has no inset. For more room, group a text element inside the shape.

#### Gradients

A fill may be a gradient:

- A theme gradient by name: `"gradient.hero"`, `"gradient.floor"`, `"gradient.bloom"` or `"gradient.haze"`, whichever the theme has. `outline` lists them.
- Or `{"kind":"linear"|"radial","angle":0–360,"stops":[{"color":"bg","pos":0,"alpha":0.9},{"color":"bg","pos":1,"alpha":0}]}`. Linear angle: 0 runs left to right, 90 bottom to top, 270 top to bottom. 2 or 3 stops, pos 0–1, alpha optional. A radial one runs from the centre out to the box's corners.

Use one gradient a slide: a background, a scrim, a light or one word (lint `gradient-use`). Never on charts, tables or cards.

Text over a photo sits on a scrim: a gradient from bg, as in `quote-on-image`. Lint `text-on-image` checks it against the photo.

### Image

`{"op":"add","slide":0,"element":{"type":"image","name":"photo","path":"/absolute/photo.png","x":80,"y":240,"w":400,"h":240,"fit":"cover"}}`

- PNG, JPEG, GIF and WebP only. The path must be absolute, with matching extension and magic bytes. WebP is converted to PNG. SVG is rejected.
- Leave out w and h to keep the original aspect ratio within 640px.
- fit: cover (default), contain or fill.
- crop: `{l,t,r,b}`, each 0–1. l+r and t+b must each be less than 1.
- To replace an image keeping its box, crop and fit: update props `{"path":"/absolute/replacement.jpg"}`.
- Imported bytes live in the .colabo archive, outside the deck JSON. `assetId` reuses an image already imported.
- radius (px) rounds the corners: 12 or less for screenshots and photos.
- mask `"ellipse"` clips it to an ellipse, a circle when w = h. It wins over radius.
- stroke `{color, width}` outlines it, centred on the edge. A 1px muted one frames a screenshot.
- crop and fit apply inside the rounded or masked box. PowerPoint keeps it as the picture's own shape.
- grayscale: true draws it in greys (PPTX a:grayscl). Give every photo in a deck one treatment (lint `photo-treatment`).
- shadow `{color, blur, x, y}` as on shapes: a cut-out product on its floor. Not with a light behind it.

An image without path or assetId is an empty slot. It draws a placeholder panel (surface, dashed outline) in its box and shape and exports as that plain shape. Lint flags it (`image-slot`). The user fills it by double-click, drop or Replace. You fill it with update props `{"path":"/absolute/photo.jpg"}`.

### Chart

`{"op":"add","slide":0,"element":{"type":"chart","name":"revenue","kind":"bar","categories":["Q1","Q2","Q3","Q4"],"series":[{"name":"Revenue","values":[12,18,15,26]}],"highlight":["Q4"],"x":80,"y":176,"w":760,"h":440}}`

- kind: bar, line or pie. Each series has one value per category.
- horizontal (bar), donut (pie), legend: optional.
- labels: true puts a value on every point; with several series only on the highlighted ones. "all" labels every point of every series. "ends" labels the first, the last and the highlighted. "focus" labels the highlighted only.
- format sets how value labels are written. `{"decimals":1,"suffix":"%","sign":true}` writes 4.2 as "+4.2%" and −2.8 as "−2.8%" with a real minus. 118 with decimals 1 is "118.0". Also prefix "$", suffix "억". The PPTX chart gets the same number format.
- fontSize: chart text in px, 10–48. Default 16 (12 pt). In a deck with a recipe it is the scale's data size: 28 on stage.
- axis: "full" (default), "minimal" (gridlines, no tick labels) or "none" (a baseline only). PPTX deletes the value axis.
- min and max (bar, line): the value axis's ends, e.g. `"max":70`. Unset, they come from the data. A value past an end widens it.
- Two charts on one measure side by side take the same max. To draw at one length they also take the same size and labelWidth, or use insertComponent `chart-pair` (lint `chart-scale`).
- labelWidth (px): the least room category labels take before the plot starts.
- series color (bar, line). `"receded"` is the grey a highlight gives the other bars, on every theme, lighter than muted.
- A chart added to a deck with a recipe takes the recipe's axis and labels: no grid where every bar carries its value.
- Upright bars side by side widen until their value labels clear each other and the bars beside them. Lint says when they cannot.

highlight takes category names or series names:

- The rest recede to greys between background and text. Each receded series gets its own tone, so they stay apart.
- Category names keep those bars in the series colours. A line recedes and gets a dot on each highlighted point.
- Series names keep those series in colour (accent1 first) and recede the other series.
- With several series, labels true shows values only on what is highlighted. "all" and "ends" label every series.
- On a pie it names the slices the slide is about. They take the accents and the rest recede. A pie of two with no highlight does this with its first slice.
- A name that is neither a category nor a series fails, and the error lists both.
- Say the highlighted thing in the title. That word's run may take accent1.

A line chart with several series names each line at its end (and its last value, with labels on) instead of a legend. legend: true brings the legend back. A lower line's value labels go under its points.

Charts export as native PowerPoint charts, with the plot area placed as the app draws it. Per-point colours and Edit Data work.

### Table

`{"op":"add","slide":0,"element":{"type":"table","name":"results","x":280,"y":240}}`

- Defaults to 3 × 3, 720 × 240.
- columns are column widths and rows are row heights, in px. w and h are their sums.
- cells is rows.length × columns.length. Each cell is `{paragraphs, fill?, verticalAlign?, rowSpan?, colSpan?}`.
- Merged regions may not overlap or reach outside the table. Covered cells must have `paragraphs:[]` and no spans.
- emphasisColumn `{index, rule?, fill?}` frames one column, such as the current period: a 2px text rule down both sides, closed at the top and bottom.
- Body text is 18px with 8px above and below. Figures are tabular in the app.

A table added without rules or stroke is a ruled table:

- header: true, the first row in 16px 600 muted.
- rules `{header:{color:"text",width:2}, rows:{color:"surface",width:1}, bottom:{color:"text",width:1}}`. No vertical lines.
- padding 12: px left and right of the text. The outer columns take none, so text lines up with the table's edges.
- columnAlign right for columns whose body cells are mostly figures. Set columnAlign `["left","right",…]`, one per column, to choose.
- total: true (bold, over rules.total) when the last row starts with 합계, 총계 or Total.

rules keys: top, header, rows, total, bottom, columns (between columns), sides (outer verticals). Each is `{color, width}`; unset means no line. With stroke instead of rules you get the plain grid, every edge in that stroke.

For a figures table under a title, prefer insertComponent `table-clean`.

Changing a table:

- update w or h scales the tracks. update columns or rows recomputes w and h.
- To change the structure or merge, update the full columns, rows and cells together. Keep nonempty paragraphs in the merged anchor.
- Do not delete the last row or column.

## updateCell

`{"op":"updateCell","target":"results","row":0,"col":0,"props":{"paragraphs":[{"runs":[{"text":"Region"}]}],"fill":"accent1","verticalAlign":"middle"}}`

- row and col are zero-based and must be a visible anchor, never a covered cell.
- props may hold paragraphs, fill and verticalAlign. Runs keep the cell's size, colour and weight where they set none.
- fill or verticalAlign set to null removes it, as in update.
- The AI and the UI use the same validation. A refused batch changes nothing.

## update

`{"op":"update","target":"title","props":{"y":80}}`

- target is an element id or name. Pass slide if the name is on several slides.
- A prop set to null removes it. id and type cannot change.
- None of the forms below needs slide_get first.

Moving or resizing a component's group (x, y, w, h) leaves its page furniture in the head and foot bands (source, footnote, page-number, section-label) where it is, and the result says so. `"bands":"move"` on the op moves them with the group.

Three props belong to update only.

### text

`{"op":"update","target":"headline","props":{"text":"New head message\nsecond line"}}`

Replaces the words and keeps the element's style. Line i takes paragraph i's alignment, line height and list, and its first run's style. Lines past the end take the last paragraph's. In a number slot (metric-N, number) the unit is set at half size again.

In a plain layout (plain-*), new words in a slot or a drawn cell (name-N, value-N, cell-R-C, sources-N, node-N…) lay the layout out again, as a replace with that one slot does: boxes grow and move with the text. Words that do not fit fail with the layout's message. A group whose parts were added or removed by hand takes the words as they are.

### paragraphs

Or give paragraphs whose runs set only what they change. props.paragraphs on a text, or on a shape that has text, keeps what it leaves unset:

- paragraph i takes alignment, line height and list from the element's paragraph i (its first, past the end);
- run j takes size, font, weight, bold, italic, underline, colour and tracking from that paragraph's run j (its first run, past the end).

`{"op":"update","target":"body","props":{"paragraphs":[{"runs":[{"text":"성장 동력 ","weight":700},{"text":"신규 가입자 1.2만 명"}]}]}}` keeps the body's 20px and line height 1.6.

A key set to null drops it (`{"list":null}`). `"exact":true` on the op replaces the paragraphs as given.

### style

`{"op":"update","target":"metric-1","props":{"style":{"color":"text"}}}`

Lays run fields (and align, lineHeight, list) over every run and paragraph and leaves the rest alone. list null ends a list.

### scaleText

`{"op":"update","target":"agenda","props":{"x":500,"w":700,"scaleText":true}}`

With a new w it scales the type with the box, and h with it unless given, as insertComponent w does. Without it, a group's w and h move and stretch its children and font sizes stay.

## delete

`{"op":"delete","target":"e_ab12cd"}`

Accepts slide to pick a name used on several slides. Deleting a child shrinks its group's box to the children left, so the group's x, y, w, h in the outline change. Deleting a group's last child deletes the group.

## reorder

`{"op":"reorder","target":"title","index":0}`

index is the z-order: 0 is the back. Inside a group, index is within the parent. Accepts slide to pick a name used on several slides.

## group and ungroup

`{"op":"group","targets":["card-1","card-2"],"name":"cards"}` and `{"op":"ungroup","target":"cards"}`

- group: the targets are on one slide with the same parent (optional slide). The group takes the topmost target's z place and its id is in Created. The targets' animations are removed.
- ungroup: the children go back to the group's place. Its animations are removed.
- Groups nest. Children keep slide coordinates.
- A group's x, y, w, h is the union of its children. update x or y moves them all; w or h scales them. Font sizes stay unless scaleText: true.
- Groups, tables and charts cannot be rotated. PowerPoint draws tables and charts unrotated.
- A group has no children prop in update.
- delete, reorder and update work on children.
- Animation targets and morph pairs are top-level elements only: animate the group, not a child.

## insertComponent

`{"op":"insertComponent","slide":0,"component":"quote","x":80,"y":240,"w":960,"text":{"quote-text":"The words, as they were said","attribution":"Name, role"}}`

Adds a ready-made group. Its id is in Created. Afterwards it is an ordinary group, named by the built-in id or by the name the user gave their component. Optional name and index (z place).

### Place and size

- x and y default to the component's own place.
- x, y and w place its body. Page furniture it draws in the head and foot bands (source, footnote, page-number, section-label) stays in its band.
- A layout that fills the slide (a full-bleed photo or panel) takes no x, y or w. The result says so.
- w scales it keeping the aspect, type included. Render to check a small one.
- h lays the block out to fill that height from y. It works on spec-list, comparison, metric-grid*, table-clean, closing, process, timeline-years, chart-pair, pricing and before-after:
  - rows move apart, each with up to its text size of air above and below; rules and titles stay on their rows;
  - numbers, steps and dates step their type up within the deck's scale;
  - when side by side they would leave a quarter of the room empty, they go down it: steps and figures one a row, four figures 2 × 2, dates over and under their axis. `"variant":"columns"` keeps them side by side, `"rows"` sets them down;
  - a block that stops short of the h says by how much and why.
- Inserted on a report-page whose body and table were left out, these fill its body area (y 244–632) without h.

### Under a title

- With a title slot, y and h (or y alone) are still the box of the block under the title, never of the title. The title stays on the deck's title line.
- A box that starts above the title's end starts under it, keeping its bottom. The result says so. A box that ends past y 632 is said too.
- So the body area y 244, h 388 is the same numbers with or without a title.
- A layout with no title of its own, placed over the slide's title, starts under that title the same way. "Over" means a text named "title" that starts at or above its y and shares its columns: one beside it or under it does not count. If it does not fit there (it would run past its box, y 632 or the slide's edge), it stays at the y given and the result says so.

### text

`text` fills text slots by child name, keeping each slot's style. `"\n"` starts a paragraph. Or give paragraphs, e.g. `{"claim":[{"runs":[{"text":"Most of the week "},{"text":"goes to formatting","color":"muted"}]}]}`. Their runs override the slot style (two-tone statements).

- Hangul text gets the Korean line height and tracking of the slot's role.
- A number slot (metric-N, number) sets a unit after the digits, and a short qualifier before them ("약 6배", "최대 3곳", "up to 40%"), at half size on the number's baseline ("38%", "1.2억").
- A table slot takes tab-separated rows (`"구분\t실적\n매출\t1,284"`). The table takes that many rows and columns.
- A chart slot (chart-focus, kpi-verdict, exhibit) takes tab-separated rows: a header (the category label, then the series names), then a category and its values per row. Its labels keep the figures' decimals as typed ("118.0") and a "%" every figure has. The chart takes the recipe's axis, value labels and chart text size.
- source (metric grids, charts, tables, process, timeline, statements…) sets a source line in the foot band.
- A built-in filled with text fails when a slot it needs is left out (`outline {"components":true}` lists them as required). It draws no slot you leave out, so no sample text stays.
- Long text in display slots steps down to fit its box.

Built-ins with repeated items (process, timeline-years, metric-grid, label-list, team, image-grid, feature-matrix, comparison, spec-list, agenda, agenda-tracker, closing, section next-N, matrix-2x2 items) draw only the items you fill: up to the highest N given. With no text at all they draw the full placeholder preview. The items spread across the full width, short text set larger. Under a title the block starts one fixed step under it and grows into the body area (to y 632). A row that would leave it empty goes down it. So fill every item in one insertComponent rather than updating placeholders afterwards.

### Fit

The app lays the inserted text out with the deck's fonts. Where it still overflows, or a row of items wraps unevenly, it steps that slot family to the next denser variant and a smaller size, in the same op and undo step. An insert with a slot that overflows even at its smallest size, or with text off the slide, is not applied: it is named under "Not applied, the text does not fit" in the result, as a plain layout's is; shorten that text, or split it over slides. When the box is shorter than one line of its type, the line says so; shortening would not help: give the layout fewer or shorter items.

### Option slots

Some slots take a value, not words:

- focus / current: the lit item, 1 = first. "0" lights none. Choose it: the default lights the first item, or a chart's last category, or its last series when it has several. focus may name a series. On a table (its own or a report-page's) and on spec-list it lights a row, none by default.
- accent: which line of a claim. On hero-stat "0" sets the number in the text colour.
- recommend (comparison): 1 or 2 puts a panel on that side.
- recommended (pricing): the framed tier.
- variant: "inset" puts split-image's photo inside the margins. "columns" or "rows" for process, metric-grid*, timeline-years. "lead" for metric-grid* with three or four figures: the lit one large. A variant it cannot draw is said, with why.
- gradient (feature-name), bar-N, now-at, spec-N-at.
- size: the most px the main numbers, prices or claim take, 12 or more. It holds one role at one size across slides. A size it does not reach is said, with why. Left out, an insert or replace takes the size the same role already has in the deck (its smallest), and the result says "held at". Pass size to set another. A block placed with w at another width is its own size, neither held nor holding.

### images

`images` fills image slots (image children) with an absolute image path or an assetId, e.g. `"images":{"photo":"/absolute/team.jpg"}`. It keeps the slot's box, fit, radius and mask; cover crops to it. A slot left out stays as it is (an empty one stays a placeholder).

- images.image on cover, statement-center or closing-line puts the photo full-bleed behind the words, under a scrim the app sets from the photo, as light as the words' contrast allows. Do not hand-build a scrim or panel.
- Every layout that takes a photo takes credit: the photo's credit, set small on the foot line beside the photo.
- And anchor: top, bottom, left or right, the side of the main photo its box keeps when it crops. The result says when a crop cuts 15% or more, and from where.

### replace

`"replace":"<group id or name>"` re-runs a component already on the slide, in its place, in one op and one undo step. It is the way to add a slot left out at insert, or to re-fit after a big text change or a hand edit; with no text at all it re-fits the group as it is. Never delete and re-insert.

What the call leaves out is kept:

- Slots keep their words. Colours and weights are kept; sizes are set again. A number keeps its unit at half size; a before-after side whose head changes between a figure and a sentence leaves its old note off, and the result says so.
- A table or chart keeps its data. New rows keep the lit bar, by its label or else its place; the result says when neither is there.
- plain-bars, plain-table and plain-sources keep their bars, table or sources too: the rows are read back from the drawn cells, and plain-bars keeps its lit bars. plain-diagram keeps its nodes and edges, and new nodes keep the edges by name. Give the data only to change it; to change a single cell or node, update it (a renamed node keeps its edges).
- A photo keeps its picture and crop. images `{"image":"none"}` removes it.
- A table keeps its cells' fills and bold words.
- Options the call leaves out (size, focus, table-columns…) are kept as its earlier calls gave them. That holds only into the same component, and never for a size it only drew. Into another component none carry, and the result says so. One the new content cannot take is dropped and said.
- Options the call gives are its own: a replace that sets focus lights that item alone.
- The group keeps its id, name and z-order.
- A fixed-place layout keeps where it was put. One that places itself from its content lays itself out again; give x, y to pin it.
- A new h without y keeps the block's top. On a report page with bullets the block takes its share of the body area and the bullets the rest.
- x, y, w, h the call leaves out are kept as its earlier calls drew them. A box moved under its title stays there; a group moved since, by update or by copy and paste, keeps its box where it is now. A block sharing a report page's body area shares it again.

"none":

- A slot given "none" is left off. That is one op to remove a placed slot.
- A slot set to "none" (by its name or an older one: source for hero-stat's footnote) stays off through later replaces until a call gives it words.
- "none" on a slot the layout does not have fails.

Names: a slot given by its own name wins over an older name for it in the same call, and over a second line of before-after's before / after. The result says which was not used.

A second group of one layout on a slide, or a pasted copy, replaces the same way. Its parts are renamed on the slide; its slots keep their names.

### Other options

- `"over":"previous"` copies the slide before underneath, dimmed: a hero-stat number as that diagram's result.
- Page furniture: insert it on every content slide at the same place. `"slides":[4,5,7]` on the op, slide indexes or ids beside "slide", puts the same one on those too: a section's pages in one op.

### Theme and recipe

Colours are theme tokens, so a component takes this deck's theme. Its type follows the deck's recipe. Shown decks (keynote, launch) get stage sizes, with short text centred. Read decks (report, ir, review) get small dense type.

Look for a fitting component before hand-building a common pattern, but vary layouts across slides. A plain deck is the exception: it repeats its one composition on purpose.

### Built-in layouts and their slots

Whole-slide layouts: insert them on an empty slide; they carry their own title.

Body layouts: they go under a content title at y 64. Give one "title" and it draws the slide's title over itself in the recipe's title style, at the place and size every titled slide of the deck has, with its block laid out under it.

Page furniture: insert on every content slide at the same place.

What each is for and its slot limits: the colabo-design skill's `kb/layouts.md`. Places, uses, the show-deck slots and the user's own components (ids my-…): `outline {"components":true}`; every built-in with `"all":true`.

The plain layouts and their slots are in the apply description. Every other built-in's slots, as the app lists them (numbered families folded: "item-1…11"):

<!-- slots: generated from the components; kept equal to them by src/ai/tools.test.ts -->
- Whole-slide layouts: cover (label, title, subtitle, meta-left, meta-right, credit, anchor; images image); cover-image (label, title, subtitle, meta-left, credit, anchor; images image); statement (label, claim, support, accent, size, source); split-image (label, title, body, variant, size, credit, anchor; images image); section (number, title, next-1…3); section-panel (number, title, subtitle); closing (message, who-1…3, step-1…3, when-1…3, contact); report-page (section-label, deck-name, page-number, title, headline, body, source, table, table-emphasis, table-columns, table-align, focus); screenshot (title, caption; images image); quote-portrait (quote-text, attribution, credit; images photo); image-full (caption, label, size, anchor; images image); hero-stat (number, caption, footnote, size, accent); statement-center (claim, support, accent, size, source, credit, anchor; images image); feature-name (kicker, name, gradient); focus-list (item-1…11, focus, figure, title, source); bar-compare (title, name-1…4, sub-1…4, value-1…4, focus, bar-1…4, source); recap-grid (item-1…18, title); agenda-progress (item-1…7, current, title, page-1…7); closing-line (line, availability, url, credit, anchor; images image); kpi-verdict (section-label, deck-name, page-number, metric-label, verdict, unit, note, source, chart, focus); exhibit (page-number, exhibit-label, title, chart-title, unit, notes, source, chart, focus, section-label, deck-name); screen-zoom (label, title; images image, zoom); spec-callout (spec-1…3-label, spec-1…3, spec-1…3-at; images image); product-stage (kicker, label; images image); quote-on-image (quote-text, attribution, credit, anchor; images image); availability (kicker, when; images image).
- Body layouts: metric-grid (metric-1…3, label-1…3, source, focus, title, size, variant); metric-grid-2 (metric-1…2, label-1…2, source, focus, title, size, variant); metric-grid-4 (metric-1…4, label-1…4, source, focus, title, size, variant); table-clean (table, source, table-emphasis, table-columns, table-align, focus, title); chart-focus (takeaway, note, source, chart, focus, unit, title); chart-pair (chart-1…2-title, source, chart-1…2, focus-1…2, unit, title); bento (hero-title, hero-body, tile-1…4-title, tile-1…4-body, title); label-list (heading, item-1…4, item-1…4-body, title); process (num-1…4, step-1…4, step-1…4-body, focus, title, variant, source); timeline-years (year-1…5, event-1…5, now, now-at, current, title, variant, source); team (name-1…4, role-1…4, credit, title; images photo-1…4); team-list (name-1…6, credential-1…6, title); image-grid (caption-1…3, sub-1…3, credit, title; images image-1…3); matrix-2x2 (x-label, y-label, q1…4, us-label, item-1…3-label, title); feature-matrix (head-feature, head-1…3, feature-1…4, mark-1…4-1, mark-1…4-2, mark-1…4-3, title); quote (mark, quote-text, attribution, source, title); comparison (left-title, left-1…3, right-title, right-1…3, recommend, title); callout (heading, body, title); spec-list (key-1…4, value-1…4, focus, source, title); before-after (before-label, before, after-label, after, before-note, after-note, size, source, title); agenda (number-1…5, item-1…5, focus, title); pricing (tier-1…3, price-1…3, includes-1…3, source, recommended, size, title).
- Page furniture: page-furniture (section-label, deck-name, page-number); deck-mark (mark); agenda-tracker (item-1…5).
<!-- /slots -->

## saveComponent

`{"op":"saveComponent","target":"pricing-card","name":"Pricing card"}`

Saves an element to the user's component library, kept across decks with its images. Usually a group you built well and the user will reuse. The result names the new my-… id. The deck does not change and it is no undo step. name: 1–60 characters, no control characters.

## addSlide

`{"op":"addSlide","index":1,"background":"bg"}`

## deleteSlide

`{"op":"deleteSlide","slide":2}`

## duplicateSlide

`{"op":"duplicateSlide","slide":0}`

Copies a slide with new ids and the same element names: the starting point for a morph. Optional index, by default right after the source. The new slide id is in Created. Animations and the transition are copied too, so usually setAnimations `[]` on the copy before morphing.

## holdSizes

`{"op":"holdSizes"}`

One role, one size, in one op. Every placed layout whose main numbers, claim, prices or before/after figures are larger than the same role's smallest in the deck is re-run at that size, as insertComponent replace with size would. `"components":["metric-grid","statement-center"]` limits it to those. Run it once the slides have their words (the tightest is not known before), and look at what it changed. A layout with no size option, and a step run's slide, are named, not changed.

## stepRun

`{"op":"stepRun","slide":3,"steps":[{"focus":["item-1"]},{"focus":["item-2"]},{"focus":["item-3"]}],"transition":"none"}`

A focus build as slides, one per click. The slide becomes the first step, and a copy follows it for each further step (Created lists the copies). In each, everything not named in focus drops to opacity dim (default 0.3; 0 hides it, for an add build). focus takes element or group names; the title and page furniture stay lit.

- Copies carry stepOf, the first slide's id. Lint counts the run as one slide, and so should you.
- Finish the first slide before the run. Copies are copies: they do not follow later edits.
- To change the run, edit the first slide and run stepRun on it again. It replaces the copies it made: their own edits and notes go. A copy with a locked element refuses.
- transition none (default) cuts between steps. That keeps the deck to a cut and one more kind of transition (lint `transition-types`).
- morph (600 ms) glides between steps, only in a deck that uses no other transition besides cuts.
- The result lists each copy with its slide index.

## moveSlide

`{"op":"moveSlide","slide":"s_x","index":0}`

## updateSlide

`{"op":"updateSlide","slide":0,"props":{"background":"surface","notes":"..."}}`

background takes a colour, or a gradient as a shape's fill, e.g. `"gradient.floor"` for a cover or section of a theme that has it.

## setAnimations

`{"op":"setAnimations","slide":0,"animations":[{"target":"title","kind":"entrance","effect":"fade"},{"target":"step-1","kind":"entrance","effect":"float","trigger":"withPrevious","delay":100}]}`

- Replaces the slide's whole list, in playback order. Pass an animation's existing id to keep it; slide_get shows animation ids.
- kind: entrance, emphasis or exit.
- effect: entrance and exit take appear, fade, fly, wipe, zoom or float. Emphasis takes pulse, spin or grow.
- from (fly, wipe): left, right, top or bottom.
- trigger: onClick (default); withPrevious starts with the previous item, plus its own delay; afterPrevious starts after everything before it in that click has finished, plus its own delay.
- delay and duration in ms. delay defaults to 0. duration defaults to 500, an exit 250, appear 0.
- Animation targets are top-level elements only.

## setTransition

`{"op":"setTransition","slide":1,"transition":{"effect":"morph","duration":700}}`

- effect: none, fade, push, wipe or morph.
- morph animates elements with the same name from the previous slide.
- from for push and wipe.
- duration in ms: default 400, morph 700, none 0.

## setTheme

With a built-in theme and the deck's recipe: `{"op":"setTheme","preset":"noir","recipe":"keynote","theme":{"colors":{"accent1":"#b8e65a"}}}`

- preset sets bg, surface, text, muted, accent1–3, the fonts and its gradients. Tokens and gradients you added stay. The optional theme then overrides parts of it.
- Start from the preset whose mood fits the subject. Change the accent only if the subject needs it. The presets and their moods are in the apply description.
- recipe picks the deck's layouts and rhythm. It is recorded for you, shown by outline and not exported. `"recipe":null` clears it. Once set, outline shows the deck's recipe in full (beats and their layouts, pace, furniture). The colabo-deck skill's `kb/recipes/<id>.md` explains it.
- `"minutes"` records the talk's length, 1–240; null clears it. outline then says how many slides fill it at the recipe's pace.

Without preset it merges into the current theme: `{"op":"setTheme","theme":{"colors":{"accent1":"#0f766e"},"fonts":{"heading":"Paperlogy","headingWeight":700}}}`

- fonts: heading and body (the PPTX major and minor fonts); headingEa, the Hangul face of a Latin-only heading; mono (code); headingWeight and headingEaWeight (100–900); headingMin in px: "heading" runs smaller than this use the body font at 800, for a display-only heading face.
- The body font draws all text without a run font. Runs with font "heading" or "mono" take the theme's heading or mono, so a theme change restyles them.
- Use the bundled fonts listed in the apply description.
- setTheme colour values must be #hex.

## Element fields

- id: generated.
- name: unique per slide, groups included. Optional; defaults to text-1, shape-1, …
- x, y, w, h: default 64, 64, 400, 100.
- rotation (deg), opacity (0–1).
- locked: set by the user. You may set locked:true but never unlock. Any op that would change, reorder, group, ungroup or delete a locked element fails, and so does one on anything inside a locked group, a group holding one, or a slide holding one: "locked: '<name>' is locked by the user; …". setAnimations on it is fine.
- Colours are theme tokens (bg, surface, text, muted, accent1, or any token you add with setTheme) or #hex.

### Text fields

`paragraphs[{align, lineHeight, list, runs[{text, bold, weight, italic, underline, color, size, font, tracking, field}]}]`, and verticalAlign top, middle or bottom.

- align: left, center or right.
- list: bullet, dash or number. A list item's marker "•", "–" or "1." hangs in an indent of 1.5 × its size. Numbers count the numbered paragraphs in a row. PPTX gets bullets.
- lineHeight: the line box is lineHeight × the paragraph's largest size, 0.8–2.5, default 1.2. Large Latin display 0.95–1.05; multi-line Korean titles 1.3; Korean body 1.5.
- weight: 100–900 in steps of 100. bold:true is 700; weight wins over bold. Weights other than 400 and 700 export to PPTX as static family names such as "Pretendard SemiBold".
- tracking: letter spacing in 1/1000 em, −100…300. Latin display −20…−10, Latin capital labels +40…+80, Korean 0…−10, body 0.
- color: a colour, or a gradient as a shape's fill (one name or number a slide).
- font: "heading" is the theme's heading family and weight, for titles, display text and key numbers; leave weight and bold unset so the theme decides. "mono" is the theme's code font, else the body. Or a bundled font (listed in the apply description; drawn the same in PNG and PDF). Any other font name renders only where it is installed.
- field "slideNumber": the run shows its slide's number (its text is replaced) and stays right when slides are added, moved, duplicated or deleted. PPTX keeps it a live slide-number field. There is no total-pages field.

A page number at the bottom right: `{"type":"text","name":"page-number","x":1120,"y":668,"w":80,"h":24,"paragraphs":[{"align":"right","runs":[{"text":"","field":"slideNumber","size":16,"color":"muted"}]}]}`. Put it at the same place on every content slide.
