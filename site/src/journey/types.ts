import type * as THREE from "three";
import type { Tier, TierReport } from "../perf/tier";
import type { Stage } from "./stage";
import type { CamKey } from "./director";
import type { Air } from "./atmosphere";

/** What the engine hands a scene when it loads it. */
export interface SceneCtx {
  stage: Stage;
  tier: Tier;
  report: TierReport;
  /** The overlay layer above the canvas (tags, HUD). */
  ui: HTMLElement;
  /** Pointer in normalised device coordinates; far outside (9, 9) until it moves. */
  pointer: THREE.Vector2;
}

export interface FrameState {
  /** Story position: chapter index + progress through it. */
  u: number;
  /** Seconds since the last frame; 0 for a settled or reduced-motion frame. */
  dt: number;
  /** Ambient clock (fixed during captures, 0 under reduced motion). */
  time: number;
  /** The camera cuts instead of flying (reduced motion). */
  cut: boolean;
  /** Time runs and the reader is not dragging the view, so hover may pick. */
  picking: boolean;
}

/** A loaded scene. Everything it draws must be a function of `FrameState`. */
export interface SceneHandle {
  /** What the stage renders while this scene is the one on screen. */
  scene: THREE.Scene;
  /** Before the camera moves for this frame. */
  update(f: FrameState): void;
  /** After the camera has settled, before render: camera-dependent work and overlays. */
  late?(f: FrameState): void;
  /** Light in the air for this frame, or null. */
  air?(): Air | null;
  /** Rewind ambient clocks so captures repeat exactly. */
  reset?(): void;
  dispose(): void;
  /** Dev-only handles exposed on `window.__necto`. */
  debug?: Record<string, unknown>;
}

export interface SceneSlot {
  /** Also the scene-lab id: `/?scene=<id>&u=<0..1>`. */
  id: string;
  /** Story ranges in which this scene updates. Where slots overlap, the later
   * loaded one is what the stage renders. */
  spans: [number, number][];
  load(ctx: SceneCtx): Promise<SceneHandle>;
  /** Start loading this far (in u) before the first span. Omit to load at mount. */
  preload?: number;
}

/** One journey: chapters come from the page (`[data-chapter]`), everything
 * else from here. Every parameter is a pure function of u, so scroll
 * reverses exactly and any frame can be captured. */
export interface JourneyDef {
  id: string;
  keys: CamKey[];
  scenes: SceneSlot[];
  scheme(u: number): "light" | "dark";
  /** 0..1 how dark the screen is; realms swap while it is black. */
  blackout(u: number): number;
  /** 0..1 where the reader may turn the camera: dwell shots, never a turn. */
  orbit(u: number): number;
  /** 0..1 hand-held breath. */
  drift(u: number): number;
  /** Chapter stills for the no-WebGL path: [name, u]. */
  stills: [string, number][];
}
