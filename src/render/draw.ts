import { FIELD_HEIGHT, FIELD_WIDTH } from "../constants"
import type { RenderFn } from "../types"
import { drawHud } from "./hud"

export const render: RenderFn = (ctx, state) => {
  ctx.fillStyle = "#11151c"
  ctx.fillRect(0, 0, FIELD_WIDTH, FIELD_HEIGHT)

  for (const { rect, hp, color } of state.bricks) {
    if (hp <= 0) continue
    ctx.fillStyle = color
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
  }

  const { rect } = state.paddle
  ctx.fillStyle = "#e0e0e0"
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)

  const { pos, radius } = state.ball
  ctx.fillStyle = "#fff"
  ctx.beginPath()
  ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2)
  ctx.fill()

  drawHud(ctx, state)
}
