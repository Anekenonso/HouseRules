# Colour system — pairing matrix and prohibited combinations

Learned rule: hue folklore ("green = money") is weak; contrast,
saturation, lightness, consistency and restraint do the work.
Financial/essential text targets **7:1**; 4.5:1 is the absolute floor.
Accent (lime) stays scarce (about 3–7% of a screen); amber means
caution/pending only; clay/red means danger or destructive only —
pause and other reversible states never shout in red.

## Measured pairings (WCAG ratio)

| Foreground | Background | Ratio | Use |
|---|---|---:|---|
| ink `#0b2e21` | card `#ffffff` | 14.72 | primary text |
| ink `#0b2e21` | page `#eef6f0` | 13.37 | primary text on page |
| muted `#2f4f3f` | card `#ffffff` | 9.09 | secondary text |
| muted `#2f4f3f` | page `#eef6f0` | 8.25 | secondary text on page |
| muted `#2f4f3f` | mint `#e3f6e8` | 8.05 | secondary text on mint |
| pine `#0b5c3f` | card `#ffffff` | 8.02 | links, eyebrows |
| pine-dark `#073d2a` | mint `#e3f6e8` | 10.89 | badges, active nav |
| pine-dark `#073d2a` | lime `#c8f169` | 9.50 | lime button label |
| white `#ffffff` | pine `#0b5c3f` | 8.02 | primary button |
| white `#ffffff` | pine-dark `#073d2a` | 12.28 | hero text |
| ink `#0b2e21` | amber-soft `#fff3d6` | 13.35 | pending badge text |
| clay `#a93226` | clay-soft `#fdecea` | 6.13 | danger badge/alert (bold, short) |
| white `#ffffff` | clay `#a93226` | 6.62 | destructive button |
| dark muted `#a9c6b3` | dark card `#10291d` | 8.41 | dark-mode secondary |

## Prohibited

- White text on lime (`1.29:1`) or amber (`1.77:1`) — bright accents
  always take dark pine/ink text.
- Muted text lighter than `#2f4f3f` on mint/page for essential copy
  (the old `#3d5c4d` on mint was `6.56:1` and read as buried).
- Paragraphs on mint, amber, lime or clay-soft fills — explanations,
  amounts, fees and receipts sit on white/card with dark text;
  colour fills carry only short labels, icons and progress.
- Amber for decoration, avatars or brand badges; red for pause,
  waiting or reversible states.
- Status by colour alone — every status also has a word or icon.
- Placeholder text fainter than secondary text.


## 2026-12-19 light-scheme fix

Austin's phone (dark mode) buried button/nav text: dark card `#10291d` with pine-dark text `#0b3d2a` = 1.26:1. Fix: light scheme only (`color-scheme: light`, dark overrides removed), page `#f2f7f2`, primary buttons/nav-active solid pine-dark with white bold text (12.28:1), secondary button ink on white with pine-dark border, hero secondary text solid `#e6f4ea` on pine-dark (10.5:1, no translucent white), clay darkened to `#8f2318` (white on clay 8.67:1, clay on clay-soft 7.58:1). Every essential pair >=7:1, enforced in `tests/unit/colour-contrast.test.ts`.
