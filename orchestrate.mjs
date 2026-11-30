#!/usr/bin/env node
// orchestrate.mjs v2 - Stage 4: sequential orchestrator + retry loop + QA loop + hard budget limits.
// Zero dependencies. Needs Node 20+, git, and the `claude` CLI.
//
// Usage:
//   node orchestrate.mjs --dry-run   validate tasks.json and show the order, call nothing
//   node orchestrate.mjs             run everything not done yet, then QA
//   node orchestrate.mjs --no-qa     skip the QA stage
//
// Env (all optional):
//   TASKS_FILE         default tasks.json
//   TASK_TIMEOUT_MIN   default 15, per claude call
//   MAX_ATTEMPTS       default 3, attempts per task (first try + retries)
//   MAX_CLAUDE_CALLS   default 40, hard cap on claude calls in one run
//   MAX_RUN_MIN        default 120, hard cap on total run time
//   QA_ROUNDS          default 2, max QA rounds
//   CLAUDE_BIN         default claude
//   CLAUDE_FLAGS       default "--permission-mode acceptEdits --allowedTools Read,Write,Edit,Bash,Glob,Grep,Task"
//                      check `claude --help`, flag names can differ between versions
//   DEFAULT_GATE       default "npm run build && npm test"
//   SKIP_PW_SETUP=1    do not auto-install playwright before QA

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";

const TASKS_FILE = process.env.TASKS_FILE ?? "tasks.json";
const LOG_DIR = "logs";
const QA_DIR = `${LOG_DIR}/qa`;
const TASK_TIMEOUT_MS = Number(process.env.TASK_TIMEOUT_MIN ?? 15) * 60_000;
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS ?? 3);
const MAX_CLAUDE_CALLS = Number(process.env.MAX_CLAUDE_CALLS ?? 40);
const MAX_RUN_MIN = Number(process.env.MAX_RUN_MIN ?? 120);
const QA_ROUNDS = Number(process.env.QA_ROUNDS ?? 2);
const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";
const CLAUDE_FLAGS = (
  process.env.CLAUDE_FLAGS ??
  "--permission-mode acceptEdits --allowedTools Read,Write,Edit,Bash,Glob,Grep,Task"
)
  .split(" ")
  .filter(Boolean);
const DEFAULT_GATE = process.env.DEFAULT_GATE ?? "npm run build && npm test";
const DRY_RUN = process.argv.includes("--dry-run");
const NO_QA = process.argv.includes("--no-qa");
const WORKER_MODULES = ["core", "physics", "levels", "render"]; // modules that have a <module>-worker agent

// ---------- helpers ----------

const t0 = Date.now();
const stamp = () => `[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`;
const log = (msg) => console.log(`${stamp()} ${msg}`);
const tail = (s, n = 80) => String(s ?? "").split("\n").slice(-n).join("\n");

function sh(cmd, opts = {}) {
  return spawnSync("bash", ["-c", cmd], {
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
    ...opts,
  });
}

function die(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(2);
}

// ---------- budget (hard limits) ----------

let claudeCalls = 0;
let budgetStop = null;

function budgetLeft() {
  if (claudeCalls >= MAX_CLAUDE_CALLS) return `max claude calls reached (${MAX_CLAUDE_CALLS})`;
  if (Date.now() - t0 > MAX_RUN_MIN * 60_000) return `max run time reached (${MAX_RUN_MIN} min)`;
  return null;
}

// ---------- load + validate ----------

function loadTasks() {
  if (!existsSync(TASKS_FILE)) die(`${TASKS_FILE} not found`);
  let tasks;
  try {
    tasks = JSON.parse(readFileSync(TASKS_FILE, "utf8"));
  } catch (e) {
    die(`${TASKS_FILE} is not valid JSON: ${e.message}`);
  }
  if (!Array.isArray(tasks) || tasks.length === 0) die(`${TASKS_FILE} must be a non-empty array`);
  for (const t of tasks) t.dependsOn ??= [];
  return tasks;
}

