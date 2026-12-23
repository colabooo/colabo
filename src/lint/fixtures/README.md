# House-style reference decks

Two versions of the same deck, as deck.json (logo images removed, `recipe` removed so a test sets it):

- `house-good.json`: the version its author signed off. White ground, black type, one grey, title left and content
  right, SemiBold and Regular only, no rules, no boxes, nothing under 20px, sources in the notes.
- `house-tells.json`: the first version of it, which the author sent back: 46 rules and thin bars, 42 text runs under
  20px, a meta line top right and a source line at the foot of every slide, circled numerals, grey cards.

Lint in the `plain` recipe must leave the first alone and name what is wrong with the second.

`trial3-build.json` is not a deck: it is the ops of the one `apply` that built a third blind build's 13-slide plain deck.
Its six explaining sentences ended in one short word alone (ko-orphan); the plain layouts now break those lines
themselves (src/core/plain.test.ts).
