import * as THREE from "three";
import type { SceneCtx, SceneHandle } from "../journey/types";
import { createEnvironments } from "../journey/env";
import { T, HERO } from "../journeys/today-timeline";
import { loadGLB } from "./assets";
import { loadBrickAssets } from "./bricks";
import { createHall } from "./hall";
import { Build } from "./build";
import { Robot, POSES, partOf } from "./robot";
import { GraphRealm } from "./graph";
import { Hud } from "../ui/hud";
import { PartTags } from "../ui/part-tags";
import { ConceptTags } from "../ui/concept-tags";
import { getLogDrawer } from "../ui/drawer";

/** The hall and everything in it: the build tape, the hero worker in its
 * studio, the graph realm, and their overlays. Chapters 00 to 04 and 06 of
 * the "today" journey; it keeps updating under the lunar chapter so the
 * look carries through the blackouts. */
export async function loadArena(ctx: SceneCtx): Promise<SceneHandle> {
  const { stage, tier, report, ui, pointer } = ctx;
  const { scene, camera, renderer } = stage;

  const [workerGltf, fleetGltf, hallGltf, bricks] = await Promise.all([
    loadGLB("worker.glb"),
    tier === "low" ? loadGLB("worker-lod.glb") : Promise.resolve(null),
    loadGLB("hall.glb"),
    loadBrickAssets(),
  ]);

  scene.background = new THREE.Color(0x000000);
  const envs = createEnvironments(renderer);
  scene.environment = envs.hall;

  const hall = createHall(hallGltf, tier);
  scene.add(hall.group);

  const shadows = tier !== "low";
  const build = new Build({
    model: bricks.data.car,
    geometries: bricks.geometries,
    robotTemplate: (fleetGltf ?? workerGltf).scene,
    workers: bricks.data.workers,
    plinthTop: hall.plinthTop,
    shadows,
  });
  scene.add(build.group);

  // The hero: one robot parked at the front of the plinth, presented in the
  // studio chapters and taken apart in chapter 02.
  const hero = new Robot(workerGltf.scene, { unique: true, shadows });
  hero.root.position.set(HERO.pos[0], hall.plinthTop, HERO.pos[2]);
  hero.root.rotation.y = HERO.heading;
  hero.setPose(POSES.display);
  hero.setGrip(1);
  hero.setStatus(3.5);
  scene.add(hero.root);

  // Studio rig: a key softbox, a rim and a glossy black floor under the hero.
  const key = new THREE.SpotLight(0xffffff, 0, 6, Math.PI / 11, 0.9, 1.4);
  key.position.set(HERO.pos[0] + 1.1, 1.5, HERO.pos[2] + 1.3);
  key.target = hero.root;
  key.castShadow = shadows;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0005;
  key.shadow.radius = 4;
  const rim = new THREE.DirectionalLight(0xffffff, 0);
  rim.position.set(HERO.pos[0] - 1.6, 1.1, HERO.pos[2] - 1.4);
  rim.target = hero.root;
  const fill = new THREE.PointLight(0xffffff, 0, 3, 2);
  fill.position.set(HERO.pos[0] - 0.4, 0.5, HERO.pos[2] + 1.2);
  scene.add(key, rim, fill);
  // A soft pool of floor that fades to black at its edge: no horizon line.
  const pool = document.createElement("canvas");
  pool.width = pool.height = 256;
  const pg = pool.getContext("2d")!;
  const grad = pg.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, "#fff");
  grad.addColorStop(0.45, "#888");
  grad.addColorStop(1, "#000");
  pg.fillStyle = grad;
  pg.fillRect(0, 0, 256, 256);
  const studioFloor = new THREE.Mesh(
    new THREE.CircleGeometry(2.4, 96),
    new THREE.MeshStandardMaterial({
      color: 0x050505,
      roughness: 0.68,
      metalness: 0,
      transparent: true,
      opacity: 0,
      alphaMap: new THREE.CanvasTexture(pool),
      depthWrite: false,
    })
  );
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.set(HERO.pos[0], hall.plinthTop + 0.0008, HERO.pos[2]);
  studioFloor.receiveShadow = shadows;
  scene.add(studioFloor);

  const graph = new GraphRealm({ build, plinthTop: hall.plinthTop, tier });
  scene.add(graph.group);
  graph.view = camera;

  const hud = new Hud(ui);
  const tags = new PartTags(ui, hero, camera);
  const concepts = new ConceptTags(ui, graph, camera);
  const logDrawer = getLogDrawer();
  const raycaster = new THREE.Raycaster();

  // Ambient build clock: chapter 00 plays the tape slowly on its own; later
  // chapters take over from wherever it stopped.
  const T0 = build.makespan * 0.14;
  let ambientTau = T0;
  // Carried from update() to late(): this frame's build clock and snapshot.
  let tau = T0;
  let snap: ReturnType<Build["update"]>;

  return {
    scene,
    debug: { build, hero, graph },
    reset() {
      ambientTau = T0;
    },
    update({ u, dt, time }) {
      const day = T.daylight(u);
      const studio = T.studio(u);
      const explode = T.explode(u);
      const graphK = T.graph(u);

      if (u < 1) {
        if (dt > 0 && !report.reducedMotion) ambientTau = Math.min(build.makespan * 0.42, ambientTau + dt * 0.22);
        tau = ambientTau;
      } else if (u < 3.08) {
        tau = ambientTau;
      } else {
        const k = Math.min(1, Math.max(0, (u - 3.08) / (3.86 - 3.08)));
        tau = ambientTau + (build.makespan - ambientTau) * k;
      }

      const closing = u > 5.9;
      const glory = T.glory(u);
      hall.setDaylight(day);
      hall.setDawn(closing ? T.dawn(u) : null, glory);
      hall.update(time);

      snap = build.update(tau, { lines: u < 1 ? 1 : T.lines(u), finale: closing ? T.finale(u) : 0, contact: closing ? 0.6 : 0 });
      build.rollWheels();
      build.group.visible = u < 4.95 || u > 5.97;
      build.machines.visible = graphK < 0.05 && studio < 0.5;

      hero.root.visible = studio > 0.02;
      hero.setExplode(explode);
      hero.root.rotation.y = HERO.heading + studio * Math.sin(time * 0.12) * 0.06;
      hero.setPose(POSES.display);
      key.intensity = 9 * studio;
      rim.intensity = 3.5 * studio;
      fill.intensity = 0.35 * studio;
      (studioFloor.material as THREE.MeshStandardMaterial).opacity = studio;
      studioFloor.visible = studio > 0.01;

      graph.update(u, time, graphK);

      if (closing) {
        scene.environment = envs.dawn;
        scene.environmentIntensity = 0.06 + 0.16 * T.dawn(u) + 0.5 * glory;
        stage.setLook({ bloom: 0.45 + 0.2 * glory, vignette: 0.5 - 0.15 * glory, exposure: 1, contrast: 0.7, warm: T.dawn(u) });
      } else {
        scene.environment = day > 0.4 || graphK > 0.5 ? envs.hall : envs.studio;
        scene.environmentIntensity = day > 0.4 ? 0.85 : graphK > 0.5 ? 0.35 : 0.9 * studio + 0.1;
        stage.setLook({ bloom: 0.18 + 0.55 * (1 - day), vignette: 0.28 + 0.25 * (1 - day), exposure: 1, contrast: 0.3 + 0.3 * day });
      }
    },
    late({ u, picking }) {
      const explode = T.explode(u);
      const graphK = T.graph(u);
      hud.update(snap, T.hud(u));
      logDrawer.mark(tau);
      tags.update(explode > 0.85 && u > 2.3 && u < 2.8);
      concepts.update(graphK > 0.9 && u < 4.9);
      if (explode > 0.85 && picking) {
        raycaster.setFromCamera(pointer, camera);
        const hit = raycaster.intersectObject(hero.root, true)[0];
        let asm: THREE.Object3D | null = hit?.object ?? null;
        while (asm && !asm.name.startsWith("asm_")) asm = asm.parent;
        tags.hover(asm ? partOf(asm.name.slice(4)) : null);
      }
      if (graphK > 0.9 && picking) {
        raycaster.setFromCamera(pointer, camera);
        concepts.hover(graph.pick(raycaster));
      }
    },
    air: () => (hall.group.visible ? hall.air : null),
    // The arena spans the whole journey and lives as long as the page.
    dispose() {},
  };
}
