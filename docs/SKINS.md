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
  pieces/        optional: wK.svg wQ.svg wR.svg wB.svg wN.svg wP.svg bK.svg ... bP.svg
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

In CSS each colour is a variable in kebab case: `boardLight` becomes `var(--board-light)`.

`skin.css` loads after `web/static/css/base.css`. The variables at the top of that file (`--radius`, `--gap`, `--tray-pad` and so on) cover most changes. Please leave the grid, the order of elements and the 44px tap targets alone, so one layout works on every screen. The page allows no outside resources: keep fonts and images in the skin's folder.

The skin in use is kept for offline play after it has been opened once online.
