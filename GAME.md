# GAME.md - Breakout (spec and contracts)
 
This file is the single source of truth. Agents must not change contracts in section 3 without the orchestrator approving it.
 
## 1. Concept
Classic Breakout in the browser. One paddle, one ball, a grid of bricks. Clear all bricks to win, lose all lives to lose.
 
Core loop (every ~30s): move paddle, bounce ball, break bricks, catch the occasional power-up.
 
## 2. Stack and constraints
- Vite + TypeScript (strict mode), HTML canvas 2D, no game framework, no backend.
- Fixed logical resolution 800x600, scaled with CSS.
- Fixed timestep update (60 Hz), render every animation frame.
- Zero runtime dependencies. Dev dependencies: vite, typescript, vitest.
- `npm run build` must pass with no type errors. `npm test` must pass.
## 3. Contracts (src/types.ts, read-only for workers)
 
```ts
export interface Vec2 { x: number; y: number }
 
export interface Rect { x: number; y: number; w: number; h: number }
 
export interface Paddle { rect: Rect; speed: number }
 
export interface Ball { pos: Vec2; vel: Vec2; radius: number }
 
export interface Brick { rect: Rect; hp: number; color: string; powerUp?: PowerUpType }
 
export type PowerUpType = "widePaddle" | "extraLife" | "slowBall"
 
export interface GameState {
  status: "menu" | "playing" | "paused" | "won" | "lost"
  paddle: Paddle
  ball: Ball
  bricks: Brick[]
  lives: number
  score: number
  levelIndex: number
}
 
export interface LevelData {
  name: string
  rows: string[]        // each char: "." empty, "1".."3" brick hp
  powerUps?: { row: number; col: number; type: PowerUpType }[]
}
 
export interface InputState { left: boolean; right: boolean; launch: boolean; pause: boolean }
 
// Module entry points (signatures are the contract)
export type UpdateFn = (state: GameState, input: InputState, dt: number) => GameState
export type RenderFn = (ctx: CanvasRenderingContext2D, state: GameState) => void
export type LoadLevelFn = (data: LevelData) => GameState
```
 
Rule: update functions are pure (take state, return new state). No module touches the DOM except `render/` and `main.ts`.
 
## 4. Modules and file ownership
 
| Module | Files (owned) | Responsibility |
|---|---|---|
| core | src/main.ts, src/core/loop.ts, src/core/input.ts | game loop, fixed timestep, keyboard input |
| physics | src/systems/physics.ts, src/systems/physics.test.ts | movement, wall/paddle/brick collisions, `UpdateFn` |
| levels | src/levels/*.json, src/levels/loader.ts | level data, `LoadLevelFn` |
| render | src/render/draw.ts, src/render/hud.ts | `RenderFn`, HUD, menu/win/lose screens |
| powerups | src/systems/powerups.ts | spawn, fall, apply effects (phase 2) |
 
A worker only edits files it owns. Anything else needs an orchestrator request.
 
## 5. Gameplay rules
- Ball angle after paddle hit depends on hit position (center = straight up, edges = about 60 degrees).
- Brick with hp > 1 loses 1 hp per hit and changes color. Score +10 per brick destroyed.
- Ball speed increases 2% every 10 bricks destroyed, capped at 1.6x.
- 3 lives. Ball lost below paddle = -1 life, ball resets on paddle, Space to launch.
## 6. Definition of done (MVP)
1. `npm run dev` opens a playable game, no console errors.
2. Paddle moves with arrows or A/D, Space launches, P pauses.
3. Collisions have unit tests: wall, paddle, brick (side and top), ball lost.
4. At least 2 levels load from JSON.
5. Win and lose screens appear and Enter restarts.
6. `npm run build` and `npm test` both pass.
## 7. Orchestration stages
- Stage 1 (baseline): ONE agent builds everything above from this spec. Record what broke and what was ambiguous.
- Stage 2: planner agent reads this file and outputs `tasks.json` (id, module, goal, dependsOn, doneCheck).
- Stage 3: parallel workers per module, orchestrator runs `npm run build` and `npm test` after each merge.
- Stage 4: QA agent plays the build (headless or screenshot), files issues, orchestrator retries workers (max 3 retries per task).
 
