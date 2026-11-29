export interface Vec2 { x: number; y: number }
 
export interface Rect { x: number; y: number; w: number; h: number }
 
export interface Paddle { rect: Rect; speed: number }
 
export interface Ball { pos: Vec2; vel: Vec2; radius: number }
 
export interface Brick { rect: Rect; hp: number; color: string; powerUp?: PowerUpType }
 
export type PowerUpType = "widePaddle" | "extraLife" | "slowBall"
 
export interface GameState {
  status: "menu" | "playing" | "paused" | "won" | "lost"
  paddle: Paddle
  ball: Ball
  bricks: Brick[]
  lives: number
  score: number
  levelIndex: number
}
 
export interface LevelData {
  name: string
  rows: string[]        // each char: "." empty, "1".."3" brick hp
  powerUps?: { row: number; col: number; type: PowerUpType }[]
}
 
export interface InputState { left: boolean; right: boolean; launch: boolean; pause: boolean }
 
// Module entry points (signatures are the contract)
export type UpdateFn = (state: GameState, input: InputState, dt: number) => GameState
export type RenderFn = (ctx: CanvasRenderingContext2D, state: GameState) => void
export type LoadLevelFn = (data: LevelData) => GameState
