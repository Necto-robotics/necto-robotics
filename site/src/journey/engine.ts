import * as THREE from "three";
import Lenis from "lenis";
import type { TierReport } from "../perf/tier";
import { createStage, type Stage } from "./stage";
import { Progress } from "./progress";
import { Director } from "./director";
import { Governor } from "./governor";
import { Orbit } from "./orbit";
import { initChapterIndex } from "../ui/chapter-index";
import type { FrameState, JourneyDef, SceneCtx, SceneHandle, SceneSlot } from "./types";

/** A lazy scene is freed once the reader is this far (in u) outside its spans. */
const KEEP = 2;

interface Slot {
  def: SceneSlot;
  handle: SceneHandle | null;
  loading: Promise<SceneHandle> | null;
}

const near = (s: SceneSlot, u: number, margin: number) => s.spans.some(([a, b]) => u >= a - margin && u <= b + margin);

/** Plays a journey definition: scroll to u, u to camera and scenes, scenes
 * to the stage. Knows nothing about any particular chapter. */
export async function mountJourney(def: JourneyDef, report: TierReport): Promise<void> {
  const stageEl = document.querySelector<HTMLElement>(".stage")!;
  const canvas = stageEl.querySelector<HTMLCanvasElement>(".stage__canvas")!;
  const ui = stageEl.querySelector<HTMLElement>(".stage__ui")!;
  const params = new URLSearchParams(location.search);

  const stage = createStage(canvas, report.tier);
  const { camera, renderer } = stage;
  const pointer = new THREE.Vector2(9, 9);
  const ctx: SceneCtx = { stage, tier: report.tier, report, ui, pointer };

  // Scene lab (dev): `?scene=<id>&u=<0..1>` mounts one scene alone and holds
  // it at local u of its first span, with the reader's orbit always on.
  const labId = import.meta.env.DEV ? params.get("scene") : null;
  const labSlot = labId ? def.scenes.find((s) => s.id === labId) : undefined;
  if (labId && !labSlot) console.warn(`[necto] no scene "${labId}" in journey "${def.id}"`);
  const slots: Slot[] = def.scenes
    .filter((s) => !labSlot || s === labSlot)
    .map((s) => ({ def: s, handle: null, loading: null }));

  // While captures run, nothing is freed: they jump across the whole journey.
  let holding = false;
  const load = (slot: Slot): Promise<SceneHandle> => {
    if (slot.handle) return Promise.resolve(slot.handle);
    slot.loading ??= slot.def.load(ctx).then((h) => {
      slot.handle = h;
      slot.loading = null;
      return h;
    });
    return slot.loading;
  };
  const maintain = (u: number) => {
    for (const slot of slots) {
      const lazy = slot.def.preload !== undefined;
      if (!lazy) continue;
      if (!slot.handle && !slot.loading && near(slot.def, u, slot.def.preload!)) {
        load(slot).catch((e) => {
          slot.loading = null;
          console.warn(`[necto] scene "${slot.def.id}" unavailable`, e);
        });
      } else if (slot.handle && !holding && !near(slot.def, u, KEEP)) {
        slot.handle.dispose();
        slot.handle = null;
      }
    }
  };
  const loadAll = () => Promise.all(slots.map(load));

  await Promise.all(slots.filter((s) => labSlot || s.def.preload === undefined).map(load));

  const progress = new Progress();
  const director = new Director(def.keys);
  director.cut = report.reducedMotion;
  const setChapter = initChapterIndex(null);
  const governor = new Governor(stage);
  const controls = document.querySelector<HTMLElement>("[data-view-controls]");
  const orbit = new Orbit(stageEl, controls);

  // Weighted wheel scrolling: the wheel feeds a damped velocity instead of
  // jumping the page, so the stage moves with mass. Touch, keyboard,
  // scrollbar and anchors stay native; reduced motion and ?scroll=native
  // switch it off entirely.
  const lenis =
    !report.reducedMotion && matchMedia("(pointer: fine)").matches && params.get("scroll") !== "native"
      ? new Lenis({ autoRaf: false, lerp: 0.085, smoothWheel: true, syncTouch: false, anchors: true })
      : null;
  document.addEventListener("drawer:toggle", (e) => {
    if ((e as CustomEvent<boolean>).detail) lenis?.stop();
    else lenis?.start();
  });

  // Desktop leaves the left third for copy; phones split screen instead.
  const applyLayout = () => {
    stage.lensShift = matchMedia("(min-width: 48rem)").matches ? 0.3 : 0;
    stage.resize();
    progress.measure();
  };
  applyLayout();
  addEventListener("resize", applyLayout);

  const track = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  canvas.parentElement!.addEventListener("pointermove", track);
  document.addEventListener("pointermove", (e) => {
    if (!(e.target as HTMLElement).closest?.(".stage")) track(e);
  });

  let paused = false;
  let labU: number | null = null;
  if (labSlot) {
    const [a, b] = labSlot.spans[0]!;
    labU = a + (b - a) * Math.min(1, Math.max(0, Number(params.get("u") ?? 0)));
  }
  let uOverride: number | null = labU;
  let last = performance.now();
  let time = 0;
  let fixedTime: number | null = null;
  let lastChapter = -1;
  let orbitOn = false;

  const footer = document.querySelector(".site-footer");
  if (footer) {
    new IntersectionObserver(
      ([e]) => {
        paused = !!e && e.intersectionRatio > 0.98;
      },
      { threshold: [0, 0.98, 1] }
    ).observe(footer);
  }

  const frame = (now: number) => {
    lenis?.raf(now);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (paused || document.hidden) return;
    // Reduced motion: no ambient animation at all, only what the reader scrolls.
    time = fixedTime ?? (report.reducedMotion ? 0 : time + dt);
    const u = uOverride ?? progress.update();
    maintain(u);
    if (report.reducedMotion && uOverride === null) {
      // Camera cuts between chapters get a short fade instead of a flight.
      const ch = Math.floor(u);
      if (ch !== lastChapter) {
        lastChapter = ch;
        stageEl.removeAttribute("data-live");
        requestAnimationFrame(() => stageEl.setAttribute("data-live", ""));
      }
    }
    renderFrame(u, report.reducedMotion ? 0 : dt);
    governor.sample(dt);
  };

  /** `quiet` renders u with the camera snapped and leaves the page alone:
   * no scheme, chapter marker, orbit controls or overlays. */
  const renderFrame = (u: number, dt: number, quiet = false) => {
    const blackout = def.blackout(u);
    const chapter = progress.chapters[Math.min(progress.chapters.length - 1, Math.floor(u))];

    if (!quiet) {
      // Scheme follows what the reader actually sees.
      const scheme = def.scheme(u);
      if (document.documentElement.dataset.scheme !== scheme) document.documentElement.dataset.scheme = scheme;
      setChapter(chapter?.id ?? "open");
    }

    const live = slots.filter((s) => s.handle && near(s.def, u, 0)).map((s) => s.handle!);
    const f: FrameState = { u, dt, time, cut: director.cut, picking: dt > 0 && !orbit.active };
    for (const h of live) h.update(f);

    // Camera: the authored shot, then whatever the reader has turned it by.
    // Snap through the blackouts: the realm changes while the screen is dark.
    const allow = quiet ? 0 : labSlot ? 1 : uOverride !== null ? 0 : def.orbit(u);
    if (!quiet) {
      orbit.update(dt, allow);
      const on = allow > 0.5;
      if (on !== orbitOn) {
        orbitOn = on;
        if (controls) controls.hidden = !on;
        stageEl.toggleAttribute("data-orbit", on);
      }
    }
    const drift = quiet || uOverride !== null ? 0 : def.drift(u);
    director.update(u, blackout > 0.85 ? 0 : dt, camera, drift, orbit.offset, allow);

    f.cut = director.cut;
    if (!quiet) for (const h of live) h.late?.(f);

    // The last live scene is the one on screen.
    const shown = live[live.length - 1];
    stage.setAir(shown?.air?.() ?? null, time);
    stage.render(shown?.scene ?? stage.scene);
    if (!quiet) canvas.style.filter = blackout > 0.001 ? `brightness(${1 - blackout})` : "";
  };

  // A first visit compiles each chapter's shaders the first time it comes
  // into view, which stalls the scroll for up to half a second. Render the
  // loaded scenes once across the journey behind the poster instead, a few
  // samples per frame so the page stays responsive.
  // The step is fine enough to catch brief overlaps, such as the fleet still
  // on screen as the graph's light comes up.
  const warm = async () => {
    const end = Math.max(...slots.flatMap((s) => s.def.spans.map(([, b]) => b)));
    for (let i = 0; i / 20 <= end; i++) {
      renderFrame(i / 20, 0, true);
      if (i % 4 === 3) await new Promise(requestAnimationFrame);
    }
  };

  // First frame matches the poster; then fade the canvas in over it.
  if (!labSlot) await warm();
  renderFrame(uOverride ?? progress.update(), 0);
  stageEl.toggleAttribute("data-live", true);
  renderer.setAnimationLoop(frame);

  if (import.meta.env.DEV) {
    const { captureCanvas } = await import("../dev/capture");
    /** Hold u with the camera snapped to it and the clocks fixed. */
    const settle = (u: number, t = 0) => {
      uOverride = u;
      fixedTime = time = t;
      director.cut = false;
      renderFrame(u, 0);
      renderFrame(u, 0);
    };
    const release = () => {
      director.cut = report.reducedMotion;
      uOverride = labU;
      fixedTime = null;
      holding = false;
    };
    const necto: Record<string, unknown> = {
      def,
      stage,
      progress,
      director,
      orbit,
      lenis,
      scenes: Object.fromEntries(slots.map((s) => [s.def.id, s])),
      /** Render u with the camera settled, for captures. */
      async shot(u: number, name: string, t = 0) {
        uOverride = u;
        fixedTime = time = t;
        director.cut = true;
        renderFrame(u, 0);
        director.cut = report.reducedMotion;
        renderFrame(u, 0);
        return captureCanvas(name, canvas);
      },
      release,
      /** Regression frames: local u 0, 0.35, 0.7 of every chapter, settled. */
      async frames(dir: "tests/baseline" | "captures/frames" = "captures/frames") {
        holding = true;
        await loadAll();
        const out: string[] = [];
        for (let i = 0; i < progress.chapters.length; i++) {
          for (const t of [0, 0.35, 0.7]) {
            for (const s of slots) s.handle?.reset?.();
            settle(i + t);
            const name = `ch${i}-${String(Math.round(t * 100)).padStart(2, "0")}`;
            await captureCanvas(name, canvas, { dir, quality: 0.95 });
            out.push(name);
          }
        }
        release();
        return out;
      },
      async stills() {
        holding = true;
        await loadAll();
        const shoot = async (name: string, u: number) => {
          settle(u);
          await captureCanvas(name, canvas, { dir: "public/media/stills", quality: 0.92 });
        };
        // The poster is the live first frame, composition and all.
        await shoot("poster", 0);
        // Chapter stills sit beside their copy, so they are centred.
        const shift = stage.lensShift;
        stage.lensShift = 0;
        stage.resize();
        for (const [name, u] of def.stills) await shoot(name, u);
        stage.lensShift = shift;
        stage.resize();
        release();
        return "stills written";
      },
    };
    for (const s of slots) Object.assign(necto, s.handle?.debug);
    (window as unknown as { __necto: typeof necto }).__necto = necto;
    if (params.get("capture") === "stills") void (necto.stills as () => Promise<string>)();
  }
}

export type { Stage };
