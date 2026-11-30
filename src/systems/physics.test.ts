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
  const hitAt = (x: number, y = 550) => step(withBall({ x, y }, { x: 0, y: BALL_SPEED }))
  const angle = ({ x, y }: Vec2) => Math.atan2(x, -y)

  it("paddle centre: sends the ball straight up", () => {
    const { vel } = hitAt(400).ball
    expect(vel.x).toBeCloseTo(0)
    expect(vel.y).toBeCloseTo(-BALL_SPEED)
  })

  it.each([
    ["left", 350, -60],
    ["right", 450, 60],
  ])("paddle %s edge: sends a hit at x=%i out at %i degrees from vertical", (_, x, degrees) => {
    const { vel } = hitAt(x).ball
    expect(angle(vel)).toBeCloseTo((degrees * Math.PI) / 180)
    expect(Math.hypot(vel.x, vel.y)).toBeCloseTo(BALL_SPEED)
  })

  it.each([
    [375, -30],
    [425, 30],
    [410, 12],
  ])("paddle angle: is proportional to the offset (x=%i gives %i degrees)", (x, degrees) => {
    expect(angle(hitAt(x).ball.vel)).toBeCloseTo((degrees * Math.PI) / 180)
  })

  it.each([
    ["left", 344, -MAX_PADDLE_ANGLE],
    ["right", 456, MAX_PADDLE_ANGLE],
  ])("paddle %s corner: a hit beyond the edge is limited to 60 degrees", (_, x, expected) => {
    expect(angle(hitAt(x).ball.vel)).toBeCloseTo(expected)
  })

  it("paddle bounce: places the ball on top of the paddle", () => {
    expect(hitAt(420).ball.pos).toEqual({ x: 420, y: 552 })
  })

  it("paddle upper half: bounces a side contact above the middle", () => {
    // Ends the step at y=562; the paddle's middle is y=567.
    const { vel } = hitAt(345, 556).ball
    expect(angle(vel)).toBeCloseTo(-MAX_PADDLE_ANGLE)
  })

  it("paddle lower half: contact falls through and the ball is lost", () => {
    // Ends the first step at y=571, touching the left side below the middle.
    let state = step(withBall({ x: 345, y: 565 }, { x: 0, y: BALL_SPEED }))
    expect(state.ball.vel).toEqual({ x: 0, y: BALL_SPEED })
    expect(state.ball.pos.y).toBeCloseTo(571)
    state = step(state, {}, 0.2)
    expect(state.lives).toBe(2)
  })

  it("paddle: no bounce while moving upward", () => {
    const next = step(withBall({ x: 420, y: 560 }, { x: 60, y: -BALL_SPEED }))
    expect(next.ball.vel).toEqual({ x: 60, y: -BALL_SPEED })
    expect(next.ball.pos.x).toBeCloseTo(421)
    expect(next.ball.pos.y).toBeCloseTo(554)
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
  /** Steps a ball against a 2 hp brick spanning x 360..440, y 200..220. */
  const against = (pos: Vec2, vel: Vec2) =>
    step(withBall(pos, vel, { bricks: [brick(360, 200, 2), spare()] }))

  it("brick top hit: reflects vertically, pushes the ball out and takes 1 hp", () => {
    const next = against({ x: 400, y: 190 }, { x: 60, y: 300 })
    expect(next.ball.vel).toEqual({ x: 60, y: -300 })
    expect(next.ball.pos.x).toBeCloseTo(401)
    expect(next.ball.pos.y).toBe(192)
    expect(next.bricks[0].hp).toBe(1)
  })

  it("brick bottom hit: reflects vertically, pushes the ball out and takes 1 hp", () => {
    const next = against({ x: 400, y: 230 }, { x: 60, y: -300 })
    expect(next.ball.vel).toEqual({ x: 60, y: 300 })
    expect(next.ball.pos.y).toBe(228)
    expect(next.bricks[0].hp).toBe(1)
  })

  it("brick side hit: from the left reflects horizontally, pushes out and takes 1 hp", () => {
    const next = against({ x: 350, y: 210 }, { x: 300, y: -30 })
    expect(next.ball.vel).toEqual({ x: -300, y: -30 })
    expect(next.ball.pos.x).toBe(352)
    expect(next.ball.pos.y).toBeCloseTo(209.5)
    expect(next.bricks[0].hp).toBe(1)
  })

  it("brick side hit: from the right reflects horizontally, pushes out and takes 1 hp", () => {
    const next = against({ x: 450, y: 210 }, { x: -300, y: 30 })
    expect(next.ball.vel).toEqual({ x: 300, y: 30 })
    expect(next.ball.pos.x).toBe(448)
    expect(next.bricks[0].hp).toBe(1)
  })

  it("brick side hit: chosen at a corner when the horizontal overlap is smaller", () => {
    // Ends the step at (354, 205): overlap 2 horizontally, 13 vertically.
    const next = against({ x: 349, y: 204 }, { x: 300, y: 60 })
    expect(next.ball.vel).toEqual({ x: -300, y: 60 })
    expect(next.ball.pos.x).toBe(352)
  })

  it("brick top hit: chosen at a corner when the vertical overlap is smaller", () => {
    // Ends the step at (365, 194): overlap 13 horizontally, 2 vertically.
    const next = against({ x: 360, y: 193 }, { x: 300, y: 60 })
    expect(next.ball.vel).toEqual({ x: 300, y: -60 })
    expect(next.ball.pos.y).toBe(192)
  })

  it("brick hit: only one brick per sub-step, even when two are touched", () => {
    // One 5 px sub-step ends in the 4 px gap, touching both bricks.
    const state = withBall(
      { x: 441, y: 232 },
      { x: 0, y: -300 },
      { bricks: [brick(360, 200, 2), brick(444, 200, 2), spare()] },
    )
    const next = step(state)
    expect(next.bricks.map((b) => b.hp)).toEqual([1, 2, 1])
  })

  it("brick side hit: pushed fully out despite rounding, so it takes only 1 hp", () => {
    // Fractional coordinates where (right edge + radius) - right edge rounds to under 8.
    const rect = { x: 219.30434782608697, y: 200, w: 29.217391304347824, h: 20 }
    const state = withBall(
      { x: rect.x + rect.w + 6, y: 218 },
      { x: 0, y: -300 },
      { bricks: [{ ...brick(0, 0, 3), rect }, spare()] },
    )
    const next = step(state, {}, 0.05)
    expect(next.bricks[0].hp).toBe(2)
    expect(next.ball.pos.y).toBeCloseTo(203)
  })

  it("destroyed brick ignored: the ball passes through with no hit or score", () => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 0, y: -300 },
      { bricks: [brick(360, 200, 0), spare()] },
    )
    const next = step(state)
    expect(next.ball.vel).toEqual({ x: 0, y: -300 })
    expect(next.ball.pos.y).toBeCloseTo(225)
    expect(next.bricks).toEqual(state.bricks)
    expect(next.score).toBe(0)
  })

})

