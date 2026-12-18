# Changes in this release

- Composer: a resizable composer's edge states the text box's real size and floor from the start, where it used to state a size of nothing until it took focus.
- Ouro Feel: the motionFrequent measure leaves out a loop that runs as long as its state does, such as a spinner, as the duration measure already does.
- Tooltip, Popover, HoverCard and Autocomplete: with reduced motion their popup fades over `--ouro-duration-fast`, where it used to fade slower than with motion, over `--ouro-duration-base`.
