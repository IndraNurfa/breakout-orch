import { BALL_SPEED, FIELD_HEIGHT, FIELD_WIDTH, colorForHp } from "../constants"
import type { Ball, Brick, GameState, Paddle, Rect, UpdateFn, Vec2 } from "../types"

export const MAX_PADDLE_ANGLE = Math.PI / 3
export const LAUNCH_ANGLE = Math.PI / 9
const SPEED_STEP = 1.02
const BRICKS_PER_STEP = 10
const MAX_SPEED_FACTOR = 1.6
const BRICK_SCORE = 10
const TOUCH_EPSILON = 1e-9

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

/** Ball speed for a level, derived from how many of its bricks are destroyed. */
export function ballSpeed(bricks: Brick[]): number {
  const destroyed = bricks.filter((brick) => brick.hp <= 0).length
  const steps = Math.floor(destroyed / BRICKS_PER_STEP)
  return BALL_SPEED * Math.min(MAX_SPEED_FACTOR, SPEED_STEP ** steps)
}

/** Velocity at `angle` radians from straight up (positive = rightwards). */
function upward(angle: number, speed: number): Vec2 {
  return { x: Math.sin(angle) * speed, y: -Math.cos(angle) * speed }
}

function restingBall(ball: Ball, paddle: Paddle): Ball {
  return {
    ...ball,
    pos: { x: paddle.rect.x + paddle.rect.w / 2, y: paddle.rect.y - ball.radius },
    vel: { x: 0, y: 0 },
  }
}

function overlaps(ball: Ball, rect: Rect): boolean {
  const dx = ball.pos.x - clamp(ball.pos.x, rect.x, rect.x + rect.w)
  const dy = ball.pos.y - clamp(ball.pos.y, rect.y, rect.y + rect.h)
  // The tolerance stops rounding from counting a ball just pushed out to exactly one radius.
  return dx * dx + dy * dy < ball.radius * ball.radius - TOUCH_EPSILON
}

function bounceWalls({ pos, vel, radius }: Ball): Ball {
  const next = { pos: { ...pos }, vel: { ...vel }, radius }
  if (pos.x - radius < 0) {
    next.pos.x = radius
    next.vel.x = Math.abs(vel.x)
  } else if (pos.x + radius > FIELD_WIDTH) {
    next.pos.x = FIELD_WIDTH - radius
    next.vel.x = -Math.abs(vel.x)
  }
  if (pos.y - radius < 0) {
    next.pos.y = radius
    next.vel.y = Math.abs(vel.y)
  }
  return next
}

function bouncePaddle(ball: Ball, { rect }: Paddle, speed: number): Ball {
  // Only a falling ball in the paddle's upper half bounces; lower side hits fall through.
  if (ball.vel.y <= 0 || ball.pos.y > rect.y + rect.h / 2 || !overlaps(ball, rect)) return ball
  const offset = clamp((ball.pos.x - (rect.x + rect.w / 2)) / (rect.w / 2), -1, 1)
  return {
    ...ball,
    pos: { x: ball.pos.x, y: rect.y - ball.radius },
    vel: upward(offset * MAX_PADDLE_ANGLE, speed),
  }
}

/** Reflects the ball off the axis with the smaller overlap and pushes it out of the brick. */
function reflectOffRect({ pos, vel, radius }: Ball, rect: Rect): Ball {
  const overlapX = Math.min(pos.x + radius - rect.x, rect.x + rect.w - (pos.x - radius))
  const overlapY = Math.min(pos.y + radius - rect.y, rect.y + rect.h - (pos.y - radius))
  const next = { pos: { ...pos }, vel: { ...vel }, radius }
  if (overlapX < overlapY) {
    const side = pos.x < rect.x + rect.w / 2 ? -1 : 1
    next.vel.x = side * Math.abs(vel.x)
    next.pos.x = side < 0 ? rect.x - radius : rect.x + rect.w + radius
  } else {
    const side = pos.y < rect.y + rect.h / 2 ? -1 : 1
    next.vel.y = side * Math.abs(vel.y)
    next.pos.y = side < 0 ? rect.y - radius : rect.y + rect.h + radius
  }
  return next
}

