import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MODEL, OLLAMA } from "./config.js";
import { getDb } from "./db.js";
import { now } from "./time.js";

// AI gateway: local model first, results cached by (task, prompt). Tests swap the backend.
let backend = ollama;
export function setBackend(fn) { backend = fn || ollama; }

async function ollama(prompt, { timeoutMs = 60000 } = {}) {
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, stream: false, think: false, format: "json", options: { temperature: 0 }, prompt }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}`);
  return JSON.parse((await res.json()).response);
}

export async function json(task, prompt, opts = {}) {
  const hash = crypto.createHash("sha1").update(task + "\n" + prompt).digest("hex");
  const hit = getDb().prepare("SELECT output FROM ai_cache WHERE hash = ?").get(hash);
  if (hit && !opts.noCache) return JSON.parse(hit.output);
  const out = await backend(prompt, opts);
  getDb().prepare("INSERT OR REPLACE INTO ai_cache (hash, task, output, model, ts) VALUES (?, ?, ?, ?, ?)")
    .run(hash, task, JSON.stringify(out), MODEL, now());
  return out;
}

export async function available() {
  try { return (await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; }
}

// Claude (headless `claude -p`), for jobs where reliability matters more than speed/cost. Returns parsed JSON.
const CLAUDE_BIN = [path.join(os.homedir(), ".local/bin/claude"), "/usr/local/bin/claude", "/opt/homebrew/bin/claude"].find((p) => fs.existsSync(p)) || "claude";
let claudeBackend = null; // tests can swap
export function setClaudeBackend(fn) { claudeBackend = fn; }
export function claudeJson(prompt, { timeoutMs = 90000 } = {}) {
  if (claudeBackend) return claudeBackend(prompt);
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, ["-p", prompt + "\n\nReply with the JSON only, no prose, no code fences.", "--output-format", "text"], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("claude timed out")); }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      const m = out.match(/\{[\s\S]*\}/);
      if (code !== 0 || !m) return reject(new Error(`claude failed (${code}): ${(err || out).slice(0, 200)}`));
      try { resolve(JSON.parse(m[0])); } catch (e) { reject(new Error("claude returned invalid JSON")); }
    });
  });
}
