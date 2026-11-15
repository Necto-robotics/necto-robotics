import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { Air } from "../journey/atmosphere";
import { DAWN_SKY, LIGHT_MASKS } from "./hall-light";

/** The assembly hall: baked architecture (one lightmap atlas, shown unlit so
 * the bake is exactly what you see), plus the real-time parts that make it
 * live: the sun that lights robots and bricks, shadow catchers on the
 * plinth and floor, drifting dust, and the state of the air (`air`) that
 * the volumetric pass draws.
 *
 * `setDaylight(k)` takes the hall from full daylight (1) to black (0); the
 * dark chapters use it to turn the same room into a studio and a void.
 * `setDawn(k, glory)` is the closing chapter: the baked noon is held down
 * to its ambient floor and a low sun comes in through the glazed wall. */
export interface Hall {
  group: THREE.Group;
  plinthTop: number;
  sun: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  air: Air;
  setDaylight(k: number): void;
  /** null = not the dawn. k: the sun clearing the horizon; glory: the rest
   * of the chapter, as it climbs and the hall fills with light. */
  setDawn(k: number | null, glory?: number): void;
  update(time: number): void;
}

const BAKED_FRAG_HEAD = /* glsl */ `
  varying vec3 vWp;
  uniform vec3 uSunDir, uDawnDir;
  uniform float uDawnLight, uSkyLevel, uSunVis, uKnee, uGamma;
  ${LIGHT_MASKS}
  ${DAWN_SKY}
  float plinthShade(vec3 p) {
    vec3 inv = 1.0 / uDawnDir;
    vec3 t0 = (vec3(-1.7, 0.0, -1.2) - p) * inv;
    vec3 t1 = (vec3(1.7, 0.14, 1.2) - p) * inv;
    vec3 tn = min(t0, t1);
    vec3 tf = max(t0, t1);
    float a = max(max(tn.x, tn.y), tn.z);
    float b = min(min(tf.x, tf.y), tf.z);
    return b > max(a, 0.004) ? 0.0 : 1.0;
  }
`;
const BAKED_FRAG_BODY = /* glsl */ `
  {
    vec3 r = diffuseColor.rgb;
    float l = max(max(r.r, r.g), r.b);
    // Deepen the bake's shadows without touching its highlights.
    r *= pow(clamp(l / 1.6, 0.0, 1.0), uGamma);
    l = max(max(r.r, r.g), r.b);
    float lc = l < uKnee ? l : uKnee + (l - uKnee) * 0.05;
    r *= lc / max(l, 1e-5);
    if (uSkyLevel > 0.0) {
      vec3 n = normalize(cross(dFdx(vWp), dFdy(vWp)));
      vec3 toEye = cameraPosition - vWp;
      if (dot(n, toEye) < 0.0) n = -n;
      bool floorLike = n.y > 0.9 && vWp.y < 0.2;
      float albedo = floorLike && vWp.y < 0.05 ? 0.24 : 0.5;
      float ndl = max(dot(n, uDawnDir), 0.0);
      r += albedo * uDawnLight * ndl * dawnMask(vWp) * plinthShade(vWp + n * 0.004);
      if (floorLike) {
        vec3 R = reflect(-normalize(toEye), n);
        if (R.x > 0.02) {
          float t = (8.0 - vWp.x) / R.x;
          float fres = 0.03 + 0.97 * pow(1.0 - max(R.y, 0.0), 5.0);
          r += min(dawnSky(R), vec3(9.0)) * windowMask(vWp + R * t, 0.02 + t * 0.016) * fres * 0.3;
        }
      }
    }
    diffuseColor.rgb = r;
  }
`;