function distanceSquared(point: Vec2, rect: Rect): number {
  return (point.x - (rect.x + rect.w / 2)) ** 2 + (point.y - (rect.y + rect.h / 2)) ** 2
}

/** Index of the live brick the ball touches whose center is nearest, or -1. */
function hitBrickIndex(ball: Ball, bricks: Brick[]): number {
  let best = -1
  let bestDistance = Infinity
  bricks.forEach((brick, index) => {
    if (brick.hp <= 0 || !overlaps(ball, brick.rect)) return
    const distance = distanceSquared(ball.pos, brick.rect)
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

function withSpeed(ball: Ball, speed: number): Ball {
  const current = Math.hypot(ball.vel.x, ball.vel.y)
  const scale = speed / current
  return { ...ball, vel: { x: ball.vel.x * scale, y: ball.vel.y * scale } }
}

const isCleared = (bricks: Brick[]) => bricks.every((brick) => brick.hp <= 0)

function stepBall(state: GameState, dt: number): GameState {
  let { ball, bricks, score } = state
  let remaining = dt

  while (remaining > 0) {
    // No sub-step moves further than the ball radius, so it cannot tunnel through anything.
    // Re-planned every time because a bounce or a destroyed brick can raise the speed.
    const distance = Math.hypot(ball.vel.x, ball.vel.y) * remaining
    const h = remaining / Math.max(1, Math.ceil(distance / ball.radius))
    remaining -= h
    ball = {
      ...ball,
      pos: { x: ball.pos.x + ball.vel.x * h, y: ball.pos.y + ball.vel.y * h },
    }
    ball = bounceWalls(ball)
    ball = bouncePaddle(ball, state.paddle, ballSpeed(bricks))

    const index = hitBrickIndex(ball, bricks)
    if (index >= 0) {
      const brick = bricks[index]
      const hp = brick.hp - 1
      ball = reflectOffRect(ball, brick.rect)
      bricks = bricks.map((b, j) =>
        j === index ? { ...b, hp, color: hp > 0 ? colorForHp(hp) : b.color } : b,
      )
      if (hp <= 0) {
        score += BRICK_SCORE
        ball = withSpeed(ball, ballSpeed(bricks))
        if (isCleared(bricks)) {
          return { ...state, status: "won", ball, bricks, score }
        }
      }
    }

    if (ball.pos.y - ball.radius > FIELD_HEIGHT) {
      const lives = state.lives - 1
      return {
        ...state,
        status: lives > 0 ? state.status : "lost",
        ball: restingBall(ball, state.paddle),
        bricks,
        score,
        lives,
      }
    }
  }

  return { ...state, ball, bricks, score }
}

export const update: UpdateFn = (state, input, dt) => {
  switch (state.status) {
    case "menu":
      return input.launch ? { ...state, status: "playing" } : state
    case "paused":
      return input.pause ? { ...state, status: "playing" } : state
    case "won":
    case "lost":
      return state
    case "playing":
      break
  }

  // A level with nothing left to break is won, even if no hit in this module cleared it.
  if (isCleared(state.bricks)) return { ...state, status: "won" }
  if (input.pause) return { ...state, status: "paused" }

  const { rect, speed } = state.paddle
  const direction = Number(input.right) - Number(input.left)
  const paddle: Paddle = {
    speed,
    rect: { ...rect, x: clamp(rect.x + direction * speed * dt, 0, FIELD_WIDTH - rect.w) },
  }
  const next = { ...state, paddle }

  if (state.ball.vel.x === 0 && state.ball.vel.y === 0) {
    const ball = restingBall(state.ball, paddle)
    return {
      ...next,
      ball: input.launch ? { ...ball, vel: upward(LAUNCH_ANGLE, ballSpeed(state.bricks)) } : ball,
    }
  }

  return stepBall(next, dt)
}
