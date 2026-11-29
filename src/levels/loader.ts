import {
  BALL_RADIUS,
  FIELD_WIDTH,
  PADDLE_HEIGHT,
  PADDLE_SPEED,
  PADDLE_WIDTH,
  PADDLE_Y,
  START_LIVES,
  colorForHp,
} from "../constants"
import type { Brick, LevelData, LoadLevelFn, PowerUpType } from "../types"
import level1 from "./level1.json"
import level2 from "./level2.json"

// JSON imports type `powerUps[].type` as string; loadLevel validates it at runtime.
export const LEVELS: LevelData[] = [level1, level2 as LevelData]

const MARGIN_X = 20
const TOP = 60
const GAP = 4
const BRICK_HEIGHT = 22
const MAX_ROWS = 14
const POWER_UPS: PowerUpType[] = ["widePaddle", "extraLife", "slowBall"]

function buildBricks(data: LevelData): Brick[] {
  const fail = (reason: string): never => {
    throw new Error(`Invalid level "${data.name}": ${reason}`)
  }

  const cols = data.rows[0]?.length ?? 0
  if (cols === 0) fail("no columns")
  if (data.rows.length > MAX_ROWS) fail(`more than ${MAX_ROWS} rows`)

  const cellWidth = (FIELD_WIDTH - MARGIN_X * 2 + GAP) / cols
  const byCell = new Map<string, Brick>()

  data.rows.forEach((line, row) => {
    if (line.length !== cols) fail(`row ${row} has a different length`)
    for (let col = 0; col < cols; col++) {
      const char = line[col]
      if (char === ".") continue
      if (!/^[1-3]$/.test(char)) fail(`unknown character "${char}" in row ${row}`)
      const hp = Number(char)
      byCell.set(`${row},${col}`, {
        rect: {
          x: MARGIN_X + col * cellWidth,
          y: TOP + row * (BRICK_HEIGHT + GAP),
          w: cellWidth - GAP,
          h: BRICK_HEIGHT,
        },
        hp,
        color: colorForHp(hp),
      })
    }
  })

  if (byCell.size === 0) fail("no bricks")

  for (const { row, col, type } of data.powerUps ?? []) {
    const brick = byCell.get(`${row},${col}`) ?? fail(`power-up at ${row},${col} has no brick`)
    if (!POWER_UPS.includes(type)) fail(`unknown power-up "${type}"`)
    brick.powerUp = type
  }

  return [...byCell.values()]
}

export const loadLevel: LoadLevelFn = (data) => ({
  status: "menu",
  paddle: {
    rect: {
      x: (FIELD_WIDTH - PADDLE_WIDTH) / 2,
      y: PADDLE_Y,
      w: PADDLE_WIDTH,
      h: PADDLE_HEIGHT,
    },
    speed: PADDLE_SPEED,
  },
  ball: {
    pos: { x: FIELD_WIDTH / 2, y: PADDLE_Y - BALL_RADIUS },
    vel: { x: 0, y: 0 },
    radius: BALL_RADIUS,
  },
  bricks: buildBricks(data),
  lives: START_LIVES,
  score: 0,
  levelIndex: 0,
})
