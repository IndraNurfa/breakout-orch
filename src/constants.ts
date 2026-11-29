export const FIELD_WIDTH = 800
export const FIELD_HEIGHT = 600

export const PADDLE_WIDTH = 100
export const PADDLE_HEIGHT = 14
export const PADDLE_Y = 560
export const PADDLE_SPEED = 500 // px/s

export const BALL_RADIUS = 8
export const BALL_SPEED = 360 // px/s

export const START_LIVES = 3

const HP_COLORS = ["#4fc3f7", "#ffb74d", "#e57373"]

export function colorForHp(hp: number): string {
  return HP_COLORS[Math.min(Math.max(hp, 1), HP_COLORS.length) - 1]
}
