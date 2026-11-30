import { describe, expect, it } from "vitest"
import { BALL_SPEED, FIELD_HEIGHT, FIELD_WIDTH, colorForHp } from "../constants"
import type { Brick, GameState, InputState, Vec2 } from "../types"
import { LAUNCH_ANGLE, MAX_PADDLE_ANGLE, ballSpeed, update } from "./physics"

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

/** A ball with zero velocity on the centre of the default paddle. */
function resting(overrides: Partial<GameState> = {}): GameState {
  return withBall({ x: 400, y: 552 }, { x: 0, y: 0 }, overrides)
}

const step = (state: GameState, input: Partial<InputState> = {}, dt = DT) =>
  update(state, { ...idle, ...input }, dt)

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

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

describe("sub-steps", () => {
  it("keeps travelling after a wall bounce within one long frame", () => {
    const next = step(withBall({ x: 20, y: 300 }, { x: -360, y: 0 }), {}, 0.1)
    expect(next.ball.vel.x).toBe(360)
    expect(next.ball.pos.x).toBeCloseTo(29.6)
  })

  it("stays within the radius after the speed rises mid-frame", () => {
    // A slow ball leaves the paddle at BALL_SPEED and must still hit the thin brick above.
    const state = withBall(
      { x: 400, y: 550 },
      { x: 0, y: 80 },
      { bricks: [{ ...brick(360, 526), rect: { x: 360, y: 526, w: 80, h: 4 } }, spare()] },
    )
    expect(step(state, {}, 0.2).bricks[0].hp).toBe(0)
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

})

describe("paddle movement and clamping", () => {
  it.each([
    ["left", { left: true }, -1],
    ["right", { right: true }, 1],
    ["both keys", { left: true, right: true }, 0],
  ])("paddle movement: speed*dt for input '%s'", (_, input, side) => {
    expect(step(makeState(), input).paddle.rect.x).toBeCloseTo(350 + side * 500 * DT)
    expect(step(makeState(), input, 0.1).paddle.rect.x).toBeCloseTo(350 + side * 50)
  })

  it.each([
    ["left", { left: true }, 0],
    ["right", { right: true }, FIELD_WIDTH - 100],
  ])("paddle clamping: stops at the %s edge of the field", (_, input, edge) => {
    expect(step(makeState(), input, 2).paddle.rect.x).toBe(edge)
  })

  it("paddle movement: a resting ball follows the paddle centre", () => {
    const next = step(resting(), { right: true }, 0.1)
    expect(next.ball.pos).toEqual({ x: 450, y: 552 })
    expect(next.ball.vel).toEqual({ x: 0, y: 0 })
  })
})

describe("launch", () => {
  it("launch: sends a resting ball up, 20 degrees right of vertical, at BALL_SPEED", () => {
    const { vel } = step(resting(), { launch: true }).ball
    expect(LAUNCH_ANGLE).toBeCloseTo((20 * Math.PI) / 180)
    expect(vel.x).toBeCloseTo(BALL_SPEED * Math.sin((20 * Math.PI) / 180))
    expect(vel.y).toBeCloseTo(-BALL_SPEED * Math.cos((20 * Math.PI) / 180))
  })

  it("launch: does not redirect a ball that is already flying", () => {
    expect(step(makeState(), { launch: true }).ball.vel).toEqual({ x: 0, y: -BALL_SPEED })
  })

  it("launch: leaves the menu without launching the ball", () => {
    const next = step(resting({ status: "menu" }), { launch: true })
    expect(next.status).toBe("playing")
    expect(next.ball.vel).toEqual({ x: 0, y: 0 })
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

  it("ball lost: costs a life and puts the ball back on the paddle", () => {
    const next = step(falling(3))
    expect(next.lives).toBe(2)
    expect(next.status).toBe("playing")
    expect(next.ball.pos).toEqual({ x: 400, y: 552 })
    expect(next.ball.vel).toEqual({ x: 0, y: 0 })
  })

  it("ball lost: not while part of the ball is still inside the field", () => {
    const next = step(withBall({ x: 100, y: FIELD_HEIGHT }, { x: 0, y: BALL_SPEED }))
    expect(next.ball.pos.y).toBeGreaterThan(FIELD_HEIGHT)
    expect(next.lives).toBe(3)
  })

  it("last life lost: status becomes 'lost'", () => {
    const next = step(falling(1))
    expect(next.lives).toBe(0)
    expect(next.status).toBe("lost")
  })
})

describe("pause", () => {
  it("pause: toggles between 'playing' and 'paused' without simulating", () => {
    const state = makeState()
    const paused = step(state, { pause: true, left: true })
    expect(paused).toEqual({ ...state, status: "paused" })
    expect(step(paused, { pause: true, left: true })).toEqual(state)
  })

  it.each(["paused", "won", "lost"] as const)("pause: '%s' does not simulate", (status) => {
    const state = makeState({ status })
    expect(step(state, { left: true, right: false, launch: true })).toBe(state)
  })

  it.each(["menu", "won", "lost"] as const)("pause: is ignored in '%s'", (status) => {
    const state = makeState({ status })
    expect(step(state, { pause: true })).toBe(state)
  })
})

describe("input state not mutated", () => {
  it.each<[string, GameState, Partial<InputState>]>([
    ["menu", resting({ status: "menu" }), { launch: true }],
    ["pause", makeState(), { pause: true }],
    ["resume", makeState({ status: "paused" }), { pause: true }],
    ["paddle movement", makeState(), { left: true }],
    ["launch", resting(), { launch: true }],
    ["wall bounce", withBall({ x: 9, y: 9 }, { x: -300, y: -300 }), {}],
    ["paddle bounce", withBall({ x: 420, y: 550 }, { x: 0, y: BALL_SPEED }), {}],
    [
      "brick hit",
      withBall({ x: 400, y: 230 }, { x: 0, y: -300 }, { bricks: [brick(360, 200, 2), spare()] }),
      {},
    ],
    ["ball lost", withBall({ x: 100, y: FIELD_HEIGHT + 7 }, { x: 0, y: BALL_SPEED }), {}],
  ])("input state not mutated: %s", (_, state, input) => {
    const keys = deepFreeze({ ...idle, ...input })
    const snapshot = structuredClone(state)
    // Writing to a frozen object throws in a module, so any mutation fails here.
    expect(() => update(deepFreeze(state), keys, DT)).not.toThrow()
    expect(state).toEqual(snapshot)
  })
})
