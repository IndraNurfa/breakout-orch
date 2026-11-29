import { describe, expect, it } from "vitest"
import { BALL_SPEED, FIELD_HEIGHT, FIELD_WIDTH, colorForHp } from "../constants"
import type { Brick, GameState, InputState, Vec2 } from "../types"
import { MAX_PADDLE_ANGLE, ballSpeed, update } from "./physics"

const DT = 1 / 60
const idle: InputState = { left: false, right: false, launch: false, pause: false }

function brick(x: number, y: number, hp = 1): Brick {
  return { rect: { x, y, w: 80, h: 20 }, hp, color: colorForHp(hp) }
}

/** A brick far from the action so that clearing the target does not win the level. */
const spare = () => brick(700, 20)

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    status: "playing",
    paddle: { rect: { x: 350, y: 560, w: 100, h: 14 }, speed: 500 },
    ball: { pos: { x: 400, y: 300 }, vel: { x: 0, y: -BALL_SPEED }, radius: 8 },
    bricks: [spare()],
    lives: 3,
    score: 0,
    levelIndex: 0,
    ...overrides,
  }
}

function withBall(pos: Vec2, vel: Vec2, overrides: Partial<GameState> = {}): GameState {
  return makeState({ ball: { pos, vel, radius: 8 }, ...overrides })
}

const step = (state: GameState, input: Partial<InputState> = {}) =>
  update(state, { ...idle, ...input }, DT)

describe("walls", () => {
  it("bounces off the left wall", () => {
    const next = step(withBall({ x: 9, y: 300 }, { x: -300, y: -100 }))
    expect(next.ball.vel).toEqual({ x: 300, y: -100 })
    expect(next.ball.pos.x).toBeGreaterThanOrEqual(8)
  })

  it("bounces off the right wall", () => {
    const next = step(withBall({ x: FIELD_WIDTH - 9, y: 300 }, { x: 300, y: -100 }))
    expect(next.ball.vel).toEqual({ x: -300, y: -100 })
    expect(next.ball.pos.x).toBeLessThanOrEqual(FIELD_WIDTH - 8)
  })

  it("bounces off the top wall", () => {
    const next = step(withBall({ x: 400, y: 9 }, { x: 100, y: -300 }))
    expect(next.ball.vel).toEqual({ x: 100, y: 300 })
    expect(next.ball.pos.y).toBeGreaterThanOrEqual(8)
  })
})

describe("paddle", () => {
  const hitAt = (x: number) => step(withBall({ x, y: 550 }, { x: 0, y: BALL_SPEED }))

  it("sends a center hit straight up", () => {
    const { vel } = hitAt(400).ball
    expect(vel.x).toBeCloseTo(0)
    expect(vel.y).toBeCloseTo(-BALL_SPEED)
  })

  it.each([
    [350, -1],
    [450, 1],
  ])("sends an edge hit at x=%i out at 60 degrees", (x, side) => {
    const { vel } = hitAt(x).ball
    expect(Math.atan2(vel.x, -vel.y)).toBeCloseTo(side * MAX_PADDLE_ANGLE)
    expect(Math.hypot(vel.x, vel.y)).toBeCloseTo(BALL_SPEED)
  })

  it("moves with input and stays inside the field", () => {
    expect(step(makeState(), { left: true }).paddle.rect.x).toBeCloseTo(350 - 500 * DT)
    let state = makeState({ ball: { pos: { x: 400, y: 552 }, vel: { x: 0, y: 0 }, radius: 8 } })
    for (let i = 0; i < 120; i++) state = step(state, { right: true })
    expect(state.paddle.rect.x).toBe(FIELD_WIDTH - 100)
    expect(state.ball.pos.x).toBe(FIELD_WIDTH - 50)
  })

  it("launches a resting ball upwards", () => {
    const next = step(withBall({ x: 400, y: 552 }, { x: 0, y: 0 }), { launch: true })
    expect(next.ball.vel.y).toBeLessThan(0)
    expect(Math.hypot(next.ball.vel.x, next.ball.vel.y)).toBeCloseTo(BALL_SPEED)
  })
})