export function createHall(gltf: GLTF, tier: "high" | "mid" | "low"): Hall {
  const group = new THREE.Group();
  const root = gltf.scene.getObjectByName("hall_root") ?? gltf.scene;
  const extras = root.userData as { plinth_h: number; lightmap_scale: number; sun_dir: number[] };
  const scale = extras.lightmap_scale ?? 3;
  const plinthTop = extras.plinth_h ?? 0.14;

  const sunDir = new THREE.Vector3(...((extras.sun_dir ?? [0.16, 0.85, 0.5]) as [number, number, number])).normalize();
  const dawnDir = new THREE.Vector3(1, 0, 0);

  // One set of uniforms for every surface that shows the dawn.
  const dawnU = {
    uSunDir: { value: sunDir },
    uDawnDir: { value: dawnDir },
    uDawnLight: { value: 0 },
    uSkyLevel: { value: 0 },
    uSunVis: { value: 0 },
    uKnee: { value: 1e3 },
    uGamma: { value: 0 },
  };

  const baked: THREE.MeshBasicMaterial[] = [];
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src = o.material as THREE.MeshStandardMaterial;
    const map = src.map;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
    }
    const m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(scale, scale, scale) });
    // The bake is noon. For the dawn its direct sun patches are pressed down
    // to the ambient level (uKnee) and the low sun is added analytically:
    // light through the mullions, the plinth's shadow, and the polished
    // floor's reflection of the glazed wall.
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, dawnU);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${BAKED_FRAG_HEAD}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${BAKED_FRAG_BODY}`);
    };
    m.customProgramCacheKey = () => "hall-baked-dawn";
    o.material = m;
    baked.push(m);
  });
  group.add(gltf.scene);

  // Sun: the same direction the bake used, so real-time shadows agree with
  // the baked patches. At dawn it moves to the glazed wall.
  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.position.copy(sunDir).multiplyScalar(6);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = tier !== "low";
  sun.shadow.mapSize.set(tier === "high" ? 2048 : 1024, tier === "high" ? 2048 : 1024);
  const sc = sun.shadow.camera;
  sc.left = -2.8;
  sc.right = 2.8;
  sc.top = 2.8;
  sc.bottom = -2.8;
  sc.near = 1;
  sc.far = 12;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.01;
  sun.shadow.radius = 3;
  group.add(sun, sun.target);
  const sky = new THREE.HemisphereLight(0xf4f5f6, 0x6a6a6a, 0.9);
  group.add(sky);

  // Shadow catchers: real-time contact with the baked surfaces. The floor
  // one is for the dawn, when shadows run off the plinth.
  const catchers: THREE.ShadowMaterial[] = [];
  const addCatcher = (w: number, d: number, y: number) => {
    const m = new THREE.ShadowMaterial({ opacity: 0.34, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = y;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    group.add(mesh);
    catchers.push(m);
    return mesh;
  };
  addCatcher(3.4, 2.4, plinthTop + 0.0005);
  const floorCatcher = addCatcher(5.6, 5.6, 0.0008);

  // The sky beyond the glazing at dawn. Drawn by view direction, so the
  // sun sits at infinity and holds its place as the camera cranes.
  const dawnSky = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 8),
    new THREE.ShaderMaterial({
      uniforms: dawnU,
      vertexShader: /* glsl */ `
        varying vec3 vWp;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWp = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWp;
        uniform vec3 uDawnDir;
        uniform float uSkyLevel, uSunVis;
        ${DAWN_SKY}
        void main() { gl_FragColor = vec4(dawnSky(normalize(vWp - cameraPosition)), 1.0); }`,
    })
  );
  dawnSky.rotation.y = -Math.PI / 2;
  dawnSky.position.set(8.7, 3, 0);
  dawnSky.visible = false;
  group.add(dawnSky);

  // Dust: drifting motes that light up where either sun reaches them.
  const DUST = tier === "high" ? 3200 : tier === "mid" ? 1500 : 0;
  let dustMat: THREE.ShaderMaterial | null = null;
  if (DUST) {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(DUST * 3);
    let seed = 1337;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < DUST; i++) {
      p[i * 3] = (rnd() - 0.5) * 11;
      p[i * 3 + 1] = rnd() * 3.6;
      p[i * 3 + 2] = (rnd() - 0.5) * 7;
    }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSkyK: { value: 1 },
        uDawnK: { value: 0 },
        uSunDir: dawnU.uSunDir,
        uDawnDir: dawnU.uDawnDir,
        uDpr: { value: Math.min(devicePixelRatio, 2) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uDpr, uSkyK, uDawnK;
        uniform vec3 uSunDir, uDawnDir;
        varying float vLit;
        ${LIGHT_MASKS}
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.05 + position.y * 3.1) * 0.12;
          p.y = mod(position.y + uTime * 0.012, 3.6);
          p.z += cos(uTime * 0.04 + position.x * 2.3) * 0.12;
          float glint = 0.6 + 0.4 * sin(uTime * 0.9 + position.x * 37.0 + position.z * 51.0);
          vLit = 0.05 * (uSkyK + uDawnK) + glint * (0.5 * uSkyK * skylightMask(p) + uDawnK * dawnMask(p));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uDpr * 4.4 / -mv.z;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLit;
        void main() {
          float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
          gl_FragColor = vec4(vec3(1.0), a * vLit);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const dust = new THREE.Points(g, dustMat);
    dust.renderOrder = 4;
    dust.frustumCulled = false;
    group.add(dust);
  }

  const air: Air = { sunDir, shafts: 0, dawnDir, rays: 0, haze: 0, hazeLum: 0 };
  const D2R = Math.PI / 180;
  const ease = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let daylight = 1;
  let dawn: number | null = null;
  let glory = 0;
  const apply = () => {
    if (dawn === null) {
      const k = daylight;
      for (const m of baked) m.color.setScalar(scale * k);
      dawnU.uKnee.value = 1e3;
      dawnU.uGamma.value = 0.4;
      dawnU.uSkyLevel.value = 0;
      dawnU.uDawnLight.value = 0;
      sun.position.copy(sunDir).multiplyScalar(6);
      sun.intensity = 3.2 * k;
      sky.intensity = 0.9 * k;
      for (const c of catchers) c.opacity = 0.34 * k;
      floorCatcher.visible = false;
      dawnSky.visible = false;
      if (dustMat) {
        dustMat.uniforms.uSkyK!.value = k;
        dustMat.uniforms.uDawnK!.value = 0;
      }
      air.shafts = 0.16 * k;
      air.rays = 0;
      air.haze = 0.003 * k;
      air.hazeLum = 0.6 * k;
      group.visible = k > 0.002;
      return;
    }
    // The sun clears the horizon during k, then climbs and swings a little
    // along it, so the stripes on the floor shorten and turn as you scroll.
    const el = (-2.5 + 6.5 * dawn + 4.5 * glory) * D2R;
    const az = (-17 + 9 * glory) * D2R;
    dawnDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    const vis = ease(-1.2 * D2R, 2.5 * D2R, el);
    const level = 0.05 + 0.75 * dawn + 0.3 * glory;
    const amb = 0.025 + 0.07 * dawn + 0.07 * glory;
    for (const m of baked) m.color.setScalar(scale * amb);
    dawnU.uKnee.value = 0.55 * amb;
    dawnU.uGamma.value = 0;
    dawnU.uSkyLevel.value = level;
    dawnU.uSunVis.value = vis;
    dawnU.uDawnLight.value = vis * (2.2 + 3.2 * glory);
    sun.position.copy(dawnDir).setY(Math.max(dawnDir.y, 0.07)).multiplyScalar(6);
    sun.intensity = vis * (2.4 + 2.6 * glory);
    sky.intensity = 0.05 + 0.1 * dawn + 0.4 * glory;
    for (const c of catchers) c.opacity = 0.2 + 0.5 * vis;
    floorCatcher.visible = true;
    dawnSky.visible = true;
    if (dustMat) {
      dustMat.uniforms.uSkyK!.value = 0;
      dustMat.uniforms.uDawnK!.value = vis * (0.7 + 0.9 * glory);
    }
    air.shafts = 0;
    air.rays = vis * (0.004 - 0.0012 * glory);
    air.haze = 0.008;
    air.hazeLum = 0.2 * level;
    group.visible = true;
  };
  apply();

  return {
    group,
    plinthTop,
    sun,
    sunDir,
    air,
    setDaylight(k) {
      daylight = k;
      apply();
    },
    setDawn(k, g = 0) {
      dawn = k;
      glory = g;
      apply();
    },
    update(time) {
      if (dustMat) dustMat.uniforms.uTime!.value = time;
    },
  };
}
