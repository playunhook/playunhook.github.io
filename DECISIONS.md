# Decisions

## 2026-12-22: Custom wire physics instead of a general engine
**Decision:** pieces are chains of capsules, moved by a small position-based contact solver.
**Why:** the whole game rests on thin wires never passing through each other. We can guarantee it: every committed pose keeps
the centrelines at least 0.194 apart (wire diameter 0.2), and no point moves more than 0.15 before the next check, so a
centreline cannot cross another. A test links two closed rings and yanks them 4,000 times.
**Rejected:** Rapier, cannon-es, Ammo. Impulse solvers let thin concave bodies tunnel when a player pulls hard, and need the shapes cut into convex parts.

## 2026-12-22: Only the piece being held moves
**Decision:** other pieces stay where they are, as if in your other hand.
**Why:** predictable control, and the solver can treat a level as one moving piece at a time.
**Rejected:** full dynamics with gravity. More lifelike, but pieces drift while you think.

## 2026-12-22: A level ships only with a replayed solution
**Decision:** a random-tree planner solves each level using the same `drive()` call as the player's hand; tests replay the result at fine steps.
**Why:** hand-made tangles are often impossible. Same code on both sides means a solver win is a player win.
**Rejected:** trusting hand-authored solutions; a separate, faster planner with its own collision code that could disagree with the game.

## 2026-12-22: Difficulty is measured
**Decision:** order levels by the median number of moves the planner tries over five seeds.
**Why:** objective and repeatable. **Limit:** planner effort only approximates human difficulty; revisit with real play data.
"Key on a spring" is placed by hand because it uses an exact screw path, not the planner. "The last tangle" hit the 15,000 cap
(1 seed in 5 solved), so its number is a floor.

## 2026-12-22: Hints are solved live
**Decision:** first try to rejoin the stored solution, then search from the current pose in a web worker.
**Why:** a canned hint is useless once the player has wandered. **Rejected:** stored solution only.

## 2026-12-22: Plain modules, no build step
**Decision:** native ES modules, Three.js 0.180.0 pinned from jsDelivr.
**Why:** free static hosting, and Node can import the same engine file for tests. **Rejected:** a bundler, which adds a step and hides the source.

## 2026-12-22: Two repos, one push
**Decision:** the source lives in `chetanchandane/unhook`; `playunhook/playunhook.github.io` is a mirror that serves https://playunhook.github.io. `origin` pushes to both.
**Why:** a short, free address, with the source still on the author's own profile. **Limit:** saved progress belongs to one web address, so moving again resets players.
**Rejected:** a paid domain (cost), Cloudflare Pages (another account), moving the repo into the organisation (leaves the profile).