describe("bricks", () => {
  it("bounces vertically off the top of a brick", () => {
    const state = withBall(
      { x: 400, y: 190 },
      { x: 60, y: 300 },
      { bricks: [brick(360, 200), spare()] },
    )
    const next = step(state)
    expect(next.ball.vel.y).toBeLessThan(0)
    expect(next.ball.vel.x).toBeGreaterThan(0)
    expect(next.bricks[0].hp).toBe(0)
    expect(next.score).toBe(10)
  })

  it("bounces horizontally off the side of a brick", () => {
    const state = withBall(
      { x: 350, y: 210 },
      { x: 300, y: -30 },
      { bricks: [brick(360, 200), spare()] },
    )
    const next = step(state)
    expect(next.ball.vel.x).toBeLessThan(0)
    expect(next.ball.vel.y).toBeLessThan(0)
    expect(next.bricks[0].hp).toBe(0)
  })

  it("takes one hp from a tough brick, recolors it and scores nothing", () => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 0, y: -300 },
      { bricks: [brick(360, 200, 3), spare()] },
    )
    const next = step(state)
    expect(next.bricks[0].hp).toBe(2)
    expect(next.bricks[0].color).toBe(colorForHp(2))
    expect(next.score).toBe(0)
  })

  it("passes through a destroyed brick", () => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 0, y: -300 },
      { bricks: [brick(360, 200, 0), spare()] },
    )
    expect(step(state).ball.vel.y).toBe(-300)
  })

  it("wins when the last brick is destroyed", () => {
    const state = withBall({ x: 400, y: 230 }, { x: 0, y: -300 }, { bricks: [brick(360, 200)] })
    expect(step(state).status).toBe("won")
  })
})

describe("speed", () => {
  const destroyed = (count: number) => Array.from({ length: count }, () => brick(0, 0, 0))

  it("rises 2% every 10 destroyed bricks", () => {
    expect(ballSpeed(destroyed(9))).toBe(BALL_SPEED)
    expect(ballSpeed(destroyed(10))).toBeCloseTo(BALL_SPEED * 1.02)
    expect(ballSpeed(destroyed(20))).toBeCloseTo(BALL_SPEED * 1.02 ** 2)
  })

  it("is capped at 1.6x", () => {
    expect(ballSpeed(destroyed(1000))).toBeCloseTo(BALL_SPEED * 1.6)
  })

  it("applies to the ball on the tenth brick", () => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 0, y: -BALL_SPEED },
      { bricks: [...destroyed(9), brick(360, 200), spare()] },
    )
    expect(step(state).ball.vel.y).toBeCloseTo(BALL_SPEED * 1.02)
  })
})

describe("ball lost", () => {
  const falling = (lives: number) =>
    withBall({ x: 100, y: FIELD_HEIGHT + 7 }, { x: 0, y: BALL_SPEED }, { lives })

  it("costs a life and puts the ball back on the paddle", () => {
    const next = step(falling(3))
    expect(next.lives).toBe(2)
    expect(next.status).toBe("playing")
    expect(next.ball.pos).toEqual({ x: 400, y: 552 })
    expect(next.ball.vel).toEqual({ x: 0, y: 0 })
  })

  it("loses the game with the last life", () => {
    const next = step(falling(1))
    expect(next.lives).toBe(0)
    expect(next.status).toBe("lost")
  })
})

describe("status", () => {
  it("leaves the menu on launch without launching the ball", () => {
    const next = step(withBall({ x: 400, y: 552 }, { x: 0, y: 0 }, { status: "menu" }), {
      launch: true,
    })
    expect(next.status).toBe("playing")
    expect(next.ball.vel).toEqual({ x: 0, y: 0 })
  })

  it("freezes while paused and resumes on pause", () => {
    const paused = step(makeState(), { pause: true })
    expect(paused.status).toBe("paused")
    expect(step(paused, { left: true })).toBe(paused)
    expect(step(paused, { pause: true }).status).toBe("playing")
  })

  it("does not mutate the input state", () => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 0, y: -300 },
      { bricks: [brick(360, 200, 2), spare()] },
    )
    const snapshot = structuredClone(state)
    step(state, { left: true })
    expect(state).toEqual(snapshot)
  })
})
