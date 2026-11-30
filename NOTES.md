# NOTES - Stage 1 (single agent)

## Status
`npm run build` passes and `npm test` passes (21 tests). Installed: typescript 7.0.2, vite 8.4.0, vitest 5.1.2.

| Definition of done | How it was checked |
|---|---|
| 1. `npm run dev` playable, no console errors | Browser, no console errors |
| 2. Arrows, A/D, Space, P | Browser with scripted key events |
| 3. Collision unit tests | `physics.test.ts` |
| 4. Two levels from JSON | Both rendered in the browser |
| 5. Win and lose screens, Enter restarts | Browser; win screens reached with levels temporarily cut to one brick, then restored |
| 6. Build and test pass | Run after the levels were restored |

Not checked: a full human playthrough (game feel, difficulty, clearing a real level).

## What broke
- The first session's auto mode classifier denied `npm install` twice ("Destructive or Unwanted Actions"),
  once inside a combined setup command and once alone. It succeeded after the user asked to execute the plan.
- Background browser tabs throttle `requestAnimationFrame` to about 1-2 fps, and the 0.25 s frame cap then
  slows the game down. Timing checks stepped the frames from a script. A stage 4 QA agent needs the same
  approach or a visible tab.

## Spec ambiguities and the decisions taken (no contract changes)
| Gap | Decision |
|---|---|
| No "ball waiting" flag in `GameState` | Zero velocity means resting on the paddle |
| No bricks-destroyed counter | Destroyed bricks stay in the array with `hp: 0`; speed is derived from their count |
| Does the speed-up carry across levels or lives? | Resets per level, not on life loss |
| `InputState` has no Enter, but Enter restarts | `input.ts` returns `confirm` beside `InputState`; `main.ts` handles it |
| `launch` / `pause`: held or pressed? | One-shot presses; key repeat ignored |
| Unit of `dt` | Seconds |
| `update` is pure and cannot load levels | `main.ts` loads levels |
| What "win" means with two levels | Enter after level 1 loads level 2, keeping score and lives; after the last level or a loss, Enter restarts at level 1 |
| How to leave the menu | Space or Enter |
| Launch angle | 20 degrees right of vertical |
| Center paddle hit goes straight up (spec) | Kept; the ball can loop vertically until the paddle moves |
| Ball touching the paddle's lower half | Falls through and is lost |
| Brick colors not specified | By hp: 1 `#4fc3f7`, 2 `#ffb74d`, 3 `#e57373` |
| Shared files have no owner (config, `types.ts`, `constants.ts`, this file) | Treated as orchestrator-owned |
| "Catch the occasional power-up" vs powerups being phase 2 | Not built; the loader copies `powerUp` onto bricks, level 2 defines three |
| No test file owned by `levels` | Loader has runtime validation, no unit tests |
| Blank lines in the GAME.md contract block hold a single space | Copied as is, so `types.ts` matches exactly |

## Chosen constants (not in the spec)
Paddle 100x14 at y=560, 500 px/s. Ball radius 8, 360 px/s. Brick height 22, gap 4, top 60, side margin 20.

## For stage 3
`render/hud.ts` imports `LEVELS` from the loader (to tell "next level" from "you win"), and
`physics`, `loader` and `render` share `src/constants.ts`. Parallel workers need that file first.

## Stage 3 - levels (T3)
| Gap | Decision |
|---|---|
| Two power-ups on the same brick | Not a listed error; the later entry silently wins. Shipped levels have none |
| No column limit | Only rows are capped (14); at 191 or more columns the brick width is 0 or less. Shipped levels have 10 |
| `loadLevel` takes no level index | Always returns `levelIndex: 0`; the caller sets it for later levels |
| Does the existing loader and level data meet T3? | Yes, no source change. Checked by review and a throwaway Node script (not committed) |
| What counts as an empty level or empty row? | No rows, a zero-length row or no brick cell throws. An all-dot row among brick rows is allowed (level 1 starts with one) |
| Input outside the `LevelData` type | Not specified. `row`/`col` given as strings or one-item arrays are accepted, `powerUps: null` means none, rows given as character arrays load. A `null` entry, non-array `powerUps` object or missing `rows` throws, but as a raw `TypeError`. A missing `name` is accepted |