function validate(tasks) {
  const errors = [];
  const warnings = [];
  const ids = new Set();

  for (const t of tasks) {
    if (!t.id || !t.module || !t.goal) {
      errors.push(`task needs id, module and goal: ${JSON.stringify(t)}`);
      continue;
    }
    if (ids.has(t.id)) errors.push(`duplicate id ${t.id}`);
    ids.add(t.id);
  }
  for (const t of tasks) {
    for (const d of t.dependsOn) {
      if (d === t.id) errors.push(`${t.id} depends on itself`);
      else if (!ids.has(d)) errors.push(`${t.id} depends on unknown id ${d}`);
    }
  }

  const indeg = new Map(tasks.map((t) => [t.id, t.dependsOn.filter((d) => ids.has(d)).length]));
  const queue = [...indeg].filter(([, n]) => n === 0).map(([id]) => id);
  let seen = 0;
  while (queue.length) {
    const cur = queue.shift();
    seen++;
    for (const t of tasks) {
      if (t.dependsOn.includes(cur)) {
        indeg.set(t.id, indeg.get(t.id) - 1);
        if (indeg.get(t.id) === 0) queue.push(t.id);
      }
    }
  }
  if (seen < tasks.length) {
    const stuck = [...indeg].filter(([, n]) => n > 0).map(([id]) => id);
    errors.push(`dependency cycle among: ${stuck.join(", ")}`);
  }

  const roots = tasks.filter((t) => t.dependsOn.length === 0);
  if (!roots.some((t) => t.module === "scaffold")) {
    warnings.push('no root task has module "scaffold"; workers may start without a project to build');
  }
  for (const r of roots) {
    if (r.module !== "scaffold") warnings.push(`${r.id} (${r.module}) has no dependsOn and is not the scaffold`);
  }
  return { errors, warnings };
}

// ---------- git ----------

function doneFromGit() {
  const r = sh("git log --format=%s");
  if (r.status !== 0) return new Set();
  const done = new Set();
  for (const line of r.stdout.split("\n")) {
    const m = line.match(/^\[orch\] (\S+):/);
    if (m) done.add(m[1]);
  }
  return done;
}

function ensureCleanTree() {
  if (sh("git rev-parse --is-inside-work-tree").status !== 0) die("not inside a git repository");
  const dirty = sh("git status --porcelain").stdout.trim();
  if (dirty) {
    die(
      "working tree is not clean. Commit or stash first (the orchestrator resets the tree when a task fails for good).\n" +
        "Tip: .gitignore should contain node_modules, dist, logs, .DS_Store.\n" +
        dirty,
    );
  }
}

function rollback() {
  sh("git reset --hard HEAD && git clean -fd");
}

// ---------- calling claude ----------

function callClaude(prompt) {
  claudeCalls++;
  const r = spawnSync(CLAUDE_BIN, ["-p", prompt, ...CLAUDE_FLAGS], {
    encoding: "utf8",
    timeout: TASK_TIMEOUT_MS,
    maxBuffer: 100 * 1024 * 1024,
  });
  const out = `# claude exit=${r.status} signal=${r.signal ?? ""}\n${r.stdout ?? ""}\n${r.stderr ?? ""}\n`;
  if (r.error) {
    const why = r.error.code === "ETIMEDOUT" ? `timeout after ${TASK_TIMEOUT_MS / 60000} min` : r.error.message;
    return { ok: false, out, reason: why };
  }
  if (r.status !== 0) return { ok: false, out, reason: `claude exited with ${r.status}` };
  return { ok: true, out };
}

