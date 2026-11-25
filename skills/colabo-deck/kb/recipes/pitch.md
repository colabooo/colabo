# Pitch

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `pitch`. Type scale: `talk`.

## Use when
- Raising money or selling: presented live, then usually sent as a file (colabo-deck: presented, then sent).
- Two shapes: an investor pitch (the sequence below) and a sales proposal to one customer (its own order, below). Both keep the recipe's type, pace, furniture and sources.

## Sequence
1. `open`
2. `problem`
3. `solution`
4. `why-now`
5. `traction`
6. `market`
7. `competition`
8. `model`
9. `team`
10. `plan`
11. `close` (the ask)

Past about 12 slides, a section opener before each group of beats — `section-panel`, the full-bleed accent panel (the recipe's section background); `section` sits on the page's own ground with its next lines small, and is not this recipe's: problem–solution, traction–market, model–team–plan (colabo-design: a section every 4–8 slides).

The order follows the Sequoia outline.

### A proposal to one customer
Sell to their problem, not to a market. Beats, with the recipe's layouts:
1. `open` — what you propose, for whom, the date.
   - **Presented, then sent** (the usual proposal): the ask goes first as well as last — right after the cover one `statement-center` with the decision asked and its key figure ("영업팀 40명, 4주 무료 시범 사용 / 시작을 승인해 주십시오"), so the reader of the PDF has the answer on page 2; the close repeats it with owners and dates. A proposal only presented may keep the ask for the close.
2. **Their situation** (`problem`) — their own figures: staff, volume, the hours or costs today (`metric-grid`, `hero-stat`, `statement`); a problem's figure in the text colour (`hero-stat` with `"accent":"0"`), the accent kept for the answer.
3. **What we do** (`solution`) — how it works for them, step by step (`process`, `statement-center`, `split-image`).
4. **Proof from similar customers** (`traction`) — results at customers like them, with how many and over what time (`metric-grid`, `hero-stat`, `chart-focus`).
5. **The effect for them** — those results applied to their figures, labelled as an estimate, the arithmetic in short in the source line where the PDF's reader sees it ("자료: 자사 예상(월 480만 원 × 12)") and in full in the notes, which stay in the PPTX and do not reach the PDF; more than a line of it goes on an appendix slide after the close (`before-after`, `hero-stat`, `table-clean`).
6. **Why us** (`competition`) — against the alternatives they would consider, named by kind unless the user names them (`feature-matrix`, `table-clean`). A `feature-matrix` needs a fact for every cell: when the user told you only some (one rival costs more, another lacks a feature they need), do not mark a ● or – you were not given; use `table-clean` with a column of what is known about each ("알려진 한계와 강점") or `comparison`, and say in the hand-over what you would need to fill a matrix.
7. **Rollout** (`plan`) — the weeks from approval to running (`timeline-years`).
8. **Price** (`model`) — what it costs them and what it saves, in one table (`pricing`, `spec-list`, `table-clean`).
9. **The approval asked** (`close`) — the decision you need today and what follows it (`closing`).
Leave out the investor beats (market size, why now, use of funds) unless the user asks for them.
- **No product screens given.** Never draw or invent one. Show the product by its flow (`process`, the steps it takes their order through), by a photo of their world (`split-image`: their shop floor, their site), or by one statement of what changes for them.
- **No owners or contact given.** `closing`'s who-slots name the role or the phase ("승인", "준비", "시작"), not invented people; leave the contact off, and list both as open in the hand-over.

## Pacing and mix
- **Time per slide** → `pace.secondsPerSlide.pitch`.
- **Length.** From the time: outline's count with `minutes` set, aim `pace.aim.pitch`. Count only the time the slides are on screen, not the discussion: a 30-minute meeting with a customer is about a 20-minute talk (colabo-deck, step 2).
- **Mix** → the mix in `numbers.md` (Recipes → pitch; outline reports the deck's).

## Words
- **Budget** → `words.max.pitch`, target `words.target.pitch`.
- **Titles.** Conclusion sentences (`words.actionTitle`), not labels such as "Market".

## Layouts by beat (an investor deck)
This table is the investor sequence's. A proposal to one customer takes the layouts its own beats list above: there, why-us is `table-clean` or `comparison` unless you were given a fact for every cell of a `feature-matrix`, and the team is the names or numbers you were given.

| Beat | Layouts | Why |
|---|---|---|
| problem | `statement`, `hero-stat` | One claim the investor can repeat |
| traction | `hero-stat`, `kpi-verdict`, `chart-focus` | Growth shown as one highlighted series with its verdict |
| competition | `matrix-2x2`, `feature-matrix` | Positioning without invented competitor names |
| model | `table-clean` or `spec-list` (a `pricing` layout where `outline` with `components: true` lists one) | How money is made, in figures |
| close | `closing` | Amount, use of funds, next step with dates |

## Themes
- **Choice.** `cobalt` (poster energy), `forest` (finance, health), `marigold` (consumer, events), `tomato` (food, retail, dark). These are suggestions: a B2B, logistics or infrastructure proposal on a meeting-room TV takes a light theme (`cobalt`, `forest`, `report`, `stone`); `harbor` or `graphite` (dark) only in a hall where the lights go down. When the room is not known, light.
- **Cobalt titles.** Black Han Sans only at display size (the cobalt theme sets it so).

## Open and close
- **Open.** A cover with the company line and date.
- **Close.** The ask and the next step. Contact on the same slide when the user gave one (never invent it).

## Motion
- **Transitions.** `fade` 300 ms.
- **Builds.** Only where the live version needs a reveal. The sent version should read without clicks.

## Do / Don't
- **Do** source every number (the recipe's Furniture line in `numbers.md`: source = required).
- **Do** keep page numbers. Investors refer to "slide 7". Every page between the cover and the close carries the page furniture — `statement`, `statement-center` and `hero-stat` slides included (the deck is read as a PDF too, in page order); only the cover, section openers (`section-panel`) and the close carry none.
- **Don't** use three icon cards for the solution. Show the product.
- **Don't** fill the team with initial tiles in the final deck. With the people's photos, `team`; with names but no photos, a names-and-credentials list (`spec-list`: name as key, credentials as value, or a names layout where the components list one); with only facts about the team (9명, 지사 4곳), a number slide that does not look like the figures before it: `metric-grid` with `"variant":"lead"` (one fact large, the others beside it), or the one fact that matters as a `hero-stat`. Never invent names.