## Stage 3 - physics (T4)
| Gap | Decision |
|---|---|
| T4 says launch is at `BALL_SPEED`, T6 says the level speed factor applies on launch | Kept T6: launch uses `ballSpeed(bricks)`, which equals `BALL_SPEED` below 10 destroyed bricks |
| Sub-step limit when speed rises mid-frame | Stage 1 fixed the step size at the start of the frame; it is now re-planned each sub-step |
| "Input state not mutated": the `GameState` argument or the `InputState` argument? | Tests freeze both |
| Does the ball move on the launch frame? | No, launch only sets the velocity; it moves from the next step |
| T5 doneCheck asks for a "no bounce while moving upward" paddle test | Added since: `paddle: no bounce while moving upward` |
| Does the existing `physics.ts` meet T4 (re-check after T9)? | Yes, no source or test change |
| Does the step that pauses or resumes simulate? | No, movement and launch in that step have no effect |
| Rest of `dt` after a ball is lost | Dropped |
| "Fully below the field" when the ball top is exactly at y=600 | Not lost; the top must be past 600 |
| Wall bounce overshoot | Not mirrored; the ball is placed against the wall and its velocity flipped |
| T4 pause and movement vs the T6 win rule | T6 kept: a `playing` state with no live brick returns `won` first |

## Stage 3 - physics (T5)
| Gap | Decision |
|---|---|
| Rounding could leave a pushed-out ball still overlapping a brick, so a ball with no horizontal velocity hit it twice (not seen with the 10-column layout) | Fixed: the overlap test has a 1e-9 tolerance |
| "Upper half": judged by which point? | The ball center is at or above the paddle's middle line |
| "Smaller overlap" when both are equal | Reflects top/bottom |
| Which brick, when a sub-step touches several? | Stage 1 behaviour kept: the one whose center is nearest; ties go to the earlier array entry |
| A side hit by a ball already moving away from that side, or with no horizontal velocity | Velocity is set to point away from the brick; zero stays zero, the ball is only pushed out |
| "Hit offset" when the ball center is past a paddle end | Measured from the ball center and clamped, so the angle never exceeds 60 degrees |
| How is the "overlap" with a brick measured? | Per axis, using the ball's bounding square; contact itself is tested with the circle |
| Does the existing code meet T5 (re-check)? | Yes, no source or test change |

## Stage 3 - render (T7)
| Gap | Decision |
|---|---|
| Stage 1 `drawHud` did not restore the canvas context state | Fixed with `ctx.save()` / `ctx.restore()` |
| Should score, lives and level stay bright under the full-screen overlays? | Stage 1 behaviour kept: they are drawn first, so the 75% black overlay dims them on menu, paused, won and lost |
| 'Space to launch' sits at y=330 with no backdrop | Kept; it would overlap bricks in a level with 11 or more rows (the loader allows 14). Shipped levels have 5 and 6 |
| Text beyond what T7 lists | Stage 1 extras kept: control hints on the menu, final score on the lost and final win screens |
| Is the T7 screen text exact wording? | Read as the content required; "Enter for the next level" is kept for "Enter for next level" |
| Does the existing `hud.ts` meet T7 (re-check)? | Yes, no source change. Checked by review, build and test; visual check left for T9 |

## Stage 3 - render (T8)
| Gap | Decision |
|---|---|
| Does the Stage 1 `draw.ts` meet T8? | Yes, no source change |
| Brick color: from `brick.color` or derived from `hp`? | `brick.color` is drawn, as T8 says; the loader and physics keep it matched to hp with `colorForHp` |
| Background, paddle and ball colors not specified | Stage 1 colors kept: `#11151c`, `#e0e0e0`, `#fff` |
| Should `render` restore the canvas context state? | Not asked by T8; it leaves `fillStyle` and the current path changed. `drawHud` restores its own changes |
| Visual check of `render` | `main.ts` calls it (T9 wiring); not checked in a browser in T8, left for T9 |
| Does the existing `draw.ts` meet T8 (re-check after T9)? | Yes, no source change. Checked by review, build and test; no automated test covers render |

