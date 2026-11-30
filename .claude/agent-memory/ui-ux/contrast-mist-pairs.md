---
name: contrast-mist-pairs
description: Muted-text token pairs that fail AA on tinted rows (mist-500 on mist-100 is 4.19:1); check hover/active tints in lists and popups
metadata:
  type: project
---

mist-500 (#6e6e86) text on a mist-100 (#ececf2) background measures about 4.19:1, below AA 4.5:1 for normal text. It passes on white (4.93) and on mist-050/canvas (4.56). mist-600 on mist-100 is 6.4:1.

**Why:** found in R8b (2026-11-30): global search's active option tinted bg-mist-100 while its captions stayed text-mist-500. Each element passes when checked alone, so it is easy to miss.

**How to apply:** when a row, option or button gets `bg-mist-100` (active, selected, hover), check every muted caption inside it. It should be mist-600 or darker. No lint rule catches this, because the tint and the text usually sit on different elements.

Tint as the only state indicator: mist-100 on white is about 1.18:1, and gold-100 next to gold-050 is about 1.07:1. Both fail the 3:1 non-text minimum. In R8a (2026-11-30) the custom Select's keyboard-active option was shown by tint alone, and R7 had drawn an inset gold-700 outline there. A listbox's active option (aria-activedescendant) is its focus indicator, so it needs an edge (an inset gold-700 ring or bar), not just a tint.
