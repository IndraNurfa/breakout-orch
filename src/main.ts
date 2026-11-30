import { createKeyboard } from "./core/input"
import { startLoop } from "./core/loop"
import { LEVELS, loadLevel } from "./levels/loader"
import { render } from "./render/draw"
import { update } from "./systems/physics"
import type { GameState } from "./types"

const ctx = document.querySelector<HTMLCanvasElement>("#game")?.getContext("2d")
if (!ctx) throw new Error("Canvas #game is not available")

const keyboard = createKeyboard(window)
let state: GameState = loadLevel(LEVELS[0])

const playLevel = (levelIndex: number): GameState => ({
  ...loadLevel(LEVELS[levelIndex]),
  levelIndex,
  status: "playing",
})

/** What Enter does on the screens that wait for it; null where it means nothing. */
function confirmed({ status, levelIndex, score, lives }: GameState): GameState | null {
  switch (status) {
    case "menu":
      return { ...state, status: "playing" }
    case "won":
      return levelIndex < LEVELS.length - 1
        ? { ...playLevel(levelIndex + 1), score, lives }
        : playLevel(0)
    case "lost":
      return playLevel(0)
    case "playing":
    case "paused":
      return null
  }
}

startLoop(
  (dt) => {
    const { input, confirm } = keyboard.read()
    state = (confirm ? confirmed(state) : null) ?? update(state, input, dt)
  },
  () => render(ctx, state),
)
