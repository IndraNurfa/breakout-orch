// qa/smoke.mjs - mechanical checks for the Breakout game using Playwright.
// Starts the Vite dev server, drives the game with the keyboard, takes screenshots,
// writes logs/qa/report.json and exits 1 if a hard check fails.
// Heuristic checks are reported to the QA agent but do not fail the run by themselves.

import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const PORT = 5199;
const URL = `http://localhost:${PORT}/`;
const OUT = "logs/qa";
mkdirSync(OUT, { recursive: true });

const checks = [];
const check = (name, ok, detail = "", heuristic = false) => checks.push({ name, ok: !!ok, detail, heuristic });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(ms = 30_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(URL);
      if (r.ok) return true;
    } catch {}
    await sleep(300);
  }
  return false;
}

const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
let browser;
const screenshots = [];

try {
  const up = await waitForServer();
  check("dev server starts", up, up ? "" : `no response from ${URL}`);
  if (!up) throw new Error("server did not start");

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(URL);
  await sleep(800);
  check("canvas exists", !!(await page.$("canvas")));

  const shot = async (name) => {
    screenshots.push(`${OUT}/${name}.png`);
    return page.screenshot({ path: `${OUT}/${name}.png` });
  };

  const menu = await shot("1-menu");
  await page.keyboard.press("Enter");
  await sleep(400);
  await page.keyboard.press("Space");
  await sleep(400);
  const started = await shot("2-after-start");
  await page.keyboard.down("ArrowRight");
  await sleep(700);
  await page.keyboard.up("ArrowRight");
  const moved = await shot("3-paddle-moved");
  await sleep(2500);
  const playing = await shot("4-ball-in-play");
  await page.keyboard.press("p");
  await sleep(300);
  const pausedA = await shot("5-paused-a");
  await sleep(800);
  const pausedB = await shot("6-paused-b");

  check("screen changes after start input", !menu.equals(started), "menu vs after Enter+Space");
  check("paddle input changes the screen", !started.equals(moved), "holding ArrowRight for 700ms");
  check("game keeps animating while playing", !moved.equals(playing), "2.5s later");
  check("pause freezes the game", pausedA.equals(pausedB), "two screenshots 800ms apart while paused", true);
  check("no console errors", errors.length === 0, errors.slice(0, 5).join(" | "));
} catch (e) {
  check("smoke run completed", false, String(e.message ?? e));
} finally {
  try { await browser?.close(); } catch {}
  try { process.kill(-server.pid); } catch {}
}

const hardFail = checks.some((c) => !c.ok && !c.heuristic);
writeFileSync(`${OUT}/report.json`, JSON.stringify({ checks, screenshots, note: "Enter then Space is used to start; heuristic checks do not fail the run." }, null, 2));
for (const c of checks) console.log(`${c.ok ? "PASS" : c.heuristic ? "WARN" : "FAIL"}  ${c.name}${c.detail ? ` - ${c.detail}` : ""}`);
process.exit(hardFail ? 1 : 0);
