# <img src="docs/icons/icon.svg" alt="" width="40" align="top"> Double Shutter

"Shut the Super Box!" A solitaire dice game for phone and computer browsers, based on
[Double Shutter](https://blueorangegames.com/games/doubleshutter), a two-row take on
[Shut the Box](https://en.wikipedia.org/wiki/Shut_the_box).

**Play it:** https://doubleshutter.io

## Features

- **Guided tutorial** played on the real board, then a short tour of training mode, new game, stats and help on a
  first visit. Replay the tutorial any time from the **?** button. The first look at your stats offers a walkthrough
  of both tabs, which the **?** button can start again.
- **Training mode** with your win chance under best play, a chart of how it changed, feedback
  on weaker moves, and undo and redo. It has its own lesson.
- **Win card** with a celebration GIF and a share button.
- **Stats** from the chart button: the same nine numbers friends compare, with a calendar of the days you played,
  your move score, and your best comeback, which you can watch again. Tap any other number to
  see it over time.
- **No account needed.** Your games, settings and lesson progress are saved in your browser. A game
  in progress is still there when you come back.
- **Optional Google sign-in** keeps your games and stats safe and in step across your devices.
- **Friends** join by invite link, and compare stats on a leaderboard.

To keep it on your phone, open the site and use **Add to Home Screen**. It needs an internet
connection to load.

## How to play

- The board has two rows of tiles numbered 1–9. Only the bottom row is visible at first.
- Press **Roll**. You roll two dice, or one die when the visible tiles add up to 6 or less.
- Tap tiles that add up to your roll. The move is made as soon as your selection matches
  the roll. Tiles that can't be part of a valid combination are greyed out.
- Shutting a bottom tile reveals the top tile in the same column.
- The game ends when you shut every tile (you win) or when no combination matches your roll.

These are simplified solitaire rules. They leave out the official game's multiplayer modes
and its doubled Super Box bonus. See the
[official rules](https://blueorangegames.eu/wp-content/uploads/2017/05/DOUBLESHUTTER_rules_ML.pdf).

### Training mode

Turn it on with the graduation cap button before your first roll; it stays locked until the
next game. Use the arrows (or the left and right arrow keys) to step through your turns, hold
an arrow to move quickly, or swipe the chart. **Revert** takes you back to an earlier point,
and the dice stay the same.

### Stats

- **Distance from optimal** is the win chance your moves gave up compared with the best move each
  time, in percentage points.
- The **move score**, out of 100, counts harder moves for more. A move's difficulty, from 0 to 10, is how likely
  someone going on instinct, who leans towards the biggest tiles, is to miss the best move; it is an estimate, not
  measured from real players. A best move earns all of it, and a weaker one less, down to nothing once it gives up
  3 points of win chance. The score is what you earned out of the total difficulty you faced. It appears on the stats
  screen (with the average distance per move) and when a game ends. Training mode rates each move as you make it.
- A **perfect game** is a finished game where every move was optimal, and a **perfect win** also shuts
  the box. Equally good moves all count as optimal. Outside training mode, a star sits beside the turn
  number while a game is still perfect, and at the end of a perfect one it flies into the stats button.
  Once a game is no longer perfect, the star drops away and a red total beside the turn number adds up the distance. It goes if the box is shut.
- The **best comeback** is the win with the lowest win chance along the way.
- A day counts toward the **play streak** once you finish a game, and toward the **shut streak** if you
  win one.
- Restarting a game partway counts it as a loss. Training games are saved but not counted.

### Friends

- Sign in, open the stats and choose **Friends**. You pick a name; friends never see your email.
- **Invite a friend** opens a ready-to-send message on a phone, and copies it on a computer. Its link works
  for 7 days, for anyone who has it, and they have to accept. Removing a friend
  removes you from each other's lists and cancels your links.
- The **leaderboard** ranks you and your friends by one stat at a time. Move score, shut rate and perfect rate
  need 10 games. Friends see only the leaderboard; **Remove a friend** is under the invite button.
- Each player's own browser works out the stats that friends see, so someone determined could fake them.

## Development

The app is plain HTML, CSS and JavaScript in `docs/`, with no dependencies and no build step. Accounts
and syncing are a small Cloudflare Worker in `src/`, also without dependencies, with a D1 database.

### Run locally

You need a modern browser and Python 3, used only as a local file server. From the project
folder:

```bash
python3 -m http.server 8000 --directory docs
```

Then open http://localhost:8000. Opening `index.html` directly from disk doesn't work, because
browsers block JavaScript modules loaded that way.

This is enough for everything except accounts; sign-in is hidden when the API isn't there.

### Run with accounts

You need Node.js. Create a file named `.dev.vars` (Git ignores it) with the Google credentials from
[Accounts](#accounts):

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Create the local database, then start the game at http://localhost:8787:

```bash
npx wrangler d1 migrations apply DB --local
```

```bash
npx wrangler dev
```

### Try friends with made-up data

```bash
node dev/demo.mjs
```

This runs the game with accounts, sample friends and a stand-in for Google at http://localhost:8100, and
prints an address for a phone on the same Wi-Fi. Nothing is kept after it stops. To answer an invite, open
the link in a private window and sign in as someone new.

### Test on a phone

```bash
python3 serve.py
```

This turns off caching and prints the address to open on a phone on the same Wi-Fi. It accepts
a port number, for example `python3 serve.py 9000`.

### Making changes

- **Bump the version of any file you change.** Scripts and the stylesheet are loaded with a
  `?v=` number so browsers fetch the new copy. Raise the number where the file is referenced
  (in `index.html` or at the top of the scripts that import it). Then do the same for each script
  you just edited, up to `app.js` in `index.html`. Use the same number everywhere a file is imported.
- The number shown next to the title is the `app.js` version, so you can check what a device
  has loaded.
- To see the app as a first-time visitor, hold the **?** button for three seconds. This erases
  the settings and lesson progress on that device, but keeps the games.
- Run `node --test` (Node.js 24 or later) to test the saved game format, the stats and the API. Check
  everything else by playing in a browser.
- To change the database, add a numbered file to `migrations/`; don't edit one that has been applied.

## Deployment

Everything in `docs/` is published as is, so keep private files out of it.

### Cloudflare Workers

`wrangler.jsonc` publishes `docs/` to a Worker named `doubleshutter` on the custom domain
`doubleshutter.io`. The domain must be in the same Cloudflare account. Connect this repository
under **Workers & Pages** so that each push to `main` deploys, with these build settings:

| Setting | Value |
| --- | --- |
| Build command | empty |
| Deploy command | `npx wrangler deploy` |
| Root directory | `/` |

### Accounts

One-time setup, done **before** the first deploy that includes `src/`:

1. Create the database, then add the `database_id` it prints to `d1_databases` in `wrangler.jsonc`:

   ```bash
   npx wrangler d1 create doubleshutter
   ```

2. Create its tables. Run this again before deploying any new migration:

   ```bash
   npx wrangler d1 migrations apply DB --remote
   ```

3. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a project, fill
   in the consent screen (audience: External; privacy policy: `https://doubleshutter.io/privacy.html`),
   and create an OAuth client of type **Web application** with these authorized redirect URIs:
   - `https://doubleshutter.io/api/auth/google/callback`
   - `http://localhost:8787/api/auth/google/callback`
4. Publish the consent screen, or only listed test users can sign in.
5. After deploying, save the client's ID and secret. Until both are set, the game offers no sign-in:

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   ```

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

### GitHub Pages

The old address, https://dillyphilly.github.io/doubleshutter/, is still served from the `docs/` folder
on `main` (**Settings → Pages**). A script in `index.html` redirects it to `doubleshutter.io`, so keep
Pages turned on.

## Project layout

| Path | Purpose |
| --- | --- |
| `docs/index.html` | Page markup, including the rules and win dialogs |
| `docs/style.css` | Styles |
| `docs/app.js` | Board, dice, training mode and chart |
| `docs/game.js` | Rules, dice, move search and win chances, with no UI code |
| `docs/stats.js` | Saved game format, replaying and stats, with no UI code |
| `docs/store.js` | Saving games in the browser |
| `docs/statsgraph.js` | The graph of one stat over time |
| `docs/statsview.js` | Stats screen, calendar and account controls |
| `docs/sync.js` | Signing in and syncing games |
| `docs/privacy.html` | Privacy policy |
| `docs/leaderboard.js` | What friends can compare and how they rank, with no UI code |
| `docs/invite/` | Where invite links point, so they get their own link preview |
| `docs/friendsview.js` | Friends screen: names, invites and the leaderboard |
| `src/` | The API: Google sign-in, stored games and friends |
| `migrations/` | Database tables |
| `docs/tutorial.js` | Guided lessons |
| `docs/statstour.js` | The walkthrough of the stats screen |
| `docs/tour.js` | The first visit's tour of training mode, stats and help |
| `docs/celebrate.js` | Win card, confetti and sharing |
| `docs/star.js` | The perfect-game star and its animation |
| `docs/tally.js` | The running distance from optimal that replaces the star |
| `docs/gifs/` | Celebration GIFs (listed in `celebrate.js`) |
| `docs/icons/`, `docs/manifest.webmanifest` | Favicon and home screen icons |
| `test/` | Tests for the stats and the API |
| `dev/` | Demo with made-up friends, and the database stand-in it shares with the tests |
| `serve.py` | Local test server for phones |
| `wrangler.jsonc` | Cloudflare deployment settings |

## Credits

Double Shutter is a game designed by Thierry Denoual and published by Blue Orange Games.
This is an unofficial project, not affiliated with or endorsed by them.