## Stage 3 - physics (T6)
| Gap | Decision |
|---|---|
| "When no brick has hp > 0, status is 'won'": only right after a destroying hit? | No. Stage 1 did only that; any `playing` update with no live brick (including an empty array) now returns `won`, ahead of pause, movement and launch. `menu` and `paused` change only once they reach `playing` |
| The 1.6x cap needs 240 destroyed bricks in one level | Formula kept as written. With 10 columns and at most 14 rows a level reaches 1.02^14 (about 1.32x); only levels with 18 or more columns (at 14 rows) have the 240 bricks needed to reach the cap. Tests use hand-built brick arrays |
| Does the existing code meet T6 (re-check)? | Yes, no source or test change |
| Phase 2 `slowBall`: launch, paddle bounce and brick destruction reset the speed to the level speed, and `GameState` has no field for an active effect | Not handled; the powerups task must decide how a slow effect survives these |
| Color of a destroyed brick | Keeps its last color; it is not drawn |

## Stage 3 - core (T9)
| Gap | Decision |
|---|---|
| Does a step that acts on Enter also call `update`? | No. Other input in that 1/60 s step is dropped |
| Enter while `playing` or `paused` | No special meaning; the step goes to `update`, which gets no Enter |
| Do `loop.ts` and `input.ts` need changes for the wiring? | No source change |
| macOS may not send `keyup` for a key released while Cmd is held | Not reproduced or handled; if it happens, that direction stays held until the key is pressed again or the window loses focus |
| Visible-tab browser check in the T9 doneCheck | Not done by the core worker; left to the orchestrator. The wiring was run in Node with a stubbed DOM instead (re-check: through Vite's module loader, with levels cut to one brick in memory only) |
| T9 names only Enter for leaving the menu; the Stage 1 decision and the HUD say Space or Enter | Consistent, kept: Enter is handled in `main.ts`; Space goes to `update`, which turns `menu` into `playing` without launching (T4), so a second Space launches |
| Does the existing `main.ts` meet T9 (re-check)? | Yes, no source change in `main.ts`, `loop.ts` or `input.ts` |
| Browser check attempted after the core worker returned | Not run: permission for the Playwright browser tools (`browser_run_code_unsafe`, `browser_navigate`) was not granted. The visible-tab part of the T9 doneCheck, including no console errors, is unverified in this run |

## Stage 3 - core (T1, run after T9)
| Gap | Decision |
|---|---|
| T1 asks for a placeholder `main.ts` that imports no other module, but the repository already holds the T9 wiring | `main.ts` not replaced, as that would remove the finished game; `loop.ts` already meets T1, so no source change. Orchestrator to confirm |
| "Throws if it is missing": the canvas, or also the 2D context? | The current `main.ts` throws one error for both |
| T1 doneCheck "black canvas under `npm run dev`" | Does not apply to the wired `main.ts`; no browser check done |

## Stage 3 - core (T2)
| Gap | Decision |
|---|---|
| Does the existing `input.ts` meet T2? | Yes, no source change. Checked by review and a throwaway Node script (not committed); browser behaviour left for T9 |
| "preventDefault on game keys": also on `keyup`, or on a modified key? | `keydown` only, repeats included; Ctrl/Meta/Alt combinations keep the browser default |
| "Ignore Ctrl/Meta/Alt combinations": also their `keyup`? | No, `keyup` always releases the key, so it cannot stick |
| Modifier released while the game key is still down | The next repeat `keydown` counts as held (movement), but not as a Space, P or Enter press |
| Is Shift a modifier to ignore? | Not listed, so Shift plus a game key still counts |
