// The one list of Disciplines every screen uses: whatever modules are loaded (manifest = source of truth).
// Never hand-write a Discipline list in a view. A new module appears on Ranked, Profile and the Lobby automatically.
import { getDb } from "./db.js";

// Roadmap: Disciplines not built yet (shown as "coming"). Remove an entry when its module ships.
export const ROADMAP = [];

// Look for sample-season Disciplines that aren't real modules yet (preview only).
const SAMPLE_UI = {
  gym: { color: "#ffb36b", icon: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>' },
  vitality: { color: "#ff8fa3", icon: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>' },
  career: { color: "#ffd96b", icon: '<rect x="3" y="7.5" width="18" height="12" rx="2"/><path d="M8.5 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v2M3 13h18"/>' },
  diet: { color: "#8be38b", icon: '<path d="M12 21c-4 0-7-3-7-7 0-3 2-6 7-6s7 3 7 6c0 4-3 7-7 7zM12 8c0-2 1-4 3-5"/>' },
};
const FALLBACK = { color: "#c9d4ff", icon: '<circle cx="12" cy="12" r="8"/>' };

// One order everywhere (sidebar, Day, Ranked, Profile): solo Disciplines first, then each group with its members together.
const GROUP_ORDER = { body: 0, mind: 1, home: 2 };
export function registry() {
  return getDb().prepare("SELECT manifest FROM modules WHERE enabled = 1 ORDER BY id").all().map((r) => JSON.parse(r.manifest))
    .map((m) => ({ id: m.id, name: m.name, stat: m.stat, ui: m.ui || FALLBACK, goodDay: m.progression?.power?.goodDay || "", goodMetric: m.goodMetric || null, profile: m.profile || [] }))
    .sort((a, b) => (a.ui.group ? 1 : 0) - (b.ui.group ? 1 : 0) || (a.ui.group || "").localeCompare(b.ui.group || "") || (GROUP_ORDER[a.id] ?? 9) - (GROUP_ORDER[b.id] ?? 9) || a.id.localeCompare(b.id));
}
export function uiFor(id) { return registry().find((m) => m.id === id)?.ui || SAMPLE_UI[id] || FALLBACK; }
export function nameFor(id, fallback) { return registry().find((m) => m.id === id)?.name || fallback || ROADMAP.find((r) => r.id === id)?.name || id; }
export const roadmap = () => { const live = new Set(registry().map((m) => m.id)); return ROADMAP.filter((r) => !live.has(r.id)); };