/** A ball about to hit the underside of a brick spanning x 360..440, y 200..220. */
function below(bricks: Brick[], overrides: Partial<GameState> = {}): GameState {
  return withBall({ x: 400, y: 230 }, { x: 0, y: -BALL_SPEED }, { bricks, ...overrides })
}

describe("brick outcomes", () => {
  it.each([
    [3, 2],
    [2, 1],
  ])("hp decrement and colour change: %i hp becomes %i hp with its colour", (hp, left) => {
    const next = step(below([brick(360, 200, hp), spare()]))
    expect(next.bricks[0]).toEqual({ ...brick(360, 200, hp), hp: left, color: colorForHp(left) })
    expect(next.bricks[1]).toEqual(spare())
  })

  it("hp decrement and colour change: the brick keeps its power-up", () => {
    const next = step(below([{ ...brick(360, 200, 2), powerUp: "extraLife" }, spare()]))
    expect(next.bricks[0].powerUp).toBe("extraLife")
  })

  it("+10 only on destruction: a destroyed brick stays in the array with hp 0", () => {
    const next = step(below([brick(360, 200), spare()], { score: 70 }))
    expect(next.bricks).toHaveLength(2)
    expect(next.bricks[0].hp).toBe(0)
    expect(next.score).toBe(80)
  })

  it("+10 only on destruction: three hits on a 3 hp brick score 0, 0, then 10", () => {
    let state = below([brick(360, 200, 3), spare()])
    const scores = [1, 2, 3].map(() => {
      // Send the same ball at the brick again, keeping the bricks and score.
      state = step({ ...state, ball: below([]).ball })
      return state.score
    })
    expect(scores).toEqual([0, 0, 10])
    expect(state.bricks[0].hp).toBe(0)
  })

  it("+10 only on destruction: two bricks destroyed in one frame score 20", () => {
    // Up into the first brick, then back down into the second.
    const state = below([brick(360, 200), brick(360, 260), spare()])
    const next = step(state, {}, 0.1)
    expect(next.bricks.map((b) => b.hp)).toEqual([0, 0, 1])
    expect(next.score).toBe(20)
  })
})