function buildPrompt(task, attempt, feedback) {
  const isScaffold = task.module === "scaffold";
  const worker = `${task.module}-worker`;
  const lines = [
    "You are being run by an orchestrator script, not a human. Do exactly one task and then stop.",
    "",
    `Task id: ${task.id}`,
    `Module: ${task.module}`,
    `Goal: ${task.goal}`,
    `Done check: ${task.doneCheck ?? "(none given)"}`,
    "",
    "Instructions:",
    "- Read CLAUDE.md and GAME.md first. src/types.ts is the contract.",
    isScaffold
      ? "- Do this task yourself (no worker agent for scaffold)."
      : `- Delegate this task to the ${worker} subagent. Do not implement it yourself.`,
    "- Only edit files owned by this module (GAME.md section 4).",
    "- Do not run git commit. The orchestrator commits.",
    "- Run `npm run build` and `npm test` before you finish.",
    "- Finish with a short summary: what you did, what you could not do, and any spec ambiguity (also add it to NOTES.md).",
  ];
  if (attempt > 1 && feedback) {
    lines.push(
      "",
      `This is attempt ${attempt} of ${MAX_ATTEMPTS}. The previous attempt did not pass the orchestrator's check.`,
      "Your earlier changes are still in the working tree. Fix the problem described below instead of starting over.",
      "",
      "Feedback from the orchestrator:",
      feedback,
    );
  }
  return lines.join("\n");
}

// ---------- running one task (with retries) ----------

function runGate(check) {
  const prefix = existsSync("package.json") ? "npm install --no-audit --no-fund >/dev/null 2>&1; " : "";
  return sh(prefix + check);
}

