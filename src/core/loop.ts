export const STEP = 1 / 60
const MAX_FRAME = 0.25 // seconds; avoids a catch-up spiral after the tab was hidden

/** Calls `update` at a fixed 60 Hz and `render` once per animation frame. */
export function startLoop(update: (dt: number) => void, render: () => void): void {
  let last: number | undefined
  let pending = 0

  const frame = (now: number) => {
    pending += last === undefined ? 0 : Math.min((now - last) / 1000, MAX_FRAME)
    last = now
    while (pending >= STEP) {
      update(STEP)
      pending -= STEP
    }
    render()
    requestAnimationFrame(frame)
  }

  requestAnimationFrame(frame)
}
