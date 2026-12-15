# Double Shutter

"Shut the Super Box!" — a desktop (Qt) solitaire version of the dice game
[Double Shutter](https://blueorangegames.com/games/doubleshutter), a two-row take on
[Shut the Box](https://en.wikipedia.org/wiki/Shut_the_box).

## Play in GitHub Pages

The web app is live!\
https://dillyphilly.github.io/doubleshutter/

## Play in your local browser

The web version lives in `docs/` (plain HTML/CSS/JS, no build step). To try it locally:

```bash
python3 -m http.server 8000 --directory docs
```

Then open http://localhost:8000. To share it, publish the `docs/` folder on any static host
(GitHub Pages: Settings → Pages → deploy from branch `main`, folder `/docs`; Netlify or
Vercel: set the publish directory to `docs`).

## Play the Desktop version (Qt)

Requires Python 3.12+.

```bash
python3 -m venv .venv
.venv/bin/pip install -e .
```

## Run

```bash
.venv/bin/python run.py
```

## How to play

- The board has two rows of tiles numbered 1–9. Only the bottom row is visible at first.
- Press **Roll**. You roll two dice, or one die when the visible tiles add up to 6 or less.
- Click tiles that add up to your roll. The move is made as soon as your selection matches
  the roll. Tiles that can't be part of a valid combination are greyed out.
- Shutting a bottom tile reveals the top tile in the same column.
- The game ends when you shut every tile (you win) or when no combination matches your roll.
- **Score:** the remaining visible tiles, read left to right and joined into one number
  (e.g. tiles 2, 5 and 9 left = 259). Lower is better; 0 means you shut the box.

## Project layout

| File | Purpose |
| --- | --- |
| `run.py` | Qt GUI (PySide6) and entry point |
| `game.py` | Game engine: rules, dice, move search and scoring, with no UI code |
| `docs/` | Web version: `index.html`, `style.css`, `app.js` (UI), `game.js` (engine port of `game.py`) |

## Note

The rules here are a simplified solitaire variant. They don't include the official game's
multiplayer modes or its doubled Super Box bonus. See the
[official rules](https://blueorangegames.eu/wp-content/uploads/2017/05/DOUBLESHUTTER_rules_ML.pdf).
