import { startLoop } from "./core/loop"

const ctx = document.querySelector<HTMLCanvasElement>("#game")?.getContext("2d")
if (!ctx) throw new Error("Canvas #game is not available")

startLoop(
  () => {
    // placeholder update
  },
  () => {
    ctx.fillStyle = "#000"
    ctx.fillRect(0, 0, 800, 600)
  },
)
