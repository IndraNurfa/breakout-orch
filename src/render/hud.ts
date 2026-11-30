import { FIELD_HEIGHT, FIELD_WIDTH } from "../constants"
import { LEVELS } from "../levels/loader"
import type { GameState, RenderFn } from "../types"

const FONT = "system-ui, sans-serif"

function overlayText(state: GameState): [title: string, hint: string] | null {
  switch (state.status) {
    case "menu":
      return ["BREAKOUT", "Space or Enter to start  ·  Arrows or A/D to move  ·  P to pause"]
    case "paused":
      return ["PAUSED", "P to resume"]
    case "won":
      return state.levelIndex < LEVELS.length - 1
        ? ["LEVEL CLEARED", "Enter for the next level"]
        : ["YOU WIN", `Final score ${state.score}  ·  Enter to restart`]
    case "lost":
      return ["GAME OVER", `Final score ${state.score}  ·  Enter to restart`]
    case "playing":
      return state.ball.vel.x === 0 && state.ball.vel.y === 0 ? ["", "Space to launch"] : null
  }
}

export const drawHud: RenderFn = (ctx, state) => {
  ctx.save()
  ctx.fillStyle = "#fff"
  ctx.font = `18px ${FONT}`
  ctx.textBaseline = "middle"
  ctx.textAlign = "left"
  ctx.fillText(`Score ${state.score}`, 20, 30)
  ctx.textAlign = "center"
  ctx.fillText(`Level ${state.levelIndex + 1}`, FIELD_WIDTH / 2, 30)
  ctx.textAlign = "right"
  ctx.fillText(`Lives ${state.lives}`, FIELD_WIDTH - 20, 30)

  const overlay = overlayText(state)
  if (overlay) {
    const [title, hint] = overlay

    ctx.textAlign = "center"
    if (title) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.75)"
      ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT)
      ctx.fillStyle = "#fff"
      ctx.font = `bold 48px ${FONT}`
      ctx.fillText(title, FIELD_WIDTH / 2, FIELD_HEIGHT / 2 - 30)
    }
    ctx.font = `18px ${FONT}`
    ctx.fillText(hint, FIELD_WIDTH / 2, FIELD_HEIGHT / 2 + 30)
  }
  ctx.restore()
}
