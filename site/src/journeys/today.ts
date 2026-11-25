import type { JourneyDef } from "../journey/types";
import { loadArena } from "../scene/arena";
import { CAMERA_KEYS, T } from "./today-timeline";

/** The journey of what exists today: the hall, the worker, building
 * together, the shared plan, the Moon concept and first light. */
export const today: JourneyDef = {
  id: "today",
  keys: CAMERA_KEYS,
  scenes: [
    { id: "arena", spans: [[0, 7]], load: loadArena },
    {
      id: "lunar",
      spans: [[4.95, 5.97]],
      preload: 0.55,
      load: async (ctx) => (await import("../scene/lunar")).loadLunar(ctx),
    },
  ],
  scheme: (u) => (T.daylight(u) > 0.5 ? "light" : "dark"),
  blackout: T.blackout,
  orbit: T.orbit,
  drift: T.drift,
  stills: [
    ["ch-open", 0],
    ["ch-worker", 1.62],
    ["ch-inside", 2.56],
    ["ch-together", 3.62],
    ["ch-plan", 4.5],
    ["ch-beyond", 5.5],
    ["ch-status", 6.12],
  ],
};
