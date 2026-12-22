# Unhook

3D wire-puzzle browser game. Static files, no build step. Read DECISIONS.md for the why and README.md for the file map.

- Run: `node tools/serve.mjs`. Test: `npm test` (a few seconds).
- `js/engine.js` is shared by the browser and Node. Never fork it: solver and player must use the same physics.
- `js/levels.js` is generated. Edit `tools/specs.mjs` or `js/shapes.js`, then `tools/build-level.mjs` and `tools/assemble.mjs`.
- Changing a shape or an engine constant invalidates stored solutions: rebuild the levels that use it and run the tests.
- Saved progress lives in localStorage under `unhook.v1`, keyed by level id. Keep the ids stable.
- `requestAnimationFrame` stops in a hidden tab; `tools/playtest.js` drives frames by hand for that reason.
- Live at https://playunhook.github.io. `origin` has two push URLs, `chetanchandane/unhook` (source) and `playunhook/playunhook.github.io` (the site), so one push deploys. A fresh clone needs the second added: `git remote set-url --add --push origin <url>` once for each.
