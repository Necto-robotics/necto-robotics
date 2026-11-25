import { curve, type CamKey } from "../journey/director";

/** The "today" journey's timeline: the seven chapters of the hall, the
 * worker, the graph and the Moon. Every visual parameter is a function of u.
 * Light/dark turns sit inside u in [i - 0.08, i + 0.08] (progress.TURN),
 * the stretch of scroll at a chapter boundary with no copy in view. */
export const T = {
  daylight: curve([[0, 1], [0.92, 1], [1.08, 0], [2.92, 0], [3.08, 1], [3.92, 1], [4.08, 0], [5.985, 0], [6, 1]]),
  studio: curve([[0.92, 0], [1.08, 1], [2.92, 1], [3.08, 0]]),
  explode: curve([[2.1, 0], [2.44, 1], [2.68, 1], [2.9, 0]]),
  /** The closing chapter: the sun clears the horizon inside the turn, with
   * no copy in view; `glory` is the rest, as it climbs and the hall fills. */
  dawn: curve([[5.985, 0], [6.1, 1]]),
  glory: curve([[6.06, 0], [7, 1]]),
  finale: curve([[6.12, 0], [6.6, 1]]),
  lines: curve([[3, 0], [3.14, 1], [3.86, 1], [3.94, 0]]),
  graph: curve([[3.9, 0], [4.36, 1], [4.86, 1], [4.95, 0]]),
  blackout: curve([[4.84, 0], [4.95, 1], [5.05, 0], [5.9, 0], [5.96, 1], [5.985, 1], [6.04, 0]]),
  hud: (u: number) => (u > 3.1 && u < 3.9 ? 1 : 0),
  drift: curve([[0, 1], [0.6, 0.4], [1.4, 0.6], [2.0, 0], [3.0, 0], [6.2, 0.6]]),
  orbit: curve([
    [1.15, 0], [1.5, 1], [2.85, 1], [3.0, 0],
    [3.12, 0], [3.3, 1], [3.8, 1], [3.92, 0],
    [4.3, 0], [4.45, 1], [4.86, 1], [4.95, 0],
    [5.15, 0], [5.35, 1], [5.8, 1], [5.94, 0],
    [6.12, 0], [6.3, 1],
  ]),
};

/** Where the hero robot parks: front-left of the plinth, turned toward the
 * opening camera. Heading follows the robot convention (forward = +X local,
 * rotation.y = heading). */
export const HERO = { pos: [-1.18, 0, 0.72] as [number, number, number], heading: -0.95 };

/** The one continuous shot. u = chapter index + progress through it.
 * Chapter 05 keys are in the lunar realm's own coordinates; the cut to and
 * from it happens inside a blackout.
 *
 * `ortho` drains the perspective for the two schematic chapters: the
 * exploded worker (02) is shown almost flat, like an assembly drawing; the
 * graph (04) keeps a little depth so its rings still stack. */
export const CAMERA_KEYS: CamKey[] = [
  // 00 Open: the hall, wide; robots small at the plinth.
  { u: 0.0, pos: [-4.4, 1.2, 3.7], look: [0.4, 0.55, -0.9], fov: 40 },
  { u: 0.55, pos: [-3.3, 0.95, 3.1], look: [0.1, 0.32, -0.3], fov: 36 },
  // 01 The worker: pick out the hero, then the room falls away.
  { u: 1.0, pos: [-2.15, 0.78, 2.7], look: [-1.1, 0.3, 0.6], fov: 30 },
  { u: 1.5, pos: [-0.62, 0.48, 1.62], look: [-1.18, 0.3, 0.7], fov: 28 },
  { u: 1.85, pos: [-0.9, 0.4, 1.78], look: [-1.18, 0.3, 0.72], fov: 28 },
  // 02 Inside: pull back and up to frame the exploded stack, perspective gone.
  { u: 2.2, pos: [-0.42, 0.62, 1.8], look: [-1.18, 0.36, 0.72], fov: 32, ortho: 0.9 },
  { u: 2.55, pos: [-0.3, 0.74, 1.95], look: [-1.15, 0.42, 0.72], fov: 34, ortho: 0.9 },
  { u: 2.85, pos: [-0.5, 0.62, 1.9], look: [-1.18, 0.32, 0.72], fov: 30, ortho: 0.9 },
  // 03 Building together: back into daylight, around the model.
  { u: 3.1, pos: [1.25, 0.78, 1.55], look: [0, 0.2, 0], fov: 32 },
  { u: 3.45, pos: [0.62, 0.98, 0.92], look: [0, 0.17, 0], fov: 30 },
  { u: 3.8, pos: [-0.7, 0.9, 0.85], look: [0, 0.17, 0], fov: 30 },
  // 04 The shared plan: rise with the bricks into the graph.
  { u: 4.1, pos: [0.35, 1.1, 4.3], look: [0, 1.15, 0], fov: 36, ortho: 0.55 },
  { u: 4.5, pos: [1.7, 1.4, 4.0], look: [0, 1.2, 0], fov: 36, ortho: 0.55 },
  { u: 4.85, pos: [2.8, 2.1, 2.6], look: [0, 1.15, 0], fov: 36, ortho: 0.55 },
  // 05 Beyond the arena (lunar realm coordinates).
  { u: 4.96, pos: [-26, 7.5, 34], look: [0, 1.5, 0], fov: 30 },
  { u: 5.5, pos: [-17, 4.2, 22], look: [0, 1.2, 0], fov: 30 },
  // ...and at the end the camera lifts from the work to the Earth.
  { u: 5.8, pos: [-11, 2.6, 16.5], look: [0, 1.6, 0], fov: 30 },
  { u: 5.94, pos: [-9.5, 2.0, 14.5], look: [7, 6.5, -16], fov: 30 },
  // 06 Close: first light. Low behind the robots, into the sun through the
  // glazed wall; then a slow crane up and back as the hall fills.
  { u: 5.98, pos: [-2.5, 0.3, 0.75], look: [0.4, 0.4, -0.05], fov: 30 },
  { u: 6.3, pos: [-3.0, 0.48, 0.9], look: [0.6, 0.5, -0.1], fov: 31 },
  { u: 6.7, pos: [-4.1, 0.8, 1.25], look: [1.0, 0.9, -0.2], fov: 34 },
  { u: 7.0, pos: [-4.7, 1.0, 1.4], look: [1.2, 1.25, -0.25], fov: 36 },
];
