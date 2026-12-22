# Unhook

Sixteen 3D bent-wire puzzles for the browser. Grab a steel piece, turn it any way you like, and work it free.
No build step, no server, no accounts: it is a folder of static files.

**Play it: https://playunhook.github.io**

## Play locally

    node tools/serve.mjs        # http://localhost:5178

## Host it for free

Upload `index.html`, `css/` and `js/` to any static host (GitHub Pages, Cloudflare Pages, Netlify).

## How it works

| File | Job |
| --- | --- |
| `js/engine.js` | Rigid-wire physics: contacts, sliding, and the rule that wires never pass through each other |
| `js/shapes.js` | The wires, as corner points with bend radii |
| `js/planner.js` | A solver that plays with the same physics as the player |
| `js/hints.js`, `js/hint-worker.js` | Hints from wherever the player has got to |
| `js/levels.js` | Generated: start poses, measured effort, checked solutions |
| `js/metal.js`, `js/view.js` | Three.js rendering |
| `js/game.js` | One puzzle in play: input, undo, hints, winning |
| `js/main.js` | Screens, settings, saved progress |

## Making a level

1. Add a wire to `js/shapes.js` and a line to `tools/specs.mjs` with the difficulty you want.
2. `node tools/build-level.mjs <id> 45` samples tangled starts, solves each with five seeds, and keeps the best match.
3. `node tools/assemble.mjs` orders all levels by measured effort.
4. `npm test` replays every solution and refuses any that touches metal.

`tools/playtest.js` drives the real page: import it in the browser console and call `solveAll()`, `controls()` or `shake('rings')`.
