# Editorial

Status: changed (furniture, quote-on-image). Data: [`recipes.json`](../../../colabo-design/kb/numbers.md) `editorial`. Scale: `talk`.

## Use when
- Talks in the humanities, culture, annual reports, essays told with pictures.

## Sequence
1. `open`
2. Per section: `section-open` → `section-body`, alternating text slides and image slides.
3. `close`

## Pacing and mix
- **Time per slide** → `rules.json#pace.secondsPerSlide.editorial`.
- **Mix** → `recipes.json#editorial.mix`. This recipe has the most breathers of any.

## Words
- **Budget** → `rules.json#words.max.editorial`, target `words.target.editorial`.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| section-body | `split-image`, `quote-portrait`, `quote-on-image`, `image-full`, `label-list`, `statement`, `image-grid` | Pictures carry the mood. Text slides between them carry the argument |

## Themes
- **Choice.** `paper`, `ink`, `moss`, `stone`.

## Open and close
- **Open.** A cover with an image.
- **Close.** One line (`closing-line`), or `closing` when there is an action.

## Motion
- **Transitions.** `fade` 400 ms.
- **Builds.** Rarely.

## Do / Don't
- **Do** use one photo treatment per deck (`photo-treatment`).
- **Do** keep a section label in one corner. Page numbers are optional and off by default.
- **Don't** put text on a photo without a scrim or band (`text-on-image`).
