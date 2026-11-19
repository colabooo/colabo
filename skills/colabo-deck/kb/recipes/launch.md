# Launch

Data: [`numbers.md`](../../../colabo-design/kb/numbers.md), Recipes → `launch`. Type scale: `show`.

## Use when
- Announcing a product, a feature or a release: what it is, what it does, how good it is, when people can have it.
- Live or recorded.
- Not for a roadmap review inside the company (use `review`).

## Sequence
1. `open`
2. `why`: the problem or the moment, one claim or number.
3. `reveal`: the product alone, its name and one line.
4. Per feature: `feature-open` → `feature-body`.
5. `availability`: when and where to get it, price if any.
6. Optional `recap`.
7. `close`.

## Pacing and mix
- **Time per slide** → `rules.json#pace.secondsPerSlide.launch`.
- **Mix** → `recipes.json#launch.mix`.
- **Per feature.** One feature opens with its name and gets 2–6 slides. Then the next feature.

## Words
- **Budget** → `rules.json#words.max.launch`, target `words.target.launch`.
- **Feature names.** 1–4 words (`feature-name`), never a sentence.

## Layouts by beat
| Beat | Layouts | Why |
|---|---|---|
| reveal | `product-stage`, `feature-name`, `screenshot` | The product is shown alone, large, on a quiet ground (study §3.1 K2, §3.5) |
| feature-body | `screen-zoom`, `spec-callout`, `hero-stat`, `bar-compare`, `before-after` | Evidence of the feature: the screen, the detail, the number, the comparison with the previous version |
| availability | `availability`, `pricing` | Launch sections close on when / how much (§3.1 "Pre-order / date") |
| recap | `recap-grid`, `bento` (rework: every tile has a visual) | The everything-announced summary (§3.1 K3) |

## Themes
- `night`, `daylight` and `ledger` ship with gradients (phase V3-3); until then `setTheme` refuses them, so take the next theme listed.
- **Software.** `daylight`.
- **Hardware or premium tiers.** `night` or `noir`.
- **Consumer and food brands.** `tomato`.

## Open and close
- **Open.** Open on the moment, not the company history.
- **Close.** Close on availability and the one line. A recap grid may precede it.

## Motion
- **Between slides.** Cut between slides.
- **Product reveal.** The reveal may morph (600–800 ms) from a cropped detail to the whole product.
- **Numbers.** A number enters by fading in over `motion.entrance.duration`.

## Do / Don't
- **Do** use cut-out product images (transparent PNG) on `product-stage`. Use a single bloom (`gradient.*` bloom) at most.
- **Do** compare with the previous version on one measure (`bar-compare`): newest at full length in `text`, older ones in `muted`.
- **Don't** draw device frames around screenshots. Use the screen with radius and a stage panel.
- **Don't** invent benchmark numbers. Mark a placeholder and ask.
- **Don't** put a price, three dates and a feature list on the availability slide.
