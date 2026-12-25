# Plain

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `plain`. Type scale: `talk`; the `plain-*` layouts set their own sizes. The never-list and where things go instead: colabo-design's `SKILL.md`, The house style.

## Use when
- Every new deck, unless the user asks for another style (a keynote, a formal report, a brand look).
- Any talk, class presentation or report shown on a screen and then sent as a file.

## Sequence
1. `open`: the cover.
2. `body`: the content slides, one idea each, the same composition every time (the title on the left third, the content on the right two thirds).
3. `close` (optional): one sentence to remember, or what happens next.
4. `sources` (optional): every source of the deck, when it needs a list.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.plain`, aim `pace.aim.plain`.
- **Mix** → the mix in `numbers.md` (Recipes → plain; outline reports the deck's). Mostly content slides; a statement now and then.
- **No section slides, no agenda.** A long deck is split by its titles, not by openers.

## Words
- **Budget** → `words.max.plain` (70), aim for `words.target.plain` (40). The title, the `note`, the `explain` sentence and every item count.
- **Too much for one slide** is two slides. When an insert says a slot does not fit, split the content; never shrink the type.
- **Titles** are short labels ("지금 상태", "1분기 매출"), broken by meaning with `\n`, two or three lines at most. The point is said in the `explain` sentence under the title, from the user's own words or material.

## Layouts by beat
| Beat | Content | Layout | Why |
|---|---|---|---|
| open | the title, who it is for, a date and a name | `plain-cover` | One grey line for the date and name, nothing else |
| body | two to five points, steps or options | `plain-list` | A SemiBold head and up to two lines under each |
| body | one to four figures | `plain-numbers` | The figures large, each with its label; the unit written with the number |
| body | values to compare | `plain-bars` | Bars from zero with each value beside its bar |
| body | facts in rows and columns | `plain-table` | No rules, no fills; figures right-aligned |
| body | a picture or a screen | `plain-image` | The whole picture, not cropped |
| body | code | `plain-code` | The snippet as given, in the mono face |
| body | parts and how they connect | `plain-diagram` | Named nodes on a grid; the connectors drawn for you |
| body | anything no layout draws | `plain-free` | The title block; your own shapes and text on the right |
| body, close | one sentence, a quotation | `plain-statement` | Across the slide; `by` names who said it |
| sources | the deck's sources | `plain-sources` | One a line, at 20px, without the URL (it goes in the notes) |

## Themes
- **Choice.** `plain` only. Change `accent1` only when the subject needs one colour, and let it mean the same thing on every slide.

## Open and close
- **Open.** The cover, then straight to the first content slide.
- **Close.** A `plain-statement` with the one thing to remember or the next step, then one `plain-sources` slide if the deck cites anything (a PDF carries no notes). No thank-you or Q&A slide unless the user asks.

## Motion
- **Transitions.** None.
- **Builds.** None.

## Do / Don't
- **Do** keep one explaining sentence on every content slide (`explain`), and put each slide's sources in its notes as "출처: …" (`updateSlide` notes).
- **Do** put a date or a unit in the grey `note` under the title.
- **Don't** add lines, boxes, page numbers, section labels, source lines, counters (①, 01) or Bold: lint refuses each in a plain deck.