function runTask(task) {
  mkdirSync(LOG_DIR, { recursive: true });
  const logFile = `${LOG_DIR}/${task.id}.log`;
  const started = Date.now();
  let text = "";
  let feedback = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const stop = budgetLeft();
    if (stop) {
      writeFileSync(logFile, text);
      budgetStop = stop;
      return { ok: false, reason: `budget: ${stop}`, logFile };
    }
    log(`  ${task.id} attempt ${attempt}/${MAX_ATTEMPTS}`);

    const c = callClaude(buildPrompt(task, attempt, feedback));
    text += `\n===== attempt ${attempt}: worker =====\n${c.out}`;
    if (!c.ok) {
      feedback = `The previous attempt failed to run: ${c.reason}. Make sure the task is completed.`;
      log(`  ${task.id} attempt ${attempt}: ${c.reason}`);
      continue;
    }

    const check = task.checkCmd ?? DEFAULT_GATE;
    const gate = runGate(check);
    text += `\n===== attempt ${attempt}: gate \`${check}\` exit=${gate.status} =====\n${gate.stdout}\n${gate.stderr}\n`;
    if (gate.status !== 0) {
      feedback = `The orchestrator ran \`${check}\` and it failed with exit ${gate.status}. Last output:\n${tail(gate.stdout + "\n" + gate.stderr)}`;
      log(`  ${task.id} attempt ${attempt}: gate failed (exit ${gate.status})`);
      continue;
    }

    const msg = `[orch] ${task.id}: ${task.goal}`.replace(/["`$\\]/g, "'").replace(/\n/g, " ").slice(0, 200);
    const commit = sh(`git add -A && git commit --allow-empty -q -m "${msg}"`);
    if (commit.status !== 0) {
      writeFileSync(logFile, text);
      return { ok: false, reason: `git commit failed: ${commit.stderr}`, logFile };
    }
    if (!sh("git show --stat --format= HEAD").stdout.trim()) log(`  warning: ${task.id} passed but changed no files`);
    writeFileSync(logFile, text);
    return { ok: true, attempts: attempt, seconds: ((Date.now() - started) / 1000).toFixed(0), logFile };
  }

  writeFileSync(logFile, text);
  const first = (feedback ?? "unknown").split("\n")[0];
  return { ok: false, reason: `failed after ${MAX_ATTEMPTS} attempts. Last: ${first}`, logFile };
}

// ---------- executing a plan ----------

const done = new Set();
const failed = new Map(); // id -> reason

function executePlan(plan) {
  while (true) {
    const pending = plan.filter((t) => !done.has(t.id) && !failed.has(t.id));
    if (pending.length === 0) return;

    if (!DRY_RUN) {
      const stop = budgetLeft();
      if (stop) {
        budgetStop = stop;
        log(`BUDGET: ${stop}. Stopping with ${pending.length} task(s) left.`);
        return;
      }
    }

    const ready = pending.filter((t) => t.dependsOn.every((d) => done.has(d)));
    if (ready.length === 0) {
      log("STUCK: nothing is ready, but tasks remain. Blockers:");
      for (const t of pending) {
        const blockers = t.dependsOn
          .filter((d) => !done.has(d))
          .map((d) => (failed.has(d) ? `${d} (FAILED)` : `${d} (not done)`));
        log(`  ${t.id} [${t.module}] waits on ${blockers.join(", ")}`);
      }
      return;
    }

    const task = ready[0];
    if (DRY_RUN) {
      log(`would run ${task.id} [${task.module}] deps=[${task.dependsOn.join(",")}] - ${task.goal}`);
      done.add(task.id);
      continue;
    }

    log(`START ${task.id} [${task.module}] - ${task.goal}`);
    const res = runTask(task);
    if (res.ok) {
      done.add(task.id);
      log(`PASS  ${task.id} (${res.seconds}s, attempt ${res.attempts}) log: ${res.logFile}`);
    } else {
      failed.set(task.id, res.reason);
      rollback();
      log(`FAIL  ${task.id}: ${res.reason} (tree reset) log: ${res.logFile}`);
      if (budgetStop) return;
    }
  }
}

// ---------- QA stage ----------

function ensurePlaywright() {
  if (process.env.SKIP_PW_SETUP === "1") return true;
  const has = () => sh(`node -e "import('playwright').then(()=>process.exit(0)).catch(()=>process.exit(1))"`).status === 0;
  if (has()) return true;
  log("QA setup: installing playwright (dev dependency) and chromium, this can take a few minutes");
  const a = sh("npm install -D playwright --no-audit --no-fund", { timeout: 5 * 60_000 });
  if (a.status !== 0) return log(`QA setup failed: ${tail(a.stderr, 5)}`), false;
  const b = sh("npx playwright install chromium", { timeout: 10 * 60_000 });
  if (b.status !== 0) return log(`QA setup failed: ${tail(b.stderr, 5)}`), false;
  sh(`git add -A && git commit -q -m "[orch] qa-setup: playwright dev dependency"`);
  return true;
}

function qaPrompt(round) {
  return [
    "You are being run by an orchestrator script, not a human.",
    `Use the qa agent for this job (QA round ${round}).`,
    `Read ${QA_DIR}/report.json and the screenshots in ${QA_DIR}/, compare with GAME.md sections 5 and 6, and write ${QA_DIR}/issues.json.`,
    "Do not edit any other file. Finish with a one-paragraph summary.",
  ].join("\n");
}

function qaRound(round) {
  mkdirSync(QA_DIR, { recursive: true });
  rmSync(`${QA_DIR}/issues.json`, { force: true });
  rmSync(`${QA_DIR}/report.json`, { force: true });

  const smoke = sh("node qa/smoke.mjs", { timeout: 5 * 60_000 });
  writeFileSync(`${QA_DIR}/smoke-output.txt`, `${smoke.stdout}\n${smoke.stderr}`);
  log(`QA round ${round}: smoke test exit ${smoke.status}`);

  const stop = budgetLeft();
  if (stop) {
    budgetStop = stop;
    log(`BUDGET: ${stop}. Skipping QA review.`);
    return { clean: false, reason: "budget" };
  }

  const c = callClaude(qaPrompt(round));
  writeFileSync(`${LOG_DIR}/qa-round-${round}.log`, c.out);

  let issues = [];
  try {
    issues = JSON.parse(readFileSync(`${QA_DIR}/issues.json`, "utf8"));
    if (!Array.isArray(issues)) throw new Error("issues.json must be an array");
  } catch (e) {
    log(`QA round ${round}: could not read issues.json (${e.message})`);
    issues = [];
    if (smoke.status === 0) return { clean: false, reason: "qa agent produced no readable issues.json" };
  }

  if (smoke.status !== 0) {
    let failing = "smoke test failed";
    try {
      const rep = JSON.parse(readFileSync(`${QA_DIR}/report.json`, "utf8"));
      const bad = rep.checks.filter((k) => !k.ok && !k.heuristic).map((k) => `${k.name}: ${k.detail}`);
      if (bad.length) failing = bad.join("; ");
    } catch {}
    issues.push({ severity: "blocker", module: "core", summary: `Smoke test failed: ${failing}`, evidence: "logs/qa/report.json", suggestedFix: "Make the game start and respond to input without console errors." });
  }

  const serious = issues.filter((i) => ["blocker", "major"].includes(i.severity));
  log(`QA round ${round}: ${issues.length} issue(s), ${serious.length} blocker/major`);
  if (serious.length === 0) return { clean: true };

  const fixTasks = serious.map((i, n) => ({
    id: `Q${round}-${n + 1}`,
    module: WORKER_MODULES.includes(i.module) ? i.module : "core",
    goal: `QA fix: ${i.summary}. Hint: ${i.suggestedFix ?? "n/a"}. Evidence: ${i.evidence ?? "n/a"}`,
    doneCheck: "build and tests pass and the issue no longer reproduces",
    dependsOn: [],
  }));
  executePlan(fixTasks);
  return { clean: false, reason: `${serious.length} issue(s) sent to workers` };
}

// ---------- main ----------

const tasks = loadTasks();
const { errors, warnings } = validate(tasks);
for (const w of warnings) log(`warning: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`INVALID: ${e}`);
  process.exit(2);
}
if (!DRY_RUN) ensureCleanTree();

for (const id of doneFromGit()) done.add(id);
if (done.size) log(`already done (from git log): ${[...done].join(", ")}`);

executePlan(tasks);

let qaStatus = "skipped";
const planComplete = tasks.every((t) => done.has(t.id));
if (DRY_RUN) {
  qaStatus = existsSync("qa/smoke.mjs") ? `would run up to ${QA_ROUNDS} round(s)` : "skipped (qa/smoke.mjs missing)";
} else if (NO_QA) {
  qaStatus = "skipped (--no-qa)";
} else if (!planComplete) {
  qaStatus = "skipped (plan incomplete)";
  log("QA skipped: not all tasks are done");
} else if (!existsSync("qa/smoke.mjs")) {
  qaStatus = "skipped (qa/smoke.mjs missing)";
  log("QA skipped: qa/smoke.mjs not found");
} else if (!ensurePlaywright()) {
  qaStatus = "skipped (playwright setup failed)";
} else {
  qaStatus = "not clean";
  for (let round = 1; round <= QA_ROUNDS && !budgetStop; round++) {
    const r = qaRound(round);
    if (r.clean) {
      qaStatus = `clean after round ${round}`;
      break;
    }
    qaStatus = `not clean after round ${round} (${r.reason})`;
  }
  if (qaStatus.startsWith("not clean") && !budgetStop) {
    const final = sh("node qa/smoke.mjs", { timeout: 5 * 60_000 });
    qaStatus += `; final smoke test ${final.status === 0 ? "PASS" : "FAIL"}`;
  }
}

// ---------- summary ----------

const blocked = tasks.filter((t) => !done.has(t.id) && !failed.has(t.id));
console.log("\n===== SUMMARY =====");
console.log(`done:    ${[...done].join(", ") || "-"}`);
console.log(`failed:  ${[...failed].map(([id, why]) => `${id} (${why})`).join("; ") || "-"}`);
console.log(`blocked: ${blocked.map((t) => t.id).join(", ") || "-"}`);
console.log(`qa:      ${qaStatus}`);
if (budgetStop) console.log(`budget:  STOPPED EARLY - ${budgetStop}`);
console.log(`usage:   ${claudeCalls}/${MAX_CLAUDE_CALLS} claude calls, ${((Date.now() - t0) / 1000).toFixed(0)}s${DRY_RUN ? " (dry run)" : ""}`);
const ok = failed.size === 0 && blocked.length === 0 && !budgetStop && (qaStatus.startsWith("clean") || qaStatus.startsWith("skipped") || qaStatus.startsWith("would"));
process.exit(ok ? 0 : 1);
