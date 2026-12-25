# Skins

A **skin** sets materials, borders, shadows, corners, type, spacing and pieces. A **palette** belongs to one skin and holds only colours.

Put a folder into the directory mounted at `/skins` and restart the container:

```text
my-skin/
  skin.json
  skin.css
  palettes/
    day.json
    dusk.json
  pieces.json    optional: shapes that take their colours from the palette
  pieces/        optional, instead of pieces.json: wK.svg wQ.svg wR.svg wB.svg wN.svg wP.svg bK.svg ... bP.svg
```

Folder and palette names use `a-z`, `0-9` and `-`. A skin that is broken, or has the name of a built-in one, is skipped; the log says why.

`skin.json`:

```json
{
  "label": "My skin",
  "order": 10,
  "required": ["edge"],
  "default": { "light": "day", "dark": "dusk" }
}
```

- `required`: extra colours that every palette of this skin must have.
- `default`: palettes used when the player follows the system setting. Both can name the same palette.

`palettes/day.json`:

```json
{
  "label": "Day",
  "scheme": "light",
  "colors": { "bg": "#ffffff", "edge": "#dddddd" }
}
```

Every palette needs: `bg`, `text`, `sub`, `accent`, `onAccent`, `boardLight`, `boardDark`, `hlLight`, `hlDark`, `coordLight`, `coordDark`, `pieceWhite`, `pieceBlack`, `best`, `good`, `inaccuracy`, `mistake`, `blunder`.

In CSS each colour is a variable in kebab case: `boardLight` becomes `var(--board-light)`. An SVG used as a background cannot read these variables: ship one file per scheme and pick it with `:root[data-scheme=dark]`, as `skins/builtin/suprematism` does.

### A colour of the player's choice

With `custom` in `skin.json`, Settings offers **Custom…**, where the player picks one colour. The skin says how the rest follows, once for light and once for dark:

```json
"custom": {
  "light": {
    "from": "day",
    "seed": "accent",
    "colors": {
      "accent": { "l": [0.25, 0.86] },
      "onAccent": { "on": "accent" },
      "hlLight": { "l": [0.85, 0.87], "c": 0.4 }
    }
  },
  "dark": { "from": "dusk", "seed": "accent", "colors": { "accent": {} } }
}
```

`from` is the palette to start with and `seed` the colour in it that the player replaces (`#RRGGBB`). `colors` lists what changes, worked out from top to bottom, so a rule can use the colours above it. It may add names of its own. The rules:

- `{}`: the chosen colour as it is.
- `{ "l": [min, max], "c": 0.4 }`: the same hue, with its lightness (OKLCH, 0 to 1) kept inside the range and its chroma multiplied by `c`. This is what keeps pieces visible on any colour.
- `{ "on": "accent" }`: black or white, whichever reads better on that colour.
- `{ "veil": "#FFFFFF", "alpha": 0.5, "over": "ink", "text": "sub" }`: a see-through layer, made denser than `alpha` only if `text` would not reach a contrast of 4.5 on it.
- `{ "plate": "bg", "over": "ink", "text": "text" }`: the `plate` colour if `text` is hard to read on `over`, otherwise `transparent`.

`--mark`, if there is one, colours the move dots and the selected square in place of `accent`.

`pieces.json` has an entry for each of `k`, `q`, `r`, `b`, `n` and `p`: `vb` is the SVG view box, `d` the outline, and `line` an optional extra stroke, such as an eye. Fill comes from `pieceWhite` and `pieceBlack`; style the parts with `.piece .body` and `.piece .line`. See `skins/builtin/swiss/pieces.json`. SVG files in `pieces/` keep their own colours in every palette.

`skin.css` loads after `web/static/css/base.css`. The variables at the top of that file (`--radius`, `--gap`, `--tray-pad` and so on) cover most changes. Best leave the page grid alone, so one layout works on every screen. The built-in Swiss, Suprematism and Glassmorphism skins do change it, to line things up with the board or to scale the page as one picture; a skin that does so has to be checked at every size: desktop, tablet both ways, phone both ways. The evaluation bar gets White's share as `--white`, so a skin may lay it sideways, as Glassmorphism does on phones. Never change the order of elements, and keep tap targets near 44px on touch screens. The page allows no outside resources: keep fonts and images in the skin's folder.

The skin in use is kept for offline play after it has been opened once online.
