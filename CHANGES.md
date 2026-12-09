# Changes in this release

- Ouro Feel: `motionSettleJumps` leaves out a move of the element a key moved focus to, or of the settling element around it, so a list row that lands at once on keyboard focus reads clean; another element's jump in that frame still counts.
- Ouro Feel: `motionSettleJumps` judges a step paired with a scroll by its share per frame it spans.
- Ouro Feel: `motionSettleJumps` reads an element marked `data-ouro-settling` again, outside a release, in its frames, where a scroll that carried it is left out, instead of at the mark.
