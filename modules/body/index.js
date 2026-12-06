import { habitDiscipline } from "../../src/habitDiscipline.js";
// Habits are data: the starter ladder is data/ladder.json (first run only); after that, the dashboard edits your copy.
export async function init(ctx) { habitDiscipline(ctx); }
