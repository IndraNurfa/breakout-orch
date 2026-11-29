import type { InputState } from "../types"

export interface Frame {
  input: InputState
  /** Enter was pressed; not part of InputState, handled by main.ts. */
  confirm: boolean
}

const LEFT = ["ArrowLeft", "KeyA"]
const RIGHT = ["ArrowRight", "KeyD"]
const PRESS = ["Space", "KeyP", "Enter", "NumpadEnter"]
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...PRESS])

export function createKeyboard(target: Window): { read(): Frame } {
  const held = new Set<string>()
  const pressed = new Set<string>() // one-shot presses, cleared by the next read

  target.addEventListener("keydown", (event) => {
    if (!GAME_KEYS.has(event.code) || event.metaKey || event.ctrlKey || event.altKey) return
    event.preventDefault()
    held.add(event.code)
    if (!event.repeat) pressed.add(event.code)
  })
  target.addEventListener("keyup", (event) => held.delete(event.code))
  target.addEventListener("blur", () => {
    held.clear()
    pressed.clear()
  })

  return {
    read() {
      // A tap shorter than one update step still counts as movement for that step.
      const down = (codes: string[]) => codes.some((c) => held.has(c) || pressed.has(c))
      const frame: Frame = {
        input: {
          left: down(LEFT),
          right: down(RIGHT),
          launch: pressed.has("Space"),
          pause: pressed.has("KeyP"),
        },
        confirm: pressed.has("Enter") || pressed.has("NumpadEnter"),
      }
      pressed.clear()
      return frame
    },
  }
}