describe("win transition", () => {
  it("win transition: destroying the last live brick sets 'won' and scores it", () => {
    const next = step(below([brick(0, 0, 0), brick(360, 200)]))
    expect(next.status).toBe("won")
    expect(next.bricks.map((b) => b.hp)).toEqual([0, 0])
    expect(next.score).toBe(10)
    expect(step(next, { launch: true, pause: true })).toBe(next)
  })

  it("win transition: wins rather than losing a life later in the same frame", () => {
    const next = step(below([brick(360, 200)], { lives: 1 }), {}, 2)
    expect(next.status).toBe("won")
    expect(next.lives).toBe(1)
  })

  it("win transition: not while another brick has hp left", () => {
    expect(step(below([brick(360, 200), spare()])).status).toBe("playing")
  })

  it("win transition: not when the last brick is only damaged", () => {
    expect(step(below([brick(360, 200, 2)])).status).toBe("playing")
  })

  it.each<[string, Brick[]]>([
    ["only hp 0 bricks", [brick(360, 200, 0)]],
    ["no bricks", []],
  ])("win transition: a playing state with %s becomes 'won'", (_, bricks) => {
    expect(step(makeState({ bricks })).status).toBe("won")
    expect(step(resting({ bricks }), { launch: true }).status).toBe("won")
    expect(step(makeState({ bricks }), { pause: true }).status).toBe("won")
  })
})

describe("speed", () => {
  const destroyed = (count: number) => Array.from({ length: count }, () => brick(0, 0, 0))
  const magnitude = ({ x, y }: Vec2) => Math.hypot(x, y)
  /** 1.02 ^ 24 is the first step above the 1.6x cap, reached at 240 destroyed bricks. */
  const levels: [string, number, number][] = [
    ["speed at 9", 9, 1],
    ["speed at 10", 10, 1.02],
    ["speed at 20", 20, 1.02 ** 2],
    ["speed below the 1.6x cap", 239, 1.02 ** 23],
    ["speed at the 1.6x cap", 240, 1.6],
    ["speed beyond the 1.6x cap", 1000, 1.6],
  ]

  it.each(levels)("%s: %i destroyed bricks give factor %f", (_, count, factor) => {
    expect(ballSpeed([...destroyed(count), spare()])).toBeCloseTo(BALL_SPEED * factor)
  })

  it.each(levels)("%s: applied on launch (%i destroyed)", (_, count, factor) => {
    const state = resting({ bricks: [...destroyed(count), spare()] })
    expect(magnitude(step(state, { launch: true }).ball.vel)).toBeCloseTo(BALL_SPEED * factor)
  })

  it.each(levels)("%s: applied on paddle bounce (%i destroyed)", (_, count, factor) => {
    const state = withBall(
      { x: 425, y: 550 },
      { x: 0, y: BALL_SPEED },
      { bricks: [...destroyed(count), spare()] },
    )
    const { vel } = step(state).ball
    expect(vel.y).toBeLessThan(0)
    expect(magnitude(vel)).toBeCloseTo(BALL_SPEED * factor)
  })

  // Here `count` includes the brick destroyed by this hit.
  it.each(levels)("%s: applied on brick destruction (%i destroyed)", (_, count, factor) => {
    const state = withBall(
      { x: 400, y: 230 },
      { x: 60, y: -300 },
      { bricks: [...destroyed(count - 1), brick(360, 200), spare()] },
    )
    const { vel } = step(state).ball
    expect(magnitude(vel)).toBeCloseTo(BALL_SPEED * factor)
    // Reflected downwards, with the direction otherwise kept.
    expect(vel.x / vel.y).toBeCloseTo(60 / 300)
  })

  it("speed at 10: a hit that destroys nothing leaves the speed unchanged", () => {
    const next = step(below([...destroyed(10), brick(360, 200, 2), spare()]))
    expect(next.ball.vel).toEqual({ x: 0, y: BALL_SPEED })
  })

  it("speed is per level: only the hp 0 bricks in the state count", () => {
    const state = resting({ bricks: [spare()], score: 5000, levelIndex: 1 })
    expect(magnitude(step(state, { launch: true }).ball.vel)).toBeCloseTo(BALL_SPEED)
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
    [
      "winning hit",
      withBall({ x: 400, y: 230 }, { x: 0, y: -300 }, { bricks: [brick(360, 200)] }),
      {},
    ],
    ["cleared level", makeState({ bricks: [] }), {}],
  ])("input state not mutated: %s", (_, state, input) => {
    const keys = deepFreeze({ ...idle, ...input })
    const snapshot = structuredClone(state)
    // Writing to a frozen object throws in a module, so any mutation fails here.
    expect(() => update(deepFreeze(state), keys, DT)).not.toThrow()
    expect(state).toEqual(snapshot)
  })
})
