// This module's balancing numbers live in balance.json (merged into Balance defaults) and are read like every other number.
import * as Balance from "../../src/balance/index.js";
export const B = () => ({ levels: Balance.get("reading.levels") });
