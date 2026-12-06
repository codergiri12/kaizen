import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOME = process.env.KAIZEN_HOME || path.join(os.homedir(), ".kaizen");
export const PORT = Number(process.env.KAIZEN_PORT || 4318);
export const OLLAMA = process.env.KAIZEN_OLLAMA || "http://127.0.0.1:11434";
export const MODEL = process.env.KAIZEN_MODEL || "qwen3.5:4b";
export const DB_FILE = process.env.KAIZEN_DB || path.join(HOME, "kaizen.db");
export const POLICY_FILE = path.join(HOME, "policy.json");
// Family resolvers: they also block adult sites, so even our own lookups stay filtered.
export const UPSTREAM_DNS = ["1.1.1.3", "1.0.0.3"];

if (DB_FILE !== ":memory:") fs.mkdirSync(HOME, { recursive: true });
