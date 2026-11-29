import { createKeyboard } from "./core/input"
import { startLoop } from "./core/loop"
import { LEVELS, loadLevel } from "./levels/loader"
import { render } from "./render/draw"
import { update } from "./systems/physics"
import type { GameState } from "./types"

const ctx = document.querySelector<HTMLCanvasElement>("#game")?.getContext("2d")
if (!ctx) throw new Error("Canvas #game is not available")

const keyboard = createKeyboard(window)
let state = loadLevel(LEVELS[0])

/** What Enter does on the win and lose screens. */
function afterGameEnd(ended: GameState): GameState {
  const levelIndex = ended.levelIndex + 1
  if (ended.status === "won" && levelIndex < LEVELS.length) {
    const { score, lives } = ended
    return { ...loadLevel(LEVELS[levelIndex]), status: "playing", levelIndex, score, lives }
  }
  return { ...loadLevel(LEVELS[0]), status: "playing" }
}

startLoop(
  (dt) => {
    const { input, confirm } = keyboard.read()
    if (confirm && state.status === "menu") {
      state = { ...state, status: "playing" }
    } else if (confirm && (state.status === "won" || state.status === "lost")) {
      state = afterGameEnd(state)
    } else {
      state = update(state, input, dt)
    }
  },
  () => render(ctx, state),
)
