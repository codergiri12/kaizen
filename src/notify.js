import { execFile } from "node:child_process";

/** Native macOS notification; no-op elsewhere and in tests. */
export function notify(title, message) {
  if (process.platform !== "darwin" || process.env.KAIZEN_QUIET) return;
  if (process.env.KAIZEN_SANDBOX === "1") title = `[Sandbox] ${title}`;
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').slice(0, 220);
  execFile("osascript", ["-e", `display notification "${esc(message)}" with title "${esc(title)}"`], () => {});
}
