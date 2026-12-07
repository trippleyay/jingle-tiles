# Jingle Tiles

A festive rhythm game for one or two players. Tiles bounce between players like a hot potato, then both play together, and every level is faster.

Built for Netlify Unwrapped (Track 1) with **Netlify Server** powering multiplayer.

## How to play

- Tap your tiles (dark, or gold when playing together) in order, once they reach the lower half
- Tiles with a line and ring are long notes: hold until they pass
- Faded tiles are your friend's and play themselves
- Three shared lives. A tile that gets away, or a tap in the wrong lane, costs one
- A short grace period follows each lost life
- Clear a whole "Together" section without a miss to earn a life back
- Every tile is one standard size and lasts one beat, held tiles are whole multiples of it, quick notes within a beat share a tile, and each level is faster, and from level 3 some beats need two fingers

Solo mode runs entirely in the browser, with a bot as your partner.

## Run locally

Requires Node.js 24+ and Netlify CLI 27.17+ (`npm i -g netlify-cli`).

```bash
npm install
npm run dev        # builds, then serves site and game server on http://localhost:8888
```

For hot reload, keep that running and start `npm run dev:web` in a second terminal (http://localhost:5173).

```bash
npm test
npm run typecheck
```

## Deploy

Use a Netlify team on a credit-based plan.

```bash
netlify login
netlify init
netlify deploy --prod
```

Do not publish new production deploys after the submission deadline.

## How Netlify Server is used

- Holds game rooms in memory and pairs two players over WebSockets
- Syncs each device's clock and schedules a shared start
- Referees the run: shared lives, score, team bonuses and game over
- Penalises tiles that are never reported, and lets a dropped player rejoin

Both devices generate identical charts from a song, level and seed, so audio and tiles never wait on the network. Hits are judged on each device, so scores are not cheat-proof; there is no global leaderboard.

A deploy or server replacement clears active rooms.

## Layout

| Path | Contents |
|---|---|
| `shared/` | Songs, chart generation, rules, socket protocol |
| `netlify/server/` | WebSocket endpoint and rooms |
| `src/` | Game client: session, audio, canvas renderer, menus |
| `tests/` | Rules and room tests |

Imports in `shared/` and `netlify/` keep their `.ts` extensions because `netlify dev` runs them directly on Node.

See [CREDITS.md](CREDITS.md).
